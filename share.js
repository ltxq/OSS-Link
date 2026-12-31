// This phone's own screen, in the game, and the game's finger on it. Only in the Android app: window.Native films and touches
// (ShareService, HandService). Off until the owner taps Share, and Android asks once more each time. app.js tells us when the
// line to the game comes and goes; the pictures (VP8) go over a data channel of their own.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const native = window.Native && window.Native.share ? window.Native : null;
  const FULL = 90000;
  const LOW = 12000;
  const PART = 16000;
  const LEAST = 500000;
  const MOST = 8000000;
  /** How long it goes on without the game, in ms. */
  const ALONE = 90000;
  const T = {
    mirror: 'Show my screen in the game', title: 'This phone in the game', share: 'Share my screen', stop: 'Stop sharing', back: 'Back', allow: 'Allow touches', info: 'The switch is grey?',
    what: 'The game shows this phone\u2019s screen and can control it: open the Real Phone app on the phone in the game. While you share, everything on this screen can be seen there, also messages and codes. Some apps, such as banks, stay black.',
    see: 'Without touches the game can only watch. To allow them, switch on "OSS Link: control from the game" under Accessibility in the settings of Android.',
    hand: 'Touches are allowed. They only work while you share.',
    grey: 'If Android does not let you: open the info page of OSS Link, tap \u22ee at the top and "Allow restricted settings", then try again.',
    on: 'Your screen is being shared. Leave this app and use your phone as always.',
  };
  let line = null;          // { me, send }
  let can = false;          // this game knows what to do with it
  let on = false;
  let hand = false;
  let watched = false;
  let ch = null;
  let from = 0;
  let missing = true;       // a picture was left out: only a whole one helps
  let askedAt = -1e9;
  let bits = 4000000;
  let fine = 0;
  let aloneSince = 0;

  function looks() {
    const me = !!native && !!line && can;
    $('mirror').hidden = !me || on;
    $('sharestop').hidden = !on;
    $('sharego').hidden = $('shareback').hidden = on;
    $('allow').hidden = $('info').hidden = $('grey').hidden = on || hand;
    $('sharewhat').textContent = on ? T.on : T.what;
    $('sharehand').textContent = hand ? T.hand : T.see;
    if (on) $('share').hidden = false;
  }

  /** What the game has to know. */
  function tell() {
    if (!line || !can) return;
    line.send({ t: 'share', on, hand });
    // Nobody looks at the game's phone here meanwhile: it need not be drawn.
    line.send({ t: 'see', on: !on });
  }

  /** A way for the pictures, as soon as there are both: a line, and something to show. */
  function attach() {
    if (!on || !can || !line || !line.me.pc || ch) return;
    const c = ch = line.me.pc.createDataChannel('mine');
    c.binaryType = 'arraybuffer';
    c.bufferedAmountLowThreshold = LOW;
    missing = true;
    c.onopen = () => whole();
    c.onbufferedamountlow = () => { if (ch === c && missing) whole(); };
    c.onclose = () => { if (ch === c) ch = null; };
  }

  function whole() {
    const t = performance.now();
    if (t - askedAt < 400) return;
    askedAt = t;
    native.shareWhole();
  }

  function pace(n) { bits = Math.round(Math.max(LEAST, Math.min(MOST, n))); fine = performance.now(); native.shareBits(bits); }

  const num = (x) => typeof x === 'number' && isFinite(x);

  window.ossShare = {
    /** The line to the game stands, or is gone. */
    line(me, send) {
      line = me ? { me, send } : null;
      can = false;
      ch = null;
      watched = false;
      aloneSince = me ? 0 : performance.now();
      if (on) native.shareWatched(false);
      looks();
    },
    /** The second connection is there. */
    ready() { attach(); },
    /** That game was left, or it has sent us away: nobody is left who should see anything. */
    over() { if (on && native) native.share(false); $('share').hidden = true; },
    /** Says whether it was for us. */
    heard(d) {
      if (!native) return false;
      switch (d.t) {
        case 'can': can = !!d.share; looks(); tell(); attach(); return true;
        case 'watch': watched = !!d.on; if (on) { native.shareWatched(watched); if (watched) { missing = true; askedAt = -1e9; whole(); } } return true;
        case 'whole': missing = true; if (on) whole(); return true;
        case 'unshare': native.share(false); return true;
        case 'hand':
          if (!on || !hand) return true;
          if (/^[dmu]$/.test(d.k) && num(d.x) && num(d.y)) native.handTouch(d.k, d.x, d.y);
          else if (d.k === 'w' && num(d.x) && num(d.y) && num(d.by)) native.handWheel(d.x, d.y, d.by);
          else if (d.k === 'key') native.handKey(String(d.key));
          else if (d.k === 'text' && typeof d.s === 'string') native.handText(d.s.slice(0, 4000));
          return true;
        default: return false;
      }
    },
    // ---------------------------------------------------------- from Android
    state(now, touch) {
      const changed = now !== on;
      on = now;
      hand = touch;
      if (changed) {
        if (on) { from = 0; bits = 4000000; pace(bits); native.shareWatched(watched); aloneSince = line ? 0 : performance.now(); }
        else { if (ch) { const c = ch; ch = null; try { c.close(); } catch (e) {} } $('share').hidden = true; }
      }
      looks();
      tell();
      attach();
    },
    picture(b64, key, ms) {
      if (!ch || ch.readyState !== 'open') { missing = true; return; }
      if (!key && missing) { if (ch.bufferedAmount < LOW) whole(); return; }
      if (ch.bufferedAmount > FULL) { if (!missing) pace(bits * 0.65); missing = true; return; }
      if (key) missing = false;
      if (performance.now() - fine > 3000 && bits < MOST) pace(bits * 1.3);
      const all = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      if (!from) from = ms;
      for (let at = 0; at < all.length; at += PART) {
        const part = all.subarray(at, at + PART);
        const m = new Uint8Array(part.length + (at ? 1 : 5));
        m[0] = (key ? 1 : 0) | (at + PART >= all.length ? 2 : 0) | (at ? 0 : 4);
        if (!at) new DataView(m.buffer).setUint32(1, Math.max(0, Math.round((ms - from) * 10)), true);
        m.set(part, at ? 1 : 5);
        try { ch.send(m); } catch (e) { missing = true; return; }
      }
    },
    typing(yes) { if (line && can) line.send({ t: 'write', on: yes }); },
    /** Every three seconds, also while nobody sees this page. */
    tick() {
      if (line) line.send({ t: 'beat', at: performance.now() });
      else if (aloneSince && performance.now() - aloneSince > ALONE) native.share(false);
    },
    /** Back was pressed. */
    back() { if ($('share').hidden || on) return false; $('share').hidden = true; return true; },
  };

  for (const [id, s] of Object.entries({ mirror: T.mirror, sharetitle: T.title, sharego: T.share, sharestop: T.stop, shareback: T.back, allow: T.allow, info: T.info, grey: T.grey })) $(id).textContent = s;
  $('mirror').onclick = () => { looks(); $('share').hidden = false; };
  $('sharego').onclick = () => native.share(true);
  $('sharestop').onclick = () => native.share(false);
  $('shareback').onclick = () => { $('share').hidden = true; };
  $('allow').onclick = () => native.allowHand();
  $('info').onclick = () => native.appInfo();
})();
