// OSS Link Remote: the phone of the game OSS Phone, on a real phone. The other half is remote.js in OSS Phone; what they say
// to each other is in docs/remote-design.md. In the Android app this page has window.Native; in a browser it does without.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const native = window.Native || null;
  const T = {
    how: 'In the game, open the phone and go to Settings > Real Phone. Switch it on and tap Pair a Phone.', scan: 'Scan QR code', paste: 'Enter code', ok: 'Pair', cancel: 'Cancel', remove: 'Remove',
    connecting: 'Connecting…', searching: 'The game was not found. Is it running? Trying again…', leave: 'Back', notcode: 'That is not a code of OSS Link',
    late: 'That code is too old or was used already. Make a new one in the game.', forgotten: 'The game has removed this phone. Pair it again.', key: 'The game and this phone could not confirm each other. Pair again.', off: 'Real Phone is switched off in the game', taken: 'Another phone took over',
    nocam: 'No camera: look at the permissions of OSS Link in the settings of Android', nomic: 'No microphone: look at the permissions of OSS Link in the settings of Android', noscan: 'This device cannot scan: enter the code instead', talk: 'Talk here', talking: 'Talking here', cam: 'Real camera', camming: 'Real camera off', flip: 'Flip', live: 'Camera on: they see you',
    calls: 'Calls', viagame: 'Call your friends from here, also while the game is running.', line: 'Taking over from the game…', ingame: 'The phone of the game is in a call', offline: 'Connecting…', online: 'The game is closed. Call your friends from here; keep the app open to be called.', busyid: 'The phone of the game is in use elsewhere', nobody: 'No contacts yet. Add them on the phone in the game.', video: 'Video', voice: 'Call', answer: 'Answer', decline: 'Decline', end: 'End', mute: 'Mute', muted: 'Muted', face: 'Camera', faceoff: 'Camera off', outgoing: 'calling…', ringing: 'Incoming call', ringingv: 'Incoming video call', stranger: ' has a new key nobody knows yet. Check it in the game first.',
    ended: { offline: 'Not available right now', busy: 'Busy', decline: 'Declined', ice: 'This network does not let you two connect', error: 'The call failed' }, here: 'Online', away: 'Offline', noed: 'WebView on this phone is too old to call by itself: update Android System WebView',
    plain: 'This phone uses a call server without encryption. The app needs one with https.',
    nogame: 'The game was not found. To call without it, switch on Calls from the App under Real Phone and connect once.',
  };
  for (const [id, s] of Object.entries({ how: T.how, scan: T.scan, paste: T.paste, codeok: T.ok, noscan: T.cancel, leave: T.leave, mic: T.talk, cam: T.cam, flip: T.flip, live: T.live, calltitle: T.calls, dial: T.voice, callback: T.leave, no: T.decline, yes: T.answer, mute: T.mute, face: T.face, turn: T.flip, end: T.end, over: T.end })) $(id).textContent = s;

  // ------------------------------------------------------------ keys

  const TAG = 'osslink-remote-1|';
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const bytes = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
  const raw64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function mac(key, s) {
    const k = await crypto.subtle.importKey('raw', bytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(TAG + s)));
  }
  function print(d) {
    const all = new Set([...((d && d.sdp) || '').matchAll(/^a=fingerprint:(.+?)\s*$/gmi)].map((m) => m[1].toLowerCase()));
    return all.size === 1 ? [...all][0] : '';
  }

  /** What is in the QR code, or null. */
  function read(code) {
    const p = code.trim().split('.');
    try {
      if (p[0] !== 'OSSLINK1' || p.length < 3) return null;
      const id = raw64(p[1]);
      const secret = raw64(p[2]);
      if (id.length !== 16 || secret.length !== 16) return null;
      let host = null;
      if (p[3]) {
        const h = new TextDecoder().decode(raw64(p[3])).split('|');
        host = { host: h[0], port: +h[1], secure: h[2] === '1', path: h[3] || '/' };
      }
      return { peer: 'ossr' + hex(id), secret: hex(secret), host };
    } catch (e) { return null; }
  }

  let games = [];
  try { games = JSON.parse(localStorage.games || '[]'); } catch (e) { /* none, then */ }
  const save = () => { localStorage.games = JSON.stringify(games); };
  // An iPad says it is a Mac: the fingers give it away.
  const apple = /iPhone|iPad|iPod/.exec(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? ['iPad'] : null);
  const myName = () => (native ? native.model() : apple ? apple[0] : (/Android[^;]*; ([^;)]+)/.exec(navigator.userAgent) || [])[1] || 'Browser');
  if (apple) {
    T.nocam = 'No camera: allow it for this page in the settings of iOS';
    T.nomic = 'No microphone: allow it for this page in the settings of iOS';
    // A page on the home screen keeps its own memory: what is paired in Safari is not there.
    const standing = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    $('install').textContent = 'First tap Share, then "Add to Home Screen", and pair from the icon there.';
    $('install').hidden = !!standing;
  }

  // The Android app keeps the screen on by itself; a page has to ask, and again each time it comes back.
  let lock = null;
  let wanted = false;
  async function awake(on) {
    wanted = on;
    if (native) { native.awake(on); return; }
    if (!on) { if (lock) lock.release().catch(() => {}); lock = null; return; }
    try { lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; }
    if (!wanted && lock) { lock.release().catch(() => {}); lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && wanted) awake(true); });

  // ------------------------------------------------------------ first page

  function say(s, bad) { $('says').textContent = s || ''; $('says').className = bad ? 'bad' : ''; }

  function list() {
    $('games').replaceChildren(...games.map((g) => {
      const row = document.createElement('div');
      row.className = 'game';
      const go = document.createElement('button');
      go.textContent = g.name;
      go.onclick = () => open(g);
      const no = document.createElement('button');
      no.textContent = T.remove;
      no.onclick = () => { games = games.filter((x) => x !== g); save(); list(); };
      row.append(go);
      if (g.calls) {
        const ring = document.createElement('button');
        ring.className = 'call';
        ring.textContent = T.voice;
        ring.onclick = () => { open(g); wantCalls(true); };
        row.append(ring);
      }
      row.append(no);
      return row;
    }));
  }

  function pair(code) {
    const c = read(code);
    if (!c) { say(T.notcode, true); return false; }
    say('');
    $('code').value = '';
    $('codeform').hidden = true;
    open({ peer: c.peer, host: c.host, name: 'Minecraft', secret: c.secret });
    return true;
  }

  $('paste').onclick = () => { $('codeform').hidden = !$('codeform').hidden; if (!$('codeform').hidden) $('code').focus(); };
  $('codeform').onsubmit = (e) => { e.preventDefault(); pair($('code').value); };

  let eye = null;
  async function scan() {
    // The reader that comes with the app first: the one of the system may be there and still never find anything.
    const detector = !window.jsQR && 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
    if (!detector && !window.jsQR) { say(T.noscan, true); $('codeform').hidden = false; return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }); } catch (e) { say(T.nocam, true); return; }
    $('scanner').hidden = false;
    const v = $('eye');
    v.srcObject = stream;
    eye = stream;
    const c = document.createElement('canvas');
    const g = c.getContext('2d', { willReadFrequently: true });
    while (eye === stream) {
      await new Promise((r) => setTimeout(r, 120));
      if (!v.videoWidth) continue;
      let found = '';
      try {
        if (detector) found = ((await detector.detect(v))[0] || {}).rawValue || '';
        else {
          const k = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
          c.width = v.videoWidth * k; c.height = v.videoHeight * k;
          g.drawImage(v, 0, 0, c.width, c.height);
          found = (window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height) || {}).data || '';
        }
      } catch (e) { /* the next picture */ }
      if (found && eye === stream) { noScan(); pair(found); }
    }
  }
  function noScan() { if (eye) { eye.getTracks().forEach((t) => t.stop()); eye = null; } $('scanner').hidden = true; }
  $('scan').onclick = scan;
  $('noscan').onclick = noScan;

  // ------------------------------------------------------------ the line to the game

  let now = null;           // { game, peer, conn, pc, ok, timer, tries }
  const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];

  function waiting(s) { $('wait').hidden = !s; $('waitsays').textContent = s || ''; }

  function open(game) {
    close();
    now = { game, tries: 0 };
    $('home').hidden = true;
    $('phone').hidden = false;
    waiting(T.connecting);
    awake(true);
    dial(now);
  }

  /** Back to the first page, with a reason if there is one. */
  function close(why) {
    const me = now;
    now = null;
    if (me) { hush(me); awake(false); ossShare.over(); }
    list_ = null;
    wish = null;
    alone(null);
    $('phone').hidden = true;
    $('home').hidden = false;
    list();
    say(why, !!why);
  }

  /** Ends the line, not the wish to have one. */
  function hush(me) {
    clearTimeout(me.timer);
    clearInterval(me.beat);
    me.ok = false;
    ossShare.line(null);
    stopMic(); stopCam();
    calling({ s: 'idle' });
    typing(false);
    // First forgotten, then closed: closing tells its listeners at once, and one that still counted dialled a second time.
    // Then the picture came by one line and the touches went by the other, where nobody listened.
    const old = [me.pc, me.conn, me.peer];
    me.pc = me.conn = me.peer = null;
    for (const x of old) { try { if (x) (x.destroy || x.close).call(x); } catch (e) {} }
    if (me.dec) { try { me.dec.close(); } catch (e) {} }
    me.dec = me.ch = null;
    me.shown = 0;
    $('fast').hidden = true;
  }

  function again(me) {
    if (now !== me) return;
    hush(me);
    me.tries++;
    waiting(me.tries > 1 ? me.game.secret || me.game.calls ? T.searching : T.nogame : T.connecting);
    clearTimeout(me.timer);
    me.timer = setTimeout(() => dial(me), Math.min(8000, 500 * 2 ** me.tries));
  }

  /**
   * The app is looked at again, or the network is back. What was begun before that waits for lines that are long dead, and the
   * pauses between the tries have grown meanwhile: so from the beginning, and now.
   */
  function wake() {
    const me = now;
    if (!me || document.hidden) return;
    if (me.ok) {
      // It may still stand, or only look like it.
      const before = me.seen;
      send({ t: 'beat', at: performance.now() });
      setTimeout(() => { if (now === me && me.ok && me.seen === before) { me.tries = 0; again(me); } }, 2500);
      return;
    }
    if (me.peer && Date.now() - me.began < 4000) return;
    hush(me);
    me.tries = 0;
    waiting(T.connecting);
    dial(me);
  }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('online', wake);

  function dial(me) {
    // Two phones with one name don't go: the game gets it back when nobody is talking.
    if (calls.on() && calls.state().s !== 'idle') { me.timer = setTimeout(() => dial(me), 5000); return; }
    const h = me.game.host || { host: '0.peerjs.com', port: 443, secure: true, path: '/' };
    if (h.secure === false && location.protocol === 'https:') { close(T.plain); return; }
    const p = me.peer = new Peer({ ...h, key: 'peerjs', config: { iceServers: STUN }, debug: 0 });
    const mine = () => now === me && me.peer === p;
    me.began = Date.now();
    // The server answers soon or not at all; the way to the game may take longer.
    me.timer = setTimeout(() => { if (mine() && !me.ok) again(me); }, 10000);
    p.on('error', (e) => {
      if (!mine() || me.ok) return;
      // The game is closed. If it allowed that, calls work without it; meanwhile we look now and then whether it is back.
      if (e && e.type === 'peer-unavailable' && me.game.calls) alone(me.game);
      again(me);
    });
    p.on('open', () => {
      if (!mine()) return;
      clearTimeout(me.timer);
      me.timer = setTimeout(() => { if (mine() && !me.ok) again(me); }, 20000);
      const conn = me.conn = p.connect(me.game.peer, { serialization: 'json', reliable: true });
      // Until both have shown who they are, one after the other: what comes right behind the "ok" must not overtake it.
      let turn = Promise.resolve();
      const hear = async (d) => { try { if (mine()) await heard(me, d); } catch (e) { console.warn(e); } };
      conn.on('data', (d) => { if (me.ok) hear(d); else turn = turn.then(() => hear(d)); });
      conn.on('close', () => { if (mine()) again(me); });
      conn.on('error', () => { if (mine()) again(me); });
    });
  }

  const send = (o) => { if (now && now.ok && now.conn && now.conn.open) now.conn.send(o); };

  async function heard(me, d) {
    const g = me.game;
    if (!me.ok) {
      if (d.t === 'hello') {
        const pc = me.conn.peerConnection;
        const n = hex(crypto.getRandomValues(new Uint8Array(16)));
        const name = myName().slice(0, 40);
        me.all = [d.n, n, print(pc.localDescription), print(pc.remoteDescription), name].join('|');
        me.key = g.key || g.secret;
        me.conn.send({ t: 'auth', id: g.id, n, name, mac: await mac(me.key, 'app|' + me.all) });
      } else if (d.t === 'no') {
        const why = T[d.why] || T.key;
        // Switched off: it may be on again in a moment, but nobody waits for that without knowing.
        close(why);
      } else if (d.t === 'ok') {
        if (!me.all || d.mac !== await mac(me.key, 'game|' + me.all)) { close(T.key); return; }
        if (g.secret) {
          g.key = await mac(g.secret, 'key|' + me.all);
          g.id = d.id;
          delete g.secret;
          games = games.filter((x) => x.peer !== g.peer);
          games.unshift(g);
        }
        g.name = d.name || g.name;
        save();
        clearTimeout(me.timer);
        // In a call of our own the game waits for its number until that is over.
        if (calls.on() && calls.state().s !== 'idle') { line = { on: true }; me.conn.send({ t: 'line', on: true }); } else { line = null; alone(null); }
        me.ok = true;
        ossShare.line(me, send);
        if (list_) $('callnet').textContent = T.viagame;
        dialLooks();
        grant();
        me.tries = 0;
        me.beats = 0;
        me.early = [];
        me.seen = performance.now();
        me.beat = setInterval(() => {
          if (performance.now() - me.seen > 14000) again(me); else send({ t: 'beat', at: performance.now() });
          if (++me.beats === 4 || me.beats === 14 || me.beats % 40 === 0) tell(me);
        }, 3000);
      }
      return;
    }
    me.seen = performance.now();
    if (ossShare.heard(d)) return;
    switch (d.t) {
      case 'sdp': await join(me, d.d); break;
      case 'ice': if (me.pc && me.pc.remoteDescription) me.pc.addIceCandidate(d.c || undefined).catch(() => {}); else me.early.push(d.c); break;
      case 'beat': me.lag = performance.now() - d.at; break;
      case 'call': calling(d); break;
      case 'typing': typing(d.on); break;
      case 'calls':
        g.calls = d.c || undefined;
        save();
        if (!g.calls) hideCalls(); else if (list_) people(g.calls);
        dialLooks();
        break;
      case 'there': if (d.c && typeof d.c === 'object') { gameSees = d.c; seen(); } break;
      case 'line': lent(d.on); break;
      case 'home': close(); break;
      case 'mic': if (!d.on) stopMic(); break;
      case 'cam': if (!d.on) stopCam(); break;
      case 'again': again(me); break;
      case 'taken': close(T.taken); break;
      case 'no': close(T[d.why] || T.key); break;
      default:
    }
  }

  /** The longest a picture waits for its turn, in ms. */
  const MOST_WAIT = 20;

  /** How often a second this phone shows a picture: the middle of some. */
  function refresh() {
    return new Promise((ok) => {
      const all = [];
      let before = 0;
      const next = (t) => {
        if (before && t > before) all.push(t - before);
        before = t;
        if (all.length < 45) requestAnimationFrame(next); else ok(1000 / all.sort((a, b) => a - b)[22]);
      };
      requestAnimationFrame(next);
    });
  }

  /** The screen, picture by picture: each is shown as soon as it is here. As a video they would wait to come evenly. */
  async function straight(me, ch) {
    const how = { codec: 'vp8', optimizeForLatency: true, hardwareAcceleration: 'prefer-software' };
    try { if (!(await VideoDecoder.isConfigSupported(how)).supported) return; } catch (e) { return; }
    if (now !== me) return;
    const c = $('fast');
    const g = c.getContext('2d', { alpha: false });
    // Pictures are drawn evenly in the game, but come now early, now late. Each is shown when it is its turn: as short after
    // the quickest one as the line allows, and never more than a moment. The first after a rest is shown at once: that is
    // the answer to a finger.
    const queue = [];
    let quickest = NaN;
    let late = 0;
    let drawnAt = -1e9;
    let asked = false;
    const draw = (f, time) => {
      if (c.width !== f.displayWidth || c.height !== f.displayHeight) { c.width = f.displayWidth; c.height = f.displayHeight; }
      g.drawImage(f, 0, 0);
      f.close();
      drawnAt = performance.now();
      if (window.shows) window.shows.push([time, drawnAt]); // for the tests
      if (!me.shown) { c.hidden = false; waiting(''); }
      me.shown = (me.shown || 0) + 1;
      if (touched) { me.felt = (me.felt || []).slice(-19).concat(drawnAt - touched); touched = 0; }
    };
    const turn = () => {
      asked = false;
      if (now !== me || me.dec !== dec) { for (const x of queue.splice(0)) x.f.close(); return; }
      const t = performance.now() + 2;
      let x = null;
      while (queue.length && t >= queue[0].time + quickest + late) { if (x) x.f.close(); x = queue.shift(); }
      if (x) draw(x.f, x.time);
      if (queue.length) { asked = true; requestAnimationFrame(turn); }
    };
    const comes = (f, time) => {
      const t = performance.now();
      const way = t - time;
      if (!(Math.abs(way - quickest) < 1000)) { quickest = way; late = 0; } else {
        quickest = Math.min(way, quickest + 0.02);
        const by = Math.min(MOST_WAIT, way - quickest);
        late = by > late ? by : late - (late - by) * 0.015;
      }
      if (!queue.length && t - drawnAt > 100) { draw(f, time); return; }
      if (window.comes) window.comes.push([time, t]);
      queue.push({ f, time });
      // Nobody draws while the app is not to be seen, and the decoder has only so many pictures.
      while (queue.length > 5) queue.shift().f.close();
      if (!asked) { asked = true; requestAnimationFrame(turn); }
    };
    const over = (e) => { if (now !== me || !me.dec) return; console.warn(e); me.dec = null; c.hidden = true; send({ t: 'fast', on: false }); };
    me.over = over;
    const times = new Map();
    const dec = me.dec = new VideoDecoder({
      output: (f) => {
        const time = times.get(f.timestamp);
        times.delete(f.timestamp);
        if (now !== me || me.dec !== dec) f.close(); else if (time === undefined) draw(f); else comes(f, time);
      },
      error: over,
    });
    dec.configure(how);
    let parts = [];
    let n = 0;
    let heavy = 0;
    ch.binaryType = 'arraybuffer';
    ch.onmessage = (e) => {
      if (me.dec !== dec) return;
      const m = new Uint8Array(e.data);
      if (m[0] & 4) times.set((n + 1) * 1000, new DataView(e.data).getUint32(1, true) / 10);
      parts.push(m.subarray(m[0] & 4 ? 5 : 1));
      if (!(m[0] & 2)) return;
      const all = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
      let at = 0;
      for (const x of parts) { all.set(x, at); at += x.length; }
      parts = [];
      try { dec.decode(new EncodedVideoChunk({ type: m[0] & 1 ? 'key' : 'delta', timestamp: ++n * 1000, data: all })); } catch (x) { over(x); }
      // This phone does not keep up: fewer pictures, but evenly.
      heavy = dec.decodeQueueSize > 3 ? heavy + 1 : Math.max(0, heavy - 0.1);
      if (heavy > 20) { heavy = -1e9; send({ t: 'tired' }); }
    };
    me.ch = ch;
    send({ t: 'fast', on: true, time: true });
    refresh().then((hz) => { if (now === me && me.dec === dec) send({ t: 'hz', hz }); });
  }
  // Wi-Fi in a phone dozes off after a moment without anything to send, and then every picture waits for it to wake up.
  setInterval(() => {
    if (now && now.ch && now.ch.readyState === 'open' && performance.now() - lastTouch < 5000) { try { now.ch.send('.'); } catch (e) { /* gone */ } }
  }, 50);

  /** How the picture gets here, for the log of the game: without it nobody can tell what makes it slow. */
  async function tell(me) {
    try {
      const all = [...(await me.pc.getStats()).values()];
      const v = all.find((s) => s.type === 'inbound-rtp' && s.kind === 'video') || {};
      const pair = all.find((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') || {};
      const kind = (id) => (all.find((s) => s.id === id) || {}).candidateType;
      const codec = all.find((s) => s.id === v.codecId) || {};
      send({ t: 'stat', s: `${kind(pair.localCandidateId)}>${kind(pair.remoteCandidateId)}, there and back ${Math.round((pair.currentRoundTripTime || 0) * 1000)} ms (messages ${Math.round(me.lag || 0)} ms), ${codec.mimeType} by ${v.decoderImplementation}, kept back ${v.framesReceived - v.framesDecoded - (v.framesDropped || 0)} pictures, ${me.dec ? 'straight, ' + me.shown + ' pictures, touch to picture ' + (me.felt || []).map(Math.round).join(' ') + ' ms, ' : ''}waiting ${Math.round(v.jitterBufferDelay / v.jitterBufferEmittedCount * 1000)} ms, decoding ${Math.round(v.totalDecodeTime / v.framesDecoded * 1000)} ms, lost ${v.packetsLost}` });
    } catch (e) { /* no picture yet */ }
  }

  async function join(me, offer) {
    const pc = me.pc = new RTCPeerConnection({ iceServers: STUN });
    pc.onicecandidate = (e) => { if (me.pc === pc) send({ t: 'ice', c: e.candidate }); };
    pc.onconnectionstatechange = () => { if (now === me && me.pc === pc && pc.connectionState === 'failed') again(me); };
    await pc.setRemoteDescription(offer);
    pc.ondatachannel = (e) => { if (e.channel.label === 'screen') straight(me, e.channel); };
    const [screen, voice, camera] = pc.getTransceivers();
    me.voice = voice;
    me.camera = camera;
    voice.direction = 'sendrecv';
    camera.direction = 'sendonly';
    // What is touched should be seen at once: no pictures are kept back for an even flow.
    try { screen.receiver.jitterBufferTarget = 0; screen.receiver.playoutDelayHint = 0; } catch (e) {}
    $('screen').srcObject = new MediaStream([screen.receiver.track]);
    hearing(voice.receiver.track);
    $('screen').onplaying = () => { if (now === me && !me.dec) waiting(''); };
    $('screen').play().catch(() => {});
    await pc.setLocalDescription();
    send({ t: 'sdp', d: pc.localDescription.toJSON() });
    for (const c of me.early.splice(0)) pc.addIceCandidate(c || undefined).catch(() => {});
    if (now === me && me.pc === pc) ossShare.ready();
  }

  // ------------------------------------------------------------ how loud

  // A phone plays a call much more quietly than music. So it is made louder than it comes; the keys on the side of the phone
  // do the rest, and no other volume is needed.
  let amp = null;           // { ac, from }
  function hearing(track) {
    const ear = $('ear');
    if (amp) { try { amp.from.disconnect(); } catch (e) {} amp.ac.close().catch(() => {}); amp = null; }
    if (!track) { ear.srcObject = $('pull').srcObject = null; return; }
    const plain = new MediaStream([track]);
    ear.srcObject = plain;
    ear.play().catch(() => {});
    try {
      const ac = new AudioContext({ latencyHint: 'interactive' });
      const from = ac.createMediaStreamSource(plain);
      const to = ac.createMediaStreamDestination();
      window.ppLouder(ac, from).connect(to);
      const me = amp = { ac, from };
      // The voice only flows into the amplifier while something plays it, too.
      $('pull').srcObject = plain;
      $('pull').play().catch(() => {});
      const ready = () => { if (amp !== me || ac.state !== 'running') return; ear.srcObject = to.stream; ear.play().catch(() => {}); };
      ac.onstatechange = ready;
      ac.resume().then(ready, () => {});
    } catch (e) { console.warn(e); }
  }
  // Safari plays nothing until the page was touched, and stops again when it was away.
  document.addEventListener('pointerdown', () => {
    if (amp && amp.ac.state !== 'running') amp.ac.resume().catch(() => {});
    for (const id of ['ear', 'pull', 'screen', 'remote']) { const el = $(id); if (el.srcObject && el.paused) el.play().catch(() => {}); }
    if (bell && bell.ac.state !== 'running') bell.ac.resume().catch(() => {});
  });
  // ------------------------------------------------------------ touch

  const view = $('screen');
  let finger = null;
  let touched = 0;          // until the next picture
  let lastTouch = -1e9;
  let moved = null;
  function at(e) {
    const r = view.getBoundingClientRect();
    const [pw, ph] = $('fast').hidden ? [view.videoWidth || 512, view.videoHeight || 1092] : [$('fast').width, $('fast').height];
    const k = Math.min(r.width / pw, r.height / ph);
    const w = pw * k;
    const h = ph * k;
    return { x: +((e.clientX - r.left - (r.width - w) / 2) / w).toFixed(4), y: +((e.clientY - r.top - (r.height - h) / 2) / h).toFixed(4) };
  }
  view.addEventListener('pointerdown', (e) => {
    if (finger !== null) return;
    const p = at(e);
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
    finger = e.pointerId;
    touched = lastTouch = performance.now();
    try { view.setPointerCapture(e.pointerId); } catch (x) {}
    send({ t: 'd', ...p });
  });
  view.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger) return;
    lastTouch = performance.now();
    if (!moved) requestAnimationFrame(() => { if (moved && finger !== null) send({ t: 'm', ...moved }); moved = null; });
    moved = { ...at(e), at: Math.round(e.timeStamp * 10) / 10 };
  });
  const up = (e) => {
    if (e.pointerId !== finger) return;
    finger = null;
    moved = null;
    lastTouch = performance.now();
    send({ t: 'u', ...at(e) });
  };
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', (e) => { send({ t: 'w', ...at(e), by: e.deltaY > 0 ? -1 : 1 }); }, { passive: true });

  // ------------------------------------------------------------ typing

  // The keyboard writes into a field of our own, and only what changes there goes to the game. A few characters that stand
  // in front give the delete key something to delete.
  const PAD = '\u2060'.repeat(20);
  const field = $('type');
  let had = PAD;
  function fresh() { field.value = had = PAD; field.setSelectionRange(PAD.length, PAD.length); }
  function typing(on) {
    $('keys').hidden = !on;
    if (on) keyboard(); else { field.blur(); if (native) native.keyboard(false); }
  }
  function keyboard() { fresh(); field.focus(); if (native) native.keyboard(true); }
  $('keys').onclick = keyboard;
  field.addEventListener('input', () => {
    const a = [...had];
    const b = [...field.value];
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    for (let i = n; i < a.length; i++) send({ t: 'key', k: 'backspace' });
    b.slice(n).join('').split('\n').forEach((s, i) => { if (i) send({ t: 'key', k: 'enter' }); if (s) send({ t: 'text', s }); });
    had = field.value;
    if (b.includes('\n') || b.length < 8) fresh();
  });

  // ------------------------------------------------------------ calls without the game

  let mineStream = null;
  let side = 'user';
  let faceAsked = 0;
  let mutedNow = false;
  let bell = null;
  let line = null;          // the game's number is ours for a call, or was asked for: { on, timer }
  let knocks = null;
  let list_ = null;         // the player opened the list of friends: 'home' from the first page, 'phone' over the screen
  let wish = null;          // a call that waits until there is a way to make it
  let dialled = null;       // a call this phone asked the game for: { video }

  function wantCalls(first) {
    if (!now || !now.game.calls) return;
    list_ = first ? 'home' : 'phone';
    people(now.game.calls);
    $('callnet').textContent = now.ok ? T.viagame : T.offline;
    $('calls').hidden = false;
  }
  function hideCalls() { list_ = null; wish = null; clearTimeout(knocks); if (!calls.on()) $('calls').hidden = true; }

  // Who is online: seen by ourselves while we have the line, else by the game, which is asked as long as the list is shown.
  let gameSees = {};
  function seen() {
    for (const row of $('people').children) {
      const yes = calls.on() ? calls.there(row.dataset.id) : now && now.ok ? gameSees[row.dataset.id] : undefined;
      const says = row.querySelector('small');
      if (!says) continue;
      row.className = 'person' + (yes === true ? ' here' : yes === false ? ' away' : '');
      says.textContent = yes === true ? T.here : yes === false ? T.away : '';
    }
  }
  let askGame = 0;
  setInterval(() => {
    const shown = !$('calls').hidden && !document.hidden;
    calls.watch(shown);
    if (shown && !calls.on() && --askGame < 0) { askGame = 4; send({ t: 'friends' }); }
    if (!shown) askGame = 0;
    if (shown) seen();
  }, 1000);
  /** Out of the list, to where it was opened. */
  function leaveCalls() { if (list_ === 'phone' && now && now.ok) hideCalls(); else close(); }
  function dialLooks() { $('dial').hidden = !(now && now.ok && now.game.calls && call.s === 'idle'); }
  $('dial').onclick = () => wantCalls(false);

  /**
   * Calls who was tapped, as soon as that goes, and always by ourselves: then it is a call like any other on this phone. If
   * the game runs, it lends us its number for as long as that takes; two with one number don't go on the network.
   */
  function grant() {
    if (!wish || !now) return;
    const w = wish;
    if (calls.on()) {
      if (!calls.online() || calls.state().s !== 'idle') return;
      clearTimeout(knocks);
      if (line) clearTimeout(line.timer);
      if (native && native.prepare) native.prepare(w.video);
      wish = null;
      calls.call(w.id, w.video);
      if (w.video) faceOn();
    } else if (now.ok) {
      if (line) return;
      if (call.s !== 'idle') { wish = null; $('callnet').textContent = T.ingame; return; }
      $('callnet').textContent = T.line;
      line = { on: false, timer: setTimeout(() => { line = null; byGame(w); }, 3000) };
      send({ t: 'line', on: true });
    } else {
      // Perhaps the game runs, but there is no way through to it from here.
      const me = now;
      clearTimeout(knocks);
      knocks = setTimeout(() => { if (now === me && !me.ok && wish && !calls.on()) knock(me); }, 6000);
    }
  }

  /** An older game does not lend it: its own phone makes the call, and we talk here. */
  function byGame(w) {
    if (!now || !now.ok || wish !== w || call.s !== 'idle') return;
    dialled = w;
    setTimeout(() => { if (dialled === w && call.s === 'idle') dialled = null; }, 16000);
    send({ t: 'dial', id: w.id, video: w.video });
    hideCalls();
  }

  /** The game's answer. */
  function lent(on) {
    if (!line || line.on) return;
    clearTimeout(line.timer);
    if (!on || !now || !now.game.calls) { line = null; wish = null; $('callnet').textContent = T.ingame; if (on) send({ t: 'line', on: false }); return; }
    // It does not always work out: then the game must not be without its number for long.
    line = { on: true, timer: setTimeout(() => { if (calls.state().s === 'idle') { wish = null; giveBack(); $('callnet').textContent = T.busyid; } }, 20000) };
    alone(now.game);
    $('callnet').textContent = T.line;
  }

  /** Our call is over: the game has its number again, and its voices come here again. */
  function giveBack() {
    if (!line) return;
    clearTimeout(line.timer);
    line = null;
    alone(null);
    send({ t: 'line', on: false });
    if (now && now.ok && now.voice) hearing(now.voice.receiver.track);
    dialLooks();
  }

  /** Asks the game for its number by way of the server where both sign in: that also works where nothing else gets through. */
  async function knock(me) {
    const g = me.game;
    if (g.id && g.key && me.peer && me.peer.open) {
      const n = hex(crypto.getRandomValues(new Uint8Array(16)));
      const at = Date.now();
      const sign = await mac(g.key, 'line|' + g.id + '|' + n + '|' + at);
      if (now !== me || me.ok || !me.peer) return;
      try { me.peer.connect(g.peer, { serialization: 'json', reliable: true, metadata: { line: { id: g.id, n, at, mac: sign } } }).on('error', () => {}); } catch (e) { console.warn(e); }
      await new Promise((ok) => setTimeout(ok, 1500));
    }
    if (now === me && !me.ok && wish && g.calls) alone(g);
  }

  /** From now on by ourselves, with what that game gave us; null: no longer. */
  function alone(game) {
    if (!game) { if (calls.on()) { ppCall.mic(null, null); hearing(null); } calls.stop(); faceOff(); talk({ s: 'idle' }); $('calls').hidden = !list_; return; }
    if (calls.on()) return;
    $('callnet').textContent = T.offline;
    people(game.calls);
    $('calls').hidden = false;
    ppCall.mic(null, hearing);
    calls.start(game.calls).catch(() => { $('callnet').textContent = T.noed; });
  }

  function people(c) {
    const all = c.contacts.map((x) => {
      const row = document.createElement('div');
      row.className = 'person';
      row.dataset.id = x.id;
      const name = document.createElement('span');
      const who = document.createElement('b');
      who.textContent = x.name;
      name.append(who, document.createElement('small'));
      const button = (label, video) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.onclick = () => { wish = { id: x.id, video }; grant(); };
        return b;
      };
      row.append(name, button(T.voice, false), button(T.video, true));
      return row;
    });
    $('people').replaceChildren(...all);
    if (!all.length) $('people').textContent = T.nobody;
    seen();
  }

  calls.listen((e) => {
    if (e.t === 'net') { $('callnet').textContent = e.s === 'online' ? T.online : e.s === 'idtaken' ? T.busyid : T.offline; grant(); }
    else if (e.t === 'there') seen();
    else if (e.t === 'save') save();
    else if (e.t === 'stranger') $('callnet').textContent = e.name + T.stranger;
    else if (e.t === 'nomic') $('whosays').textContent = T.nomic;
    else if (e.t === 'call') { talk(e); if (e.s === 'idle' && line && line.on) giveBack(); }
  });

  function talk(c) {
    const over = c.s === 'idle';
    $('talk').hidden = over;
    ringBell(c.s === 'ringing');
    if (native) { native.ring(c.s === 'ringing'); native.speaker(c.s === 'active'); }
    if (over) {
      faceOff();
      mutedNow = false;
      $('mute').className = '';
      $('mute').textContent = T.mute;
      if (c.reason && T.ended[c.reason]) $('callnet').textContent = (c.name || '') + ': ' + T.ended[c.reason];
      return;
    }
    $('whoname').textContent = c.name;
    $('whosays').textContent = c.s === 'ringing' ? (c.video ? T.ringingv : T.ringing) : c.s === 'outgoing' ? T.outgoing : '';
    $('ringing').hidden = c.s !== 'ringing';
    $('incall').hidden = c.s === 'ringing';
    $('remote').className = c.s === 'active' && c.theirs ? '' : 'off';
  }

  function ringBell(ring) {
    if (!ring === !bell) return;
    if (bell) { clearInterval(bell.timer); bell.ac.close(); bell = null; return; }
    const ac = new AudioContext();
    const beat = () => [523, 659, 784, 1047].forEach((hz, i) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      const at = ac.currentTime + i * 0.16;
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.25, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
      o.connect(g); g.connect(ac.destination);
      o.start(at); o.stop(at + 0.5);
    });
    beat();
    bell = { ac, timer: setInterval(beat, 2000) };
  }

  async function faceOn() {
    const no = ++faceAsked;
    if (mineStream) mineStream.getTracks().forEach((t) => t.stop());
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: side, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }); } catch (e) { $('whosays').textContent = T.nocam; faceOff(); pp.camera(false); return; }
    if (no !== faceAsked || calls.state().s === 'idle') { s.getTracks().forEach((t) => t.stop()); return; }
    mineStream = s;
    $('mine').srcObject = s;
    $('mine').className = side === 'user' ? 'front' : '';
    ppCall.cam(s.getVideoTracks()[0]);
    pp.camera(true);
    faceLooks();
  }
  function faceOff() {
    faceAsked++;
    if (mineStream) {
      mineStream.getTracks().forEach((t) => t.stop());
      mineStream = null;
      $('mine').srcObject = null;
      if (calls.on()) { ppCall.cam(null); pp.camera(false); }
    }
    faceLooks();
  }
  function faceLooks() {
    $('mine').hidden = $('turn').hidden = !mineStream;
    $('face').className = mineStream ? 'on' : '';
    $('face').textContent = mineStream ? T.faceoff : T.face;
  }
  $('yes').onclick = () => { const v = calls.state().video; if (native && native.prepare) native.prepare(v); pp.answer(v); if (v) faceOn(); };
  $('no').onclick = $('end').onclick = () => pp.hangup();
  $('over').onclick = () => send({ t: 'hangup' });
  $('face').onclick = () => { if (mineStream) faceOff(); else faceOn(); };
  $('turn').onclick = () => { side = side === 'user' ? 'environment' : 'user'; faceOn(); };
  $('mute').onclick = () => { mutedNow = !mutedNow; pp.mute(mutedNow); $('mute').className = mutedNow ? 'on' : ''; $('mute').textContent = mutedNow ? T.muted : T.mute; };
  $('callback').onclick = leaveCalls;

  /** The phone's own back button. Says whether there was something to go back from. */
  window.goBack = () => {
    if (!$('scanner').hidden) { noScan(); return true; }
    if (ossShare.back()) return true;
    if (!$('talk').hidden) return true; // A call ends by its button only.
    if (!$('calls').hidden) { leaveCalls(); return true; }
    // On the home screen of that phone there is nothing to go back from: the game says so, and we leave.
    if (now && now.ok) { send({ t: 'key', k: 'back' }); return true; }
    if (now) { close(); return true; }
    return false;
  };
  $('leave').onclick = () => close();

  // ------------------------------------------------------------ calls

  let call = { s: 'idle' };
  let micStream = null;
  let camStream = null;
  let here = false;         // the call was made or answered on this phone
  let lens = 'user';
  let asked = 0;

  function calling(c) {
    const ring = c.s === 'ringing' && call.s !== 'ringing';
    const began = c.s === 'active' && call.s !== 'active';
    const was = call.s;
    const hadCam = !!call.cam;
    call = c;
    if (native) native.ring(c.s === 'ringing'); else if (ring && navigator.vibrate) navigator.vibrate([400, 300, 400]);
    $('bar').hidden = c.s !== 'active';
    room();
    if (c.s !== 'active') { stopMic(); stopCam(); }
    // Whoever talked on this phone last time does so again; the camera is never on by itself.
    // A call that was made or answered here is talked here, and shows this face if it is a video call: with the button to
    // call, or by a finger on the phone's own screen.
    const finger = performance.now() - lastTouch < 4000;
    if (c.s === 'outgoing' && was === 'idle' || began && was === 'ringing') here = !!dialled || finger;
    if (c.s === 'outgoing' && was === 'idle' && here && native && native.prepare) native.prepare(!!c.cam);
    if (began && (dialled || here && localStorage.talk !== '0' || localStorage.talk === '1')) startMic();
    if (c.s === 'active' && c.cam && !camStream && (began ? here : !hadCam && finger)) startCam();
    if (c.s === 'idle') here = false;
    if (c.s === 'active' || c.s === 'idle' && was !== 'idle') dialled = null;
    dialLooks();
  }

  /** The picture ends where the buttons begin. */
  function room() { $('phone').style.setProperty('--bar', $('bar').offsetHeight + 'px'); }
  new ResizeObserver(room).observe($('bar'));

  function looks() {
    $('mic').className = micStream ? 'on' : '';
    $('mic').textContent = micStream ? T.talking : T.talk;
    $('cam').className = camStream ? 'on' : '';
    $('cam').textContent = camStream ? T.camming : T.cam;
    $('flip').hidden = !camStream;
    $('live').hidden = !camStream;
  }

  async function startMic() {
    const me = now;
    const no = ++asked;
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { flash(T.nomic); send({ t: 'stat', s: 'no microphone: ' + e }); return; }
    if (now !== me || call.s !== 'active' || no !== asked || !me.voice) { s.getTracks().forEach((t) => t.stop()); return; }
    micStream = s;
    if (native) native.speaker(true);
    await me.voice.sender.replaceTrack(s.getAudioTracks()[0]);
    send({ t: 'mic', on: true });
    looks();
  }
  function stopMic() {
    asked++;
    if (!micStream) return;
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
    if (now && now.voice) now.voice.sender.replaceTrack(null).catch(() => {});
    if (native) native.speaker(false);
    send({ t: 'mic', on: false });
    looks();
  }
  $('mic').onclick = () => { if (micStream) { localStorage.talk = '0'; stopMic(); } else { localStorage.talk = '1'; startMic(); } };

  let camAsked = 0;
  async function startCam() {
    const me = now;
    const no = ++camAsked;
    // Most phones open one camera at a time.
    if (camStream) camStream.getTracks().forEach((t) => t.stop());
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: lens, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }); } catch (e) { flash(T.nocam); send({ t: 'stat', s: 'no camera: ' + e }); stopCam(); return; }
    if (now !== me || call.s !== 'active' || no !== camAsked || !me.camera) { s.getTracks().forEach((t) => t.stop()); return; }
    camStream = s;
    await me.camera.sender.replaceTrack(s.getVideoTracks()[0]);
    send({ t: 'cam', on: true, front: lens === 'user' });
    looks();
  }
  function stopCam() {
    camAsked++;
    if (!camStream) return;
    camStream.getTracks().forEach((t) => t.stop());
    camStream = null;
    if (now && now.camera) now.camera.sender.replaceTrack(null).catch(() => {});
    send({ t: 'cam', on: false });
    looks();
  }
  $('cam').onclick = () => { if (camStream) stopCam(); else startCam(); };
  $('flip').onclick = () => { lens = lens === 'user' ? 'environment' : 'user'; startCam(); };

  let flashTimer = null;
  function flash(s) {
    $('live').textContent = s;
    $('live').className = 'bad';
    $('live').hidden = false;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { $('live').textContent = T.live; $('live').className = ''; looks(); }, 2500);
  }

  // Nobody films from a pocket. The microphone needs nothing here: Android keeps it silent while the app is not in front.
  document.addEventListener('visibilitychange', () => { if (document.hidden) { stopCam(); faceOff(); } });

  window.ossLink = { pair, voice: () => new MediaStream([now.voice.receiver.track]), state: () => ({ ok: !!(now && now.ok), lag: now && now.lag, call: call.s, pc: now && now.pc, shown: now && now.shown, straight: !!(now && now.dec && now.shown), felt: now && now.felt }), view: () => ($('fast').hidden ? $('screen') : $('fast')), video: () => { if (now && now.over) now.over('asked for'); }, again: () => { if (now) again(now); } };
  list();
  if (games.length) open(games[0]);
})();
