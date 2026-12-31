// Calls to the player's contacts from the app itself, while the game is closed. comms.js is the page that makes the calls of
// OSS Phone, unchanged (copied from there); this file is what the game is to it there: who we are, and who may talk to us.
// Friends need nothing new: to them it is the same phone.
(() => {
  'use strict';
  const enc = new TextEncoder();
  const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const nonce = () => 'link-' + [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('');

  let me = null;            // what the game gave us
  let key = null;
  let on = false;
  let net = '';
  let events = () => {};
  const sessions = new Map();
  let queue = Promise.resolve();
  let state = { s: 'idle' };

  const sign = async (s) => b64(await crypto.subtle.sign({ name: 'Ed25519' }, key, enc.encode(s)));
  async function good(pub, sig, s) {
    try {
      const k = await crypto.subtle.importKey('spki', unb64(pub), { name: 'Ed25519' }, false, ['verify']);
      return await crypto.subtle.verify({ name: 'Ed25519' }, k, unb64(sig), enc.encode(s));
    } catch (e) { return false; }
  }
  const linkText = (n, signer, other, p1, p2) => ['ossphone-link', n, signer, other, p1, p2].join('|');
  const proofText = (n, signer, other) => ['pocketphone-proof', n, signer, other].join('|');
  const contact = (id) => me && me.contacts.find((c) => c.id === id);

  /** The key they had before signed for the one they have now. */
  async function handedOver(d, known) {
    if (!Array.isArray(d.was)) return false;
    for (const w of d.was.slice(0, 6)) if (w && w.pub === known && await good(known, w.sig, 'ossphone-newkey|' + known + '|' + d.pub)) return true;
    return false;
  }

  async function data(id, s, d) {
    const c = contact(id);
    const no = () => { pp.verified(id, false); };
    if (d.k === 'hello') {
      // Only people the player knows: whoever else calls has to wait for the game.
      if (!c || typeof d.pub !== 'string' || typeof d.nonce !== 'string') { no(); return; }
      if (c.key && c.key !== d.pub && !await handedOver(d, c.key)) { events({ t: 'stranger', name: c.name }); no(); return; }
      s.key = d.pub;
      if (d.nonce.startsWith('link-')) {
        if (!s.mine || !s.theirs) { no(); return; }
        pp.send(id, { k: 'proof', link: await sign(linkText(d.nonce, me.id, id, s.mine, s.theirs)) });
      } else pp.send(id, { k: 'proof', sig: await sign(proofText(d.nonce, me.id, id)) });
    } else if (d.k === 'proof' && s.key) {
      s.bound = typeof d.link === 'string';
      s.ok = s.bound ? !!(s.mine && s.theirs) && await good(s.key, d.link, linkText(s.nonce, id, me.id, s.theirs, s.mine))
        : await good(s.key, d.sig, proofText(s.nonce, id, me.id));
      if (!s.ok) { no(); return; }
    } else return; // Messages are not acknowledged, so they arrive in the game later.
    if (s.key && s.ok && !s.verified && sessions.get(id) === s) {
      s.verified = true;
      found(id, true);
      if (c.key !== s.key) { c.key = s.key; events({ t: 'save', me }); }
      pp.verified(id, true, s.bound);
    }
  }

  function call(o) { state = o; events({ t: 'call', ...o }); }

  // ------------------------------------------------------------ who is online

  // Whoever is there answers when we connect. One after the other, while the list is on the screen and nobody is talking.
  const there = new Map();  // name on the network -> true or false
  const lookedAt = new Map();
  let looking = null;
  const STEP_MS = 400;
  const AGAIN_MS = 30000;
  const ANSWER_MS = 8000;

  function found(id, yes) {
    if (!contact(id) || there.get(id) === yes) return;
    there.set(id, yes);
    events({ t: 'there' });
  }
  function forgetThere() {
    lookedAt.clear();
    if (!there.size) return;
    there.clear();
    events({ t: 'there' });
  }
  function look() {
    if (!on || net !== 'online' || state.s !== 'idle' || document.hidden) return;
    const now = performance.now();
    for (const [id, at] of lookedAt) if (now - at > ANSWER_MS && !(sessions.get(id) || {}).verified) found(id, false);
    const next = me.contacts.find((c) => !(sessions.get(c.id) || {}).verified && !(now - lookedAt.get(c.id) < AGAIN_MS));
    if (!next) return;
    lookedAt.set(next.id, now);
    pp.open(next.id);
  }

  window.ppLocal = (o) => {
    if (!on) return;
    switch (o.t) {
      case 'status':
        // Without a line of our own we know nothing of the others.
        if (net === 'online' && o.s !== 'online') forgetThere();
        net = o.s;
        events({ t: 'net', s: o.s });
        break;
      case 'unavailable': found(o.peer, false); break;
      case 'open': {
        const s = { nonce: nonce(), mine: o.mine || '', theirs: o.theirs || '', verified: false };
        sessions.set(o.peer, s);
        pp.send(o.peer, { k: 'hello', pub: me.pub, nonce: s.nonce, name: me.name, friend: 'yes', ...(me.was && { was: me.was }), ...(me.account && { account: me.account }) });
        break;
      }
      case 'closed':
        if ((sessions.get(o.peer) || {}).verified) found(o.peer, false);
        sessions.delete(o.peer);
        break;
      case 'data': {
        // One after the other: a proof must not be looked at before the greeting it belongs to.
        const s = sessions.get(o.peer);
        if (s && o.d) queue = queue.then(() => data(o.peer, s, o.d)).catch((e) => console.warn(e));
        break;
      }
      case 'incoming': call({ s: 'ringing', id: o.peer, name: (contact(o.peer) || {}).name || '?', video: !!o.video }); break;
      case 'callstate':
        if (o.s === 'ended') call({ s: 'idle', reason: o.reason, name: (contact(o.peer) || {}).name });
        else call({ ...state, s: o.s, id: o.peer, name: (contact(o.peer) || {}).name || '?' });
        break;
      case 'remotecam': call({ ...state, theirs: !!o.on }); break;
      case 'nomic': events({ t: 'nomic' }); break;
      default:
    }
  };

  window.calls = {
    listen(f) { events = f; },
    state: () => state,
    on: () => on,
    online: () => on && net === 'online',
    /** true, false, or undefined while nobody knows. */
    there: (id) => there.get(id),
    /** The list of friends is on the screen, or no longer. */
    watch(yes) {
      if (!!looking === !!yes) return;
      clearInterval(looking);
      looking = yes ? setInterval(look, STEP_MS) : null;
    },
    async start(who) {
      if (on && me === who) return;
      this.stop();
      const k = await crypto.subtle.importKey('pkcs8', unb64(who.key), { name: 'Ed25519' }, false, ['sign']);
      me = who;
      key = k;
      on = true;
      // Only they get an answer from us, and so our address.
      pp.start({ id: me.id, hosts: me.hosts, iceServers: [...me.iceServers], volume: 1, friends: me.contacts.map((c) => c.id) });
      pp.quality(720, 1280, 1800000);
    },
    stop() {
      if (!on) return;
      pp.stop();
      on = false;
      net = '';
      key = null;
      sessions.clear();
      forgetThere();
      state = { s: 'idle' };
    },
    call(id, video) { call({ s: 'outgoing', id, name: contact(id).name, video }); pp.call(id, video); },
  };
})();
