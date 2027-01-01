// The port's SETTINGS menu (deluxe; docs/SETTINGS.md), in the manner of
// katam-port's (its SETTINGS sections, opened from the front end and the pause
// menu). Self-contained: it adds its own styles, its menu button, the SETTINGS
// entry it draws beside the game's main menu and pause menu, and the menu.
//
// What it is:
//   - every option the page had in buttons and URL parameters, in sections
//     (PLAYERS, CONTROLS, DISPLAY, AUDIO, DISC & SAVES, ACCESSIBILITY, ABOUT),
//     kept per device in localStorage ("fsaport.settings"; the picture, the
//     touch pad, rumble and the remapping keep the keys they had); a URL
//     parameter still wins for that visit (window.fsaSettings.params());
//   - drawn by the page in the style of the game's own windows (the parchment
//     panel and frame of the game's prompts, its green banner and yellow
//     lettering, the lit "paper" of its selected choice), over the picture;
//   - driven by any GameCube-style input: every gamepad (positional: bottom
//     button chooses, right button goes back, Start closes), the keyboard
//     (arrows / WASD, Enter / Space, Escape / Backspace) and touch / mouse;
//   - the game is paused while it is open: the page stops delivering
//     retraces and alarms (fsaClock.pause, fsa_sched.js) and suspends the
//     sound, so the game is frozen between two frames and resumes exactly
//     where it was. In an online room the game cannot stop for one player:
//     it keeps running and this browser's pads are neutral while it is open.
//
// The way in: the menu button (top right), Escape or F1, and beside the
// game's own menus (platform/settings.cpp, game/src/port/settings_game.cpp):
// on the main menu a SETTINGS button left of Options (cursor on Options, then
// Left), on the pause menu a SETTINGS row under the window (cursor on the
// last row, then Down); Z opens it at once on both; a tap or click on the
// entry too.
(function () {
  'use strict';

  var STORE = 'fsaport.settings';
  var q = new URLSearchParams(location.search);
  var store = {};
  try { store = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { store = {}; }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(store)); } catch (e) { /* private mode */ } }
  // Settings key -> URL parameter (the same names the page always took).
  var URLKEY = {
    deadzone: 'deadzone', padface: 'padface', rumble: 'rumble', coopview: 'coopview', coopviewpos: 'coopviewpos',
    maxplayers: 'maxplayers', roster: 'roster', relay: 'relay', volume: 'volume', mute: 'mute',
    touchsize: 'touchsize', scaling: 'scaling', intscale: 'intscale', menutext: 'menutext', motion: 'motion',
    contrast: 'contrast', seats: 'seats', touch: 'touch',
  };
  function fromUrl(k) { return !!URLKEY[k] && q.has(URLKEY[k]); }
  function get(k, def) {
    if (fromUrl(k)) return q.get(URLKEY[k]);
    return k in store && store[k] !== null ? String(store[k]) : def === undefined ? null : def;
  }
  function set(k, v) { store[k] = v; save(); }
  // The URL's parameters with the stored settings under them.
  function params() {
    var p = new URLSearchParams(location.search);
    for (var k in store) { var n = URLKEY[k] || k; if (!p.has(n) && store[k] !== null) p.set(n, String(store[k])); }
    return p;
  }
  var log = function (s) { (window.fsaLog || console.log)('[settings] ' + s); };

  //====================================================================
  // Styles: the game's windows (see the prompt "Would you like to create a
  // file..." and the main menu): parchment in an orange-brown frame on an
  // olive field, dark rounded lettering, the selected choice on lighter
  // paper; banners green with yellow outlined titles.
  //====================================================================
  var NOISE = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E" +
    "%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .32 " +
    "0 0 0 0 .2 0 0 0 0 .04 0 0 0 .26 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";
  var css = document.createElement('style');
  css.textContent = [
    ':root { --fsm-ink: #2b1a07; --fsm-paper: #dcb84c; --fsm-paper2: #e8cb66; --fsm-frame: #c06a26; --fsm-frame2: #8a4614;',
    '  --fsm-field: #5f5527; --fsm-lit: #f8efd2; --fsm-green: #6fb12d; --fsm-green2: #3c7a19; --fsm-gold: #ffe04a; --fsm-u: 1px; }',
    // The page's own buttons move into the menu: only the menu button stays.
    'body.fsm-on #bar > button:not(#fsm-btn):not(#phones) { display: none !important; }',
    '#fsm-btn { display: flex; align-items: center; gap: 6px; }',
    '#fsm-btn svg { width: 15px; height: 15px; }',
    '#fsm { position: fixed; inset: 0; z-index: 80; display: none; align-items: center; justify-content: center;',
    '  padding: calc(var(--safe-t, 0px) + 10px) calc(var(--safe-r, 0px) + 10px) calc(var(--safe-b, 0px) + 10px) calc(var(--safe-l, 0px) + 10px);',
    '  background: rgba(16, 12, 4, .5); touch-action: manipulation; -webkit-user-select: none; user-select: none; }',
    '#fsm.open { display: flex; }',
    '#fsm .win { position: relative; display: flex; flex-direction: column; width: min(760px, 100%); max-height: min(100%, 720px);',
    '  padding: 14px; border-radius: 10px; background: var(--fsm-field); background-image: ' + NOISE + ';',
    '  box-shadow: inset 0 0 0 3px #3e3410, inset 0 0 22px rgba(0,0,0,.55), 0 18px 50px -12px rgba(0,0,0,.9);',
    '  font: 700 calc(17px * var(--fsm-scale, 1))/1.25 "Trebuchet MS", "Verdana", "Segoe UI", system-ui, sans-serif; color: var(--fsm-ink); }',
    '#fsm .head { display: flex; align-items: center; gap: 10px; margin: 0 0 10px; }',
    '#fsm .banner { flex: 1; display: flex; align-items: center; min-height: 52px; padding: 4px 18px; border-radius: 4px;',
    '  background: linear-gradient(180deg, #82c43a, var(--fsm-green) 40%, #4f9221); background-blend-mode: multiply;',
    '  clip-path: polygon(0 6%, 4% 0, 30% 5%, 55% 0, 80% 4%, 100% 0, 99% 50%, 100% 100%, 70% 95%, 45% 100%, 20% 96%, 0 100%, 1% 50%);',
    '  box-shadow: inset 0 -4px 0 rgba(0,0,0,.18); }',
    '#fsm .title { font: 700 calc(30px * var(--fsm-scale, 1))/1.1 "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif;',
    '  color: var(--fsm-gold); letter-spacing: .02em; -webkit-text-stroke: 5px #23440c; paint-order: stroke fill;',
    '  text-shadow: 0 3px 0 rgba(0,0,0,.35); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '#fsm .crumb { margin-left: 12px; color: #e9f5c8; font-size: .8em; -webkit-text-stroke: 3px #23440c; paint-order: stroke fill; }',
    '#fsm .hbtn { width: 46px; height: 46px; flex: none; border-radius: 50%; border: 3px solid #e7dcc0; cursor: pointer;',
    '  background: radial-gradient(circle at 50% 35%, #b9b4d2, #8b84ad 70%); color: #fff; font: 900 22px/1 system-ui, sans-serif;',
    '  -webkit-text-stroke: 3px #3a3366; paint-order: stroke fill; box-shadow: 0 3px 0 rgba(0,0,0,.35); }',
    '#fsm .hbtn:active { transform: translateY(2px); }',
    '#fsm .panel { position: relative; display: flex; flex-direction: column; min-height: 0; flex: 1; padding: 12px;',
    '  border-radius: 6px; background: linear-gradient(180deg, #d77d32, var(--fsm-frame) 30%, #a85a1f);',
    '  box-shadow: inset 0 0 0 2px var(--fsm-frame2), inset 0 0 12px rgba(80,30,0,.6), 0 4px 0 rgba(0,0,0,.25); }',
    '#fsm .paper { min-height: 0; flex: 1; display: flex; flex-direction: column; border-radius: 3px;',
    '  background: var(--fsm-paper); background-image: ' + NOISE + ', linear-gradient(180deg, var(--fsm-paper2), var(--fsm-paper));',
    '  box-shadow: inset 0 0 0 2px rgba(110,60,10,.35), inset 0 0 18px rgba(120,70,10,.35); }',
    '#fsm .list { min-height: 0; flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 8px 10px; scrollbar-width: thin;',
    '  scrollbar-color: #9a6a24 transparent; touch-action: pan-y; }',
    '#fsm .row { display: flex; align-items: center; gap: 12px; min-height: 44px; margin: 2px 0; padding: 6px 12px;',
    '  border-radius: 3px; cursor: pointer; transition: background .08s, transform .08s; }',
    '#fsm .row .lbl { flex: 1; min-width: 0; }',
    '#fsm .row .val { flex: none; max-width: 58%; display: flex; align-items: center; gap: 6px; text-align: right;',
    '  font-weight: 700; color: #5a3208; overflow: hidden; }',
    '#fsm .row .val span.t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '#fsm .row .arr { width: 30px; height: 30px; flex: none; display: none; align-items: center; justify-content: center;',
    '  border-radius: 50%; color: #8a4614; font-size: 15px; cursor: pointer; }',
    '#fsm .row.sel .arr { display: flex; }',
    '#fsm .row.sel { background: var(--fsm-lit); transform: rotate(-.5deg);',
    '  box-shadow: 0 0 0 2px rgba(255,255,255,.5), 2px 3px 0 rgba(90,50,0,.25); }',
    '#fsm .row.dim { opacity: .5; }',
    '#fsm .row.sec .lbl::after { content: " ›"; color: #8a4614; }',
    '#fsm .row.head2 { min-height: 0; padding: 10px 12px 2px; cursor: default; color: #7a4610; font-size: .78em;',
    '  letter-spacing: .08em; text-transform: uppercase; }',
    '#fsm .row.info { cursor: default; }',
    '#fsm .row.armed { background: #ffd9a8; }',
    '#fsm .row .sw { display: inline-block; width: 14px; height: 14px; border-radius: 3px; border: 2px solid #3a2208; }',
    '#fsm .row input[type=text] { width: 14em; max-width: 100%; font: inherit; padding: 4px 8px; border-radius: 3px;',
    '  border: 2px solid #8a4614; background: #fff8e2; color: var(--fsm-ink); }',
    '#fsm .desc { min-height: 2.6em; margin: 10px 2px 0; padding: 8px 12px; border-radius: 3px; font-weight: 600; font-size: .86em;',
    '  color: #f7ecca; background: rgba(40, 24, 6, .55); box-shadow: inset 0 0 0 2px rgba(255,220,150,.18); }',
    '#fsm .hints { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px 16px; margin: 10px 4px 0; color: #f3ecd2;',
    '  font-size: .8em; -webkit-text-stroke: 3px #2c2208; paint-order: stroke fill; }',
    '#fsm .hints b { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; height: 24px; margin-right: 5px;',
    '  padding: 0 4px; border-radius: 12px; border: 2px solid #e8e0f0; font: 900 13px/1 system-ui, sans-serif; -webkit-text-stroke: 0;',
    '  vertical-align: middle; }',
    '#fsm .hints b.a { background: #9b93c4; color: #3fe0d0; text-shadow: 0 0 2px #223; }',
    '#fsm .hints b.b { background: #d4a3ad; color: #e5283a; }',
    '#fsm .hints b.s { background: #8d8d8d; color: #fff; border-radius: 6px; }',
    '#fsm .banner2 { margin: 0 0 8px; padding: 6px 10px; border-radius: 3px; background: #7a2a10; color: #ffe9c0; font-size: .85em; }',
    // Accessibility: larger text, more contrast, no motion.
    '#fsm.contrast { --fsm-paper: #f3e2a6; --fsm-paper2: #fbefc4; --fsm-lit: #ffffff; }',
    '#fsm.contrast .row.sel { box-shadow: 0 0 0 4px #000; }',
    '#fsm.contrast .desc { background: #000; color: #fff; }',
    'body.fsm-still #fsm *, body.fsm-still #fsm-entry, body.fsm-still #fsm-entry * { transition: none !important; animation: none !important; }',
    'body.fsm-still #fsm .row.sel { transform: none; }',
    // The entry beside the game's own menus.
    '#fsm-entry { position: fixed; z-index: 7; display: none; align-items: center; justify-content: center; cursor: pointer;',
    '  font: 700 calc(var(--h) * .5)/1 "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif; color: #f6e08a;',
    '  letter-spacing: .02em; touch-action: manipulation; opacity: .85; filter: saturate(.75) brightness(.93);',
    '  transition: opacity .1s, filter .1s; }',
    '#fsm-entry .bg { position: absolute; inset: 0; background: linear-gradient(180deg, #8cc94a, #5f9f2a 55%, #4a8820);',
    '  clip-path: polygon(0 8%, 6% 0, 40% 6%, 70% 0, 100% 5%, 98% 50%, 100% 96%, 60% 100%, 30% 94%, 3% 100%, 1% 55%);',
    '  box-shadow: inset 0 -5px 0 rgba(0,0,0,.18); }',
    '#fsm-entry span { position: relative; -webkit-text-stroke: calc(var(--h) * .1) #2a4810; paint-order: stroke fill; }',
    '#fsm-entry.show { display: flex; }',
    '#fsm-entry.lit { opacity: 1; filter: none; color: var(--fsm-gold); animation: fsm-bob .9s ease-in-out infinite; }',
    // The Status screen's rows: a dark brown frame round a lighter brown field,
    // cream lettering outlined in black; the selected one pale with salmon lettering.
    '#fsm-entry.pause { font-size: calc(var(--h) * .56); color: #fff3c4; }',
    '#fsm-entry.pause .bg { background: #8a5a26; clip-path: none; border-radius: 2px;',
    '  box-shadow: inset 0 0 0 calc(var(--h) * .13) #6e4318, 2px 3px 0 rgba(40,20,0,.35); }',
    '#fsm-entry.pause span { -webkit-text-stroke: calc(var(--h) * .07) #1a0d02; }',
    '#fsm-entry.pause.lit { color: #c86f5a; animation: none; }',
    '#fsm-entry.pause.lit .bg { background: linear-gradient(180deg, #fdf9da, #f0e6a8); box-shadow: inset 0 0 0 calc(var(--h) * .13) #a87d3e, 2px 3px 0 rgba(40,20,0,.35); }',
    '#fsm-entry.pause.lit span { -webkit-text-stroke: calc(var(--h) * .05) #fff8e0; }',
    '#fsm-entry i { position: absolute; right: calc(var(--h) * -.25); top: calc(var(--h) * -.3); display: flex; align-items: center;',
    '  justify-content: center; width: calc(var(--h) * .55); height: calc(var(--h) * .55); border-radius: 50%; font: 900 calc(var(--h) * .3)/1 system-ui, sans-serif;',
    '  color: #c8b6f0; -webkit-text-stroke: 0; background: #3d3560; border: 2px solid #e8e0f0; font-style: normal; }',
    '#fsm-veil { position: fixed; z-index: 7; display: none; pointer-events: none; border-radius: 3px;',
    '  background: rgba(60, 34, 8, .5); mix-blend-mode: multiply; }',
    '@keyframes fsm-bob { 50% { transform: translateY(calc(var(--h) * -.08)); } }',
    // The pad test (fsa_coop.js) above the menu while the menu is open.
    '#fsm.open ~ #padtest, body.fsm-open #padtest { z-index: 90; }',
    // Touch pad size.
    'body.fsm-ts { --stick: calc(min(42vw, 28vh, 210px) * var(--fsm-ts)); --face: calc(min(17vw, 11vh, 78px) * var(--fsm-ts)); }',
    '@media (orientation: landscape) { body.fsm-ts { --stick: calc(min(40vh, 190px) * var(--fsm-ts)); --face: calc(min(19vh, 80px) * var(--fsm-ts)); } }',
    // Short screens (a phone held sideways): more rows, less chrome.
    '@media (max-height: 520px) { #fsm .win { padding: 6px 8px; } #fsm .head { margin-bottom: 6px; } #fsm .banner { min-height: 40px; }',
    '  #fsm .title { font-size: 22px; } #fsm .hbtn { width: 38px; height: 38px; font-size: 18px; } #fsm .panel { padding: 6px; }',
    '  #fsm .row { min-height: 38px; padding: 4px 10px; } #fsm .desc { min-height: 0; margin-top: 6px; padding: 5px 10px; font-size: .78em; }',
    '  #fsm .hints { display: none; } }',
    '@media (max-width: 560px) { #fsm .win { padding: 8px; } #fsm .title { font-size: 22px; } #fsm .hbtn { width: 40px; height: 40px; }',
    '  #fsm .row { min-height: 42px; padding: 5px 8px; } #fsm .panel { padding: 7px; } }',
  ].join('\n');
  document.head.appendChild(css);
  document.body.classList.add('fsm-on');

  //====================================================================
  // Pieces of the page the menu drives.
  //====================================================================
  var $ = function (id) { return document.getElementById(id); };
  function coop() { return window.fsaCoop || null; }
  function running() { return document.body.classList.contains('running'); }
  function rt(name) { try { return typeof Module !== 'undefined' && Module[name] ? Module[name] : null; } catch (e) { return null; } }
  function net() { return (typeof Module !== 'undefined' && Module.fsaNetSession) || window.fsaNetSession || null; }
  function isTouchOn() { return document.body.classList.contains('touch-on'); }

  // Audio: applied as soon as the game's sound exists.
  function applyAudio() {
    var a = rt('fsaAudio');
    if (!a) { setTimeout(applyAudio, 500); return; }
    a.setVolume(Number(get('volume', '100')) / 100);
    a.setMuted(get('mute', '0') === '1');
  }
  applyAudio();

  // Picture scaling: smooth / sharp, and whole multiples of the picture's
  // 480 lines (layout hook after index.html's fit()).
  function applyScaling() {
    var cv = $('canvas');
    if (!cv) return;
    cv.style.imageRendering = get('scaling', 'smooth') === 'sharp' ? 'pixelated' : '';
    if (get('intscale', '0') === '1') {
      var h = parseFloat(cv.style.height), w = parseFloat(cv.style.width);
      var dpr = window.devicePixelRatio || 1, n = Math.floor(h * dpr / 480);
      if (h && w && n >= 1) {
        var h2 = n * 480 / dpr;
        cv.style.width = Math.round(w * h2 / h) + 'px';
        cv.style.height = Math.round(h2) + 'px';
      }
    }
  }
  if (window.layoutHooks) window.layoutHooks.push(applyScaling);
  function relayout() { window.dispatchEvent(new Event('resize')); }

  // Touch pad size.
  function applyTouchSize() {
    var f = Number(get('touchsize', '100')) / 100;
    document.body.classList.toggle('fsm-ts', f !== 1);
    document.body.style.setProperty('--fsm-ts', String(f));
  }
  applyTouchSize();
  // The on-screen controller: touch.js keeps on / off itself ("fsaport.touch",
  // written at every load); Auto (on where the screen is a touch screen) is
  // this menu's, applied at each load over what touch.js decided.
  function setTouchMode(mode, quiet) {
    var coarse = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    var want = mode === 'auto' ? coarse : mode === 'on';
    if (want !== isTouchOn() && $('touchtoggle')) $('touchtoggle').click();
    if (!quiet) set('touch', mode);
  }
  function touchMode() { return get('touch') || (isTouchOn() ? 'on' : 'off'); }
  if (get('touch')) setTouchMode(get('touch'), true);

  // Accessibility (the menu's own look).
  function applyAccess() {
    document.body.classList.toggle('fsm-still', get('motion', 'full') === 'reduced');
    menu.classList.toggle('contrast', get('contrast', '0') === '1');
    menu.style.setProperty('--fsm-scale', get('menutext', 'normal') === 'large' ? '1.2' : '1');
  }

  //====================================================================
  // The menu's DOM.
  //====================================================================
  var menu = document.createElement('div');
  menu.id = 'fsm';
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-modal', 'true');
  menu.setAttribute('aria-label', 'Settings');
  menu.innerHTML =
    '<div class="win"><div class="head"><button type="button" class="hbtn back" aria-label="Back">‹</button>' +
    '<div class="banner"><div class="title">Settings</div><div class="crumb"></div></div>' +
    '<button type="button" class="hbtn close" aria-label="Close">×</button></div>' +
    '<div class="panel"><div class="paper"><div class="list" role="listbox"></div></div></div>' +
    '<div class="desc" aria-live="polite"></div>' +
    '<div class="hints"><span><b class="a">A</b>Choose</span><span><b class="b">B</b>Back</span>' +
    '<span>◀ ▶ Change</span><span><b class="s">START</b>Close</span></div></div>';
  document.body.appendChild(menu);
  var listEl = menu.querySelector('.list'), titleEl = menu.querySelector('.title'), crumbEl = menu.querySelector('.crumb');
  var descEl = menu.querySelector('.desc');
  menu.querySelector('.back').addEventListener('click', function () { back(); });
  menu.querySelector('.close').addEventListener('click', function () { close('button'); });
  menu.addEventListener('pointerdown', function (e) { if (e.target === menu) close('outside'); });
  applyAccess();

  // The menu button: the one control left on the page.
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'fsm-btn';
  btn.title = 'Settings (Esc)';
  btn.setAttribute('aria-label', 'Settings');
  btn.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
    '<circle cx="10" cy="10" r="3"/><path d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3M4 4l2.1 2.1M13.9 13.9L16 16M4 16l2.1-2.1M13.9 6.1L16 4"/></svg>' +
    '<span>Menu</span>';
  btn.addEventListener('click', function () { if (isOpen) close('button'); else open('button'); });
  var bar = $('bar');
  if (bar) bar.appendChild(btn); else document.body.appendChild(btn);

  // The entry beside the game's menus.
  var entry = document.createElement('div');
  entry.id = 'fsm-entry';
  entry.setAttribute('role', 'button');
  entry.setAttribute('aria-label', 'Settings');
  entry.innerHTML = '<div class="bg"></div><span>Settings</span><i aria-hidden="true">Z</i>';
  document.body.appendChild(entry);
  entry.addEventListener('click', function () { open('entry'); });
  var veil = document.createElement('div');
  veil.id = 'fsm-veil';
  document.body.appendChild(veil);
  entry.addEventListener('pointerenter', function () { var f = rt('_fsa_settings_select'); if (f) f(1); });

  //====================================================================
  // The model: sections of rows. A row: {label, desc, kind: 'choice' |
  // 'action' | 'info' | 'section' | 'text' | 'bind' | 'head', value(),
  // options / step(dir), act(), text}. Rows are built when shown, so they
  // follow the devices and the game.
  //====================================================================
  function choice(label, desc, opts, getv, setv, extra) {
    var r = { kind: 'choice', label: label, desc: desc, opts: opts,
      value: function () { var v = String(getv()); var o = opts.filter(function (x) { return String(x[0]) === v; })[0]; return o ? o[1] : v; },
      step: function (dir) {
        var v = String(getv()), i = opts.map(function (x) { return String(x[0]); }).indexOf(v);
        i = i < 0 ? 0 : (i + dir + opts.length) % opts.length;
        setv(opts[i][0]);
      } };
    if (extra) for (var k in extra) r[k] = extra[k];
    return r;
  }
  function action(label, desc, act, extra) {
    var r = { kind: 'action', label: label, desc: desc, act: act };
    if (extra) for (var k in extra) r[k] = extra[k];
    return r;
  }
  function info(label, value, desc) { return { kind: 'info', label: label, desc: desc || '', value: function () { return value; } }; }
  function head(label) { return { kind: 'head', label: label }; }
  function section(id, label, desc) { return { kind: 'section', id: id, label: label, desc: desc }; }
  function urlNote(k) { return fromUrl(k) ? ' (The page address sets this for this visit: ?' + URLKEY[k] + '=' + q.get(URLKEY[k]) + '.)' : ''; }
  // An action that asks for a second press first (works with a pad: no browser dialog).
  function confirmAction(label, desc, act, warn) {
    return action(label, desc, function (row) {
      if (armed === row.label) { armed = null; act(); return; }
      armed = row.label;
      flash(warn || 'Press again to confirm.');
    }, { armable: true });
  }
  var armed = null;
  var flashText = '';
  function flash(t) { flashText = t; render(); }

  var COLORS = ['#3fb950', '#f85149', '#58a6ff', '#bc8cff'];
  var GC_LABEL = { A: 'A', B: 'B', X: 'X', Y: 'Y', Z: 'Z', L: 'L', R: 'R', START: 'START', UP: 'D-pad up', DOWN: 'D-pad down',
                   LEFT: 'D-pad left', RIGHT: 'D-pad right', SUP: 'Stick up', SDOWN: 'Stick down', SLEFT: 'Stick left', SRIGHT: 'Stick right',
                   CUP: 'C stick up', CDOWN: 'C stick down', CLEFT: 'C stick left', CRIGHT: 'C stick right' };
  var FAMILY_NAME = { xbox: 'Xbox / XInput pads', ps: 'PlayStation pads', switch: 'Switch Pro', 'joycon-pair': 'Joy-Con pair',
                      'joycon-l': 'Joy-Con (L)', 'joycon-r': 'Joy-Con (R)', '8bitdo': '8BitDo pads', generic: 'Other pads' };
  var CONTROL_NAME = {
    xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', back: 'View', start: 'Menu', ls: 'LS click', rs: 'RS click' },
    ps: { a: 'Cross', b: 'Circle', x: 'Square', y: 'Triangle', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', back: 'Share', start: 'Options', ls: 'L3', rs: 'R3' },
    switch: { a: 'B', b: 'A', x: 'Y', y: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', back: '−', start: '+', ls: 'LS click', rs: 'RS click' },
  };
  CONTROL_NAME['joycon-pair'] = CONTROL_NAME.switch;
  function controlName(fam, c) {
    var t = CONTROL_NAME[fam] || {};
    if (t[c]) return t[c];
    return { a: 'South', b: 'East', x: 'West', y: 'North', lb: 'L shoulder', rb: 'R shoulder', lt: 'L trigger', rt: 'R trigger',
             back: 'Back', start: 'Start', ls: 'L stick click', rs: 'R stick click', up: 'D-pad up', down: 'D-pad down',
             left: 'D-pad left', right: 'D-pad right' }[c] || c;
  }
  function keyName(code) {
    if (!code) return '—';
    return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, 'Arrow ').replace('ShiftLeft', 'Left Shift')
      .replace('ShiftRight', 'Right Shift').replace('Numpad', 'Num ');
  }
  function loadRemap() { try { return JSON.parse(localStorage.getItem('fsaport.remap') || '{}') || {}; } catch (e) { return {}; } }
  function saveRemap(m) { try { localStorage.setItem('fsaport.remap', JSON.stringify(m)); } catch (e) { /* private mode */ } if (coop()) coop().remap(); }

  var TOP = [
    section('players', 'Players', 'Who plays with which controller; joining and leaving; the GBA views; online rooms.'),
    section('controls', 'Controls', 'Button mapping per keyboard and controller, the stick dead zone, rumble, the touch pad, a controller test.'),
    section('display', 'Display', 'Aspect ratio, zoom, the edge of an area, fullscreen and scaling.'),
    section('audio', 'Audio', 'Volume and mute.'),
    section('saves', 'Disc & saves', 'The disc image kept in this browser, the memory card, backups of your saves.'),
    section('access', 'Accessibility', 'Larger and clearer menus, less motion.'),
    section('about', 'About', 'Version, licences and the log.'),
    { kind: 'action', label: 'Return to the game', desc: 'Close the menu (Start, or B here).', act: function () { close('row'); } },
  ];

  function rowsFor(id) {
    var c = coop(), rows = [];
    if (id === 'top') return TOP;
    if (id === 'players') {
      if (!c || !c.enabled()) {
        rows.push(info('Local co-op', 'off', 'Local co-op is off on this page (?coop=0, or a harness run drives the pads).'));
      } else {
        var st = c.state(), list = c.list();
        rows.push(head('Players'));
        for (var s = 0; s < 4; s++) {
          if (!(st.joined >> s & 1)) continue;
          (function (s) {
            var dev = list.filter(function (d) { return d.slot === s; })[0];
            var name = dev ? dev.name : s === 0 ? 'any device (' + (list.filter(function (d) { return d.follows; }).map(function (d) { return d.name; })[0] || 'free devices') + ')' : 'nobody yet';
            if (s === 0) rows.push(info('P1 (' + c.names[0] + ')', name, 'Player 1. Every device nobody has joined with plays player 1.'));
            else rows.push(confirmAction('P' + (s + 1) + ' (' + c.names[s] + ')', 'Player ' + (s + 1) + '. Choose to remove them from the game (they can join again).',
              function () { c.leave(s); }, 'Press again: P' + (s + 1) + ' leaves the game.'));
            rows[rows.length - 1].color = COLORS[s];
            rows[rows.length - 1].value = function () { return name; };
          })(s);
        }
        if (c.canJoin() && !c.net) {
          rows.push(action('Add a player with the touch pad', 'The on-screen pad becomes the next player. On a controller, press Start (or the Guide / Home button); on the keyboard, ; for the arrow-keys player.',
            function () { c.join(null); render(); }));
        }
        rows.push(choice('Most players', 'Joining stops at this many players (the game has four Links).' + urlNote('maxplayers'),
          [[1, '1'], [2, '2'], [3, '3'], [4, '4']], function () { return c.maxPlayers(); },
          function (v) { c.maxPlayers(Number(v)); set('maxplayers', Number(v)); }));
        rows.push(choice('Player list on screen', 'The small list at the top right: shown for a few seconds when players change (Auto), always, or never.' + urlNote('roster'),
          [['auto', 'Auto'], ['on', 'Always'], ['off', 'Never']], function () { return c.roster(); },
          function (v) { c.roster(v); set('roster', v); }));
      }
      rows.push(head('GBA screens'));
      var v = window.fsaCoopViews;
      rows.push(choice('In houses and caves', 'In multiplayer a player inside a house or cave sees it on their GBA. Here it is drawn beside the picture: by the game\'s own GameCube drawing, a native rebuild, or not at all.' + urlNote('coopview'),
        [['gc', 'GameCube-drawn'], ['native', 'Native'], ['off', 'Off']], function () { return v ? v.mode() : get('coopview', 'gc'); },
        function (m) { if (v) v.mode(m); set('coopview', m); }, { dim: !v }));
      rows.push(choice('Where', 'Beside the picture when the window has room for it (else in the corners), or always in the corners over it.' + urlNote('coopviewpos'),
        [['auto', 'Beside'], ['corners', 'Corners']], function () { return v ? v.place() : get('coopviewpos', 'auto'); },
        function (m) { if (v) v.place(m); set('coopviewpos', m); }, { dim: !v }));
      rows.push(head('Online'));
      rows.push(section('online', 'Online rooms', 'Play in one room over the internet: create one or join one by its code.'));
      return rows;
    }
    if (id === 'online') {
      var sess = net();
      if (sess) {
        rows.push(info('Room', sess.room || '?', 'Give this code to the other players: they join it from Online rooms > Join a room.'));
        rows.push(info('Your seat', 'P' + (sess.seat + 1) + ' of ' + (sess.seats || '?')));
        var peers = [];
        if (sess.peers) sess.peers.forEach(function (p, seat) { peers.push('P' + (seat + 1) + (p.rtt ? ' ' + Math.round(p.rtt) + ' ms' : '')); });
        rows.push(info('Players', peers.join(', ') || '—'));
        rows.push(confirmAction('Leave the room', 'Leave the room and restart the game alone.', function () {
          var p = new URLSearchParams(location.search); ['room', 'seat', 'create', 'autostart'].forEach(function (k) { p.delete(k); });
          location.search = p.toString();
        }, 'Press again: leave the room (the page restarts).'));
        return rows;
      }
      var relay = get('relay', '');
      var hasRelay = window.fsaHosting !== 'static' || !!relay;
      rows.push(textRow('Relay server', 'The server that connects the players (docs/NETPLAY.md, netplay/relay.mjs). Empty: ' +
        (window.fsaHosting === 'static' ? 'none on this site.' : 'the one next to this page.') + urlNote('relay'),
        function () { return get('relay', ''); }, function (t) { set('relay', t.trim() || null); }, 'wss://example/'));
      rows.push(choice('Seats in a new room', 'How many players a room you create takes.', [[2, '2'], [3, '3'], [4, '4']],
        function () { return get('seats', '2'); }, function (n) { set('seats', Number(n)); }));
      rows.push(confirmAction('Create a room', hasRelay ? 'Restart the game in a new room; its code is shown to give to the others.' : 'Needs a relay server (above).',
        function () { goRoom('new'); }, 'Press again: the page restarts into a new room.'));
      rows[rows.length - 1].dim = !hasRelay;
      rows.push(textRow('Join a room', 'Type the room\'s code and press Enter (the page restarts into the room).', function () { return ''; },
        function (t) { if (t.trim()) goRoom(t.trim().toUpperCase()); }, 'CODE'));
      return rows;
    }
    if (id === 'controls') {
      rows.push(head('Buttons'));
      rows.push(section('remap', 'Remap buttons', 'Change which key or controller button presses each GameCube button, per keyboard set and per kind of controller.'));
      var po = c ? c.options() : { face: get('padface', 'label'), deadzone: Number(get('deadzone', '0.15')) };
      rows.push(choice('Face buttons', 'Label: the button lettered A is A (on an Xbox pad the letters match). GameCube: by position, B left of A and X right of it, as on a GameCube pad.' + urlNote('padface'),
        [['label', 'By label'], ['gc', 'GameCube positions']], function () { return po.face; },
        function (f) { if (c) c.options({ face: f }); set('padface', f); }));
      var dz = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4];
      rows.push(choice('Stick dead zone', 'How far a stick moves before the game sees it. Raise it if a worn stick drifts.' + urlNote('deadzone'),
        dz.map(function (d) { return [d, Math.round(d * 100) + ' %']; }), function () { return po.deadzone; },
        function (d) { if (c) c.options({ deadzone: Number(d) }); set('deadzone', Number(d)); }));
      rows.push(head('Rumble'));
      rows.push(choice('Rumble', 'Controller vibration when the game rumbles (it rumbles player 1\'s pad).' + urlNote('rumble'),
        [[1, 'On'], [0, 'Off']], function () { return c ? (c.rumble() ? 1 : 0) : get('rumble', '1'); },
        function (on) { if (c) c.rumble(Number(on) === 1); else set('rumble', Number(on)); }));
      rows.push(action('Test rumble', 'Every connected controller rumbles briefly.', function () { testRumble(); }));
      rows.push(head('Touch pad'));
      rows.push(choice('On-screen controller', 'Auto: on where the screen is a touch screen.',
        [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], touchMode, function (m) { setTouchMode(m); }));
      rows.push(choice('Size', 'The on-screen controller\'s size.' + urlNote('touchsize'),
        [[80, '80 %'], [90, '90 %'], [100, '100 %'], [115, '115 %'], [130, '130 %']], function () { return get('touchsize', '100'); },
        function (f) { set('touchsize', Number(f)); applyTouchSize(); relayout(); }));
      rows.push(head('Test'));
      rows.push(action('Controller test', 'Each controller the browser shows: its buttons and sticks as read, and the GameCube pad they make (?padtest=1).',
        function () { if (c) { c.padtest(true); document.body.classList.add('fsm-open'); } }, { dim: !c }));
      return rows;
    }
    if (id === 'remap') {
      rows.push(section('remap:kbA', 'Keyboard (WASD)', 'Player 1\'s keys: WASD to move, J or Left Shift for B (the sword), K or Space for A, L or C for R (lift), and more. H shows them in the game.'));
      rows.push(section('remap:kbB', 'Keyboard (arrow keys)', 'The second keyboard player: the arrows, . , / M ; \' L and Right Shift (or the numpad).'));
      var fams = {};
      (c ? c.list() : []).forEach(function (d) { if (d.kind === 'pad') fams[d.family] = (fams[d.family] || []).concat(d.name); });
      var saved = loadRemap().pads || {};
      for (var f in saved) if (!fams[f]) fams[f] = [];
      var names = Object.keys(fams);
      names.forEach(function (f) {
        rows.push(section('remap:pad:' + f, FAMILY_NAME[f] || f, (fams[f].length ? 'Connected: ' + fams[f].join(', ') + '. ' : '') +
          'Every controller of this kind uses this mapping.'));
      });
      if (!names.length) rows.push(info('Controllers', 'none yet', 'Press a button on a controller to show it here (browsers show a controller only after a press).'));
      return rows;
    }
    if (id.indexOf('remap:') === 0) {
      var rm = loadRemap(), kb = id === 'remap:kbA' || id === 'remap:kbB';
      var set_ = kb ? id.slice(6) : null, fam = kb ? null : id.slice(10);
      var gcs = kb ? ['A', 'B', 'X', 'Y', 'Z', 'L', 'R', 'START', 'SUP', 'SDOWN', 'SLEFT', 'SRIGHT', 'CUP', 'CDOWN', 'CLEFT', 'CRIGHT']
                   : ['A', 'B', 'X', 'Y', 'Z', 'L', 'R', 'START', 'UP', 'DOWN', 'LEFT', 'RIGHT'];
      gcs.forEach(function (g) {
        rows.push({ kind: 'bind', label: GC_LABEL[g], gc: g, set: set_, fam: fam,
          desc: 'Choose, then press the ' + (kb ? 'key' : 'controller button') + ' for the GameCube\'s ' + GC_LABEL[g] + ' (Escape or wait to cancel).',
          value: function () {
            if (capture && capture.gc === g && capture.id === id) return 'press ' + (kb ? 'a key' : 'a button') + '…';
            if (kb) {
              var m = c ? c.keyMap(set_) : {}, keys = [];
              var bit = { A: 0x100, B: 0x200, X: 0x400, Y: 0x800, Z: 0x10, L: 0x40, R: 0x20, START: 0x1000,
                          SUP: 'up', SDOWN: 'down', SLEFT: 'left', SRIGHT: 'right',
                          CUP: 'cup', CDOWN: 'cdown', CLEFT: 'cleft', CRIGHT: 'cright' }[g];
              for (var code in m) if (m[code] === bit) keys.push(keyName(code));
              return keys.join(', ') || '—';
            }
            var pm = ((rm.pads || {})[fam] || {})[g];
            var def = FsaPadsRef() ? FsaPadsRef().defaultMap(po2().face)[g] : [];
            var list = pm === undefined ? def : pm === null ? [] : [].concat(pm);
            return list.map(function (x) { return controlName(fam, x); }).join(', ') || '—';
          } });
      });
      rows.push(confirmAction('Reset to default', 'Every button of this ' + (kb ? 'keyboard set' : 'kind of controller') + ' back to how it was.', function () {
        var m = loadRemap();
        if (kb) delete m[set_]; else if (m.pads) delete m.pads[fam];
        saveRemap(m);
        flash('Back to the default buttons.');
      }, 'Press again: reset these buttons.'));
      return rows;
    }
    if (id === 'display') {
      var vw = window.fsaView;
      if (vw) {
        var g = vw.get();
        rows.push(choice('Aspect ratio', '4:3 is the game as it shipped; wider pictures show more of the world at the sides (menus and movies stay 4:3). Applies when the game runs again.',
          [['4:3', '4:3'], ['16:10', '16:10'], ['16:9', '16:9'], ['21:9', '21:9'], ['fit', 'Fill window']], function () { return vw.get().aspect; },
          function (a) { vw.set({ aspect: a }); }));
        rows.push(choice('Zoom', '1x is the game\'s framing.', [[0.75, '0.75x'], [1, '1x'], [1.25, '1.25x'], [1.5, '1.5x'], [2, '2x']],
          function () { return vw.get().zoom; }, function (z) { vw.set({ zoom: Number(z) }); }));
        rows.push(choice('At the edge of an area', 'Stay inside: the view stops at the area\'s edge. Show beyond: it keeps centred and shows what lies past it.',
          [['fit', 'Stay inside'], ['free', 'Show beyond']], function () { return vw.get().edge; }, function (e) { vw.set({ edge: e }); }));
        void g;
      } else rows.push(info('Picture', 'not available', 'This page has no picture settings (view.js).'));
      rows.push(action('Fullscreen', 'The whole screen for the game (a tap, click or key: browsers do not take it from a controller).',
        function () { var b = $('fullscreen'); if (b) b.click(); }, { value: function () { return document.fullscreenElement ? 'on' : 'off'; } }));
      rows.push(choice('Scaling', 'Smooth: the picture is filtered when it is enlarged. Sharp: whole pixels, crisper on big screens.' + urlNote('scaling'),
        [['smooth', 'Smooth'], ['sharp', 'Sharp']], function () { return get('scaling', 'smooth'); },
        function (v2) { set('scaling', v2); relayout(); }));
      rows.push(choice('Whole-number scaling', 'Size the picture to a whole multiple of its 480 lines (sharper, smaller).' + urlNote('intscale'),
        [[0, 'Off'], [1, 'On']], function () { return get('intscale', '0'); }, function (v2) { set('intscale', Number(v2)); relayout(); }));
      return rows;
    }
    if (id === 'audio') {
      var vols = [];
      for (var i = 0; i <= 100; i += 10) vols.push([i, i + ' %']);
      rows.push(choice('Volume', 'The game\'s whole sound (music and effects come mixed from the game).' + urlNote('volume'),
        vols, function () { return Math.round(Number(get('volume', '100')) / 10) * 10; },
        function (n) { set('volume', Number(n)); applyAudio(); }));
      rows.push(choice('Sound', 'Mute turns the sound off without changing the volume.' + urlNote('mute'),
        [[0, 'On'], [1, 'Muted']], function () { return get('mute', '0'); }, function (m) { set('mute', Number(m)); applyAudio(); }));
      return rows;
    }
    if (id === 'saves') {
      rows.push(head('Disc'));
      rows.push({ kind: 'info', label: 'Disc image', desc: 'Where the game reads your disc from.', value: function () { return discInfo; } });
      rows.push(confirmAction('Forget the disc', 'Delete the disc image kept in this browser; you choose it again next time.', function () {
        if (window.fsaDiscStore) window.fsaDiscStore.forget().then(function () { location.reload(); });
      }, 'Press again: delete the stored disc image (the page restarts).'));
      rows[rows.length - 1].dim = !(window.fsaDiscStore && window.fsaDiscStore.supported);
      rows.push(head('Memory card'));
      var files = rt('fsaSaveFiles') ? Module.fsaSaveFiles() : [];
      if (q.get('nosave') === '1' || q.get('room')) rows.push(info('Saves', 'not kept', 'An online room (or ?nosave=1) starts with an empty card and keeps nothing.'));
      if (!files.length) rows.push(info('Card', running() ? 'empty' : 'not loaded yet', 'The game\'s memory card files, kept in this browser.'));
      files.forEach(function (f) {
        rows.push(info(f.path.replace(/^\/save\//, ''), Math.round(f.size / 1024) + ' KB · ' + new Date(f.mtime).toLocaleString(),
          'A memory card file, kept in this browser (IndexedDB).'));
      });
      rows.push(action('Back up the saves', 'Download every memory card file as one .json file.', function () { exportSaves(); }, { dim: !files.length }));
      rows.push(action('Restore saves from a backup', 'Choose a backup (.json) made here: it replaces the card, and the page restarts.', function () { importSaves(); }));
      return rows;
    }
    if (id === 'access') {
      rows.push(choice('Menu text', 'The size of this menu\'s text.' + urlNote('menutext'),
        [['normal', 'Normal'], ['large', 'Large']], function () { return get('menutext', 'normal'); },
        function (v2) { set('menutext', v2); applyAccess(); }));
      rows.push(choice('Menu contrast', 'Brighter paper and black outlines in this menu.' + urlNote('contrast'),
        [[0, 'Normal'], [1, 'High']], function () { return get('contrast', '0'); }, function (v2) { set('contrast', Number(v2)); applyAccess(); }));
      rows.push(choice('Motion', 'Reduced: the port\'s menu and SETTINGS entry do not move or bounce.' + urlNote('motion'),
        [['full', 'Full'], ['reduced', 'Reduced']], function () { return get('motion', 'full'); }, function (v2) { set('motion', v2); applyAccess(); }));
      rows.push(info('In the game', 'not yet', 'Screen shake and flashes are the game\'s own; they are not changed (docs/SETTINGS.md lists what would be needed).'));
      return rows;
    }
    if (id === 'about') {
      var ver = rt('_fsa_version') ? Module.UTF8ToString(Module._fsa_version()) : 'not loaded yet';
      rows.push(info('Version', ver, 'The port\'s commit, branch and date.'));
      rows.push(info('Browser', (navigator.gpu ? 'WebGPU' : 'no WebGPU') + ' · ' + (typeof WebAssembly.Suspending === 'function' ? 'JSPI' : 'no JSPI'),
        'The port needs WebGPU and JavaScript Promise Integration.'));
      rows.push(action('Licences', 'The port is MIT licensed; the third-party code in it has its own licences.', function () {
        window.open(licenceUrl, '_blank', 'noopener');
      }));
      rows.push(action('Read me', 'The project page: how it works, building it, the documents.', function () {
        window.open('https://github.com/sh1ftmaker/fsaport#readme', '_blank', 'noopener');
      }));
      if ((document.querySelector('meta[name="fsa-hosting"]') || {}).content === 'static') {
        rows.push(action('Level editor', 'Change the levels on your own disc image (opens a new tab).', function () {
          window.open('../editor/', '_blank', 'noopener');
        }));
      }
      rows.push(choice('Log', 'The page\'s log (for reporting a problem).', [[0, 'Hidden'], [1, 'Shown']],
        function () { return document.body.classList.contains('log-open') ? 1 : 0; },
        function () { var b = $('logtoggle'); if (b) b.click(); }));
      return rows;
    }
    return rows;
  }
  var licenceUrl = 'https://github.com/sh1ftmaker/fsaport/blob/main/LICENSE';
  fetch('THIRD_PARTY_LICENSES.txt', { method: 'HEAD' }).then(function (r) { if (r.ok) licenceUrl = 'THIRD_PARTY_LICENSES.txt'; }).catch(function () {});
  var discInfo = '—';
  function refreshDisc() {
    var s = window.fsaDiscStore;
    if (q.get('iso')) { discInfo = 'from the server (' + q.get('iso') + ')'; return; }
    if (!s || !s.supported) { discInfo = running() ? 'chosen for this visit' : 'not chosen'; return; }
    s.info().then(function (i) { discInfo = i ? (i.name || 'disc') + ' · ' + Math.round((i.size || 0) / 1048576) + ' MB, kept in this browser' : (running() ? 'chosen for this visit' : 'not chosen'); })
      .catch(function () {});
  }
  function FsaPadsRef() { return typeof FsaPads !== 'undefined' ? FsaPads : null; }
  function po2() { return coop() ? coop().options() : { face: get('padface', 'label') }; }

  function textRow(label, desc, getv, setv, ph) {
    return { kind: 'text', label: label, desc: desc, value: getv, commit: setv, ph: ph };
  }
  function goRoom(code) {
    var p = new URLSearchParams(location.search);
    p.delete('room'); p.delete('seat'); p.delete('create');
    p.set('room', code);
    if (code === 'new') p.set('seats', get('seats', '2'));
    var relay = get('relay', '');
    if (relay && !p.has('relay')) p.set('relay', relay);
    location.search = p.toString();
  }
  function testRumble() {
    var gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (var i = 0; i < gps.length; i++) {
      var gp = gps[i];
      if (!gp || !gp.vibrationActuator || !gp.vibrationActuator.playEffect) continue;
      gp.vibrationActuator.playEffect('dual-rumble', { startDelay: 0, duration: 350, strongMagnitude: 0.6, weakMagnitude: 0.4 }).catch(function () {});
    }
    flash('Rumble sent to ' + [].filter.call(gps, function (g) { return g; }).length + ' controller(s).');
  }
  function exportSaves() {
    var text = Module.fsaSaveExport();
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = 'fsaport-saves-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    flash('Saved ' + a.download + '.');
  }
  function importSaves() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      f.text().then(function (t) { return Module.fsaSaveImport(t); })
        .then(function (n) { flash('Restored ' + n + ' file(s); restarting…'); setTimeout(function () { location.reload(); }, 900); })
        .catch(function (e) { flash('Not restored: ' + (e.message || e)); });
    };
    inp.click();
  }

  //====================================================================
  // Navigation state and drawing.
  //====================================================================
  var isOpen = false;
  var stack = [];  // [{id, title, sel}]
  var rows = [];
  var capture = null;  // remapping: {id, gc, set, fam, until, held}
  var editing = null;  // a text row being typed in
  function cur() { return stack[stack.length - 1]; }
  function titleOf(id) {
    if (id === 'top') return 'Settings';
    var t = { online: 'Online rooms', remap: 'Remap buttons' }[id];
    if (t) return t;
    if (id.indexOf('remap:pad:') === 0) return FAMILY_NAME[id.slice(10)] || id.slice(10);
    if (id === 'remap:kbA') return 'Keyboard (WASD)';
    if (id === 'remap:kbB') return 'Keyboard (arrows)';
    var s = TOP.filter(function (x) { return x.id === id; })[0];
    return s ? s.label : id;
  }
  function selectable(r) { return r && r.kind !== 'head'; }
  function render() {
    if (!isOpen) return;
    var c = cur();
    rows = rowsFor(c.id);
    if (c.sel >= rows.length) c.sel = rows.length - 1;
    while (c.sel > 0 && !selectable(rows[c.sel])) c.sel--;
    if (!selectable(rows[c.sel])) c.sel = rows.findIndex(selectable);
    titleEl.textContent = titleOf(c.id);
    crumbEl.textContent = stack.length > 1 ? stack.slice(0, -1).map(function (x) { return titleOf(x.id); }).join(' › ') : '';
    menu.querySelector('.back').style.display = stack.length > 1 ? '' : 'none';
    listEl.textContent = '';
    if (net() && stack.length === 1) {
      var b = document.createElement('div');
      b.className = 'banner2';
      b.textContent = 'Online room: the game keeps running while this menu is open; your controller is idle meanwhile.';
      listEl.appendChild(b);
    }
    rows.forEach(function (r, i) {
      var el = document.createElement('div');
      el.className = 'row' + (r.kind === 'head' ? ' head2' : '') + (r.kind === 'info' ? ' info' : '') + (r.kind === 'section' ? ' sec' : '') +
        (i === c.sel ? ' sel' : '') + (r.dim ? ' dim' : '') + (r.armable && armed === r.label ? ' armed' : '');
      el.setAttribute('role', r.kind === 'head' ? 'presentation' : 'option');
      if (i === c.sel) el.setAttribute('aria-selected', 'true');
      var lbl = document.createElement('div');
      lbl.className = 'lbl';
      if (r.color) { var sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = r.color; lbl.appendChild(sw); lbl.appendChild(document.createTextNode(' ')); }
      lbl.appendChild(document.createTextNode(r.label));
      el.appendChild(lbl);
      if (r.kind !== 'head' && r.kind !== 'section' && (r.value || r.kind === 'text')) {
        var val = document.createElement('div');
        val.className = 'val';
        if (r.kind === 'text' && editing === r.label) {
          var inp = document.createElement('input');
          inp.type = 'text'; inp.value = r.value() || ''; inp.placeholder = r.ph || '';
          inp.setAttribute('aria-label', r.label);
          inp.addEventListener('keydown', function (e) {
            e.stopPropagation();
            if (e.key === 'Enter') { var t = inp.value; editing = null; r.commit(t); render(); }
            else if (e.key === 'Escape') { editing = null; render(); }
          });
          val.appendChild(inp);
          setTimeout(function () { inp.focus(); }, 0);
        } else {
          if (r.kind === 'choice') {
            var l = document.createElement('span'); l.className = 'arr'; l.textContent = '◀';
            l.addEventListener('click', function (e) { e.stopPropagation(); c.sel = i; change(-1); });
            val.appendChild(l);
          }
          var t = document.createElement('span'); t.className = 't';
          t.textContent = r.kind === 'text' ? (r.value() || '—') : r.value();
          val.appendChild(t);
          if (r.kind === 'choice') {
            var rr = document.createElement('span'); rr.className = 'arr'; rr.textContent = '▶';
            rr.addEventListener('click', function (e) { e.stopPropagation(); c.sel = i; change(1); });
            val.appendChild(rr);
          }
        }
        el.appendChild(val);
      }
      if (r.kind !== 'head') el.addEventListener('click', function () {
        if (editing && editing === r.label) return;
        if (c.sel !== i) { c.sel = i; armedFor(i); }
        activate();
      });
      listEl.appendChild(el);
    });
    var sel = listEl.querySelector('.row.sel');
    if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
    var r0 = rows[c.sel];
    descEl.textContent = flashText || (r0 ? r0.desc || '' : '');
  }
  function armedFor(i) { if (rows[i] && armed !== rows[i].label) armed = null; }
  function move(dir) {
    var c = cur(), n = rows.length, i = c.sel;
    for (var k = 0; k < n; k++) {
      i = (i + dir + n) % n;
      if (selectable(rows[i])) break;
    }
    c.sel = i;
    armed = null; flashText = ''; editing = null;
    render();
  }
  function change(dir) {
    var r = rows[cur().sel];
    flashText = '';
    if (!r) return;
    if (r.kind === 'choice' && !r.dimLock) { r.step(dir); render(); }
  }
  function activate() {
    var c = cur(), r = rows[c.sel];
    if (!r) return;
    var keepFlash = false;
    if (r.kind === 'section') { stack.push({ id: r.id, sel: 0 }); armed = null; }
    else if (r.kind === 'choice') r.step(1);
    else if (r.kind === 'action') { r.act(r); keepFlash = r.armable && armed; }
    else if (r.kind === 'text') { editing = r.label; }
    else if (r.kind === 'bind') {
      capture = { id: c.id, gc: r.gc, set: r.set, fam: r.fam, until: performance.now() + 6000, held: padSnapshot(r.fam) };
    }
    if (!keepFlash && !(r.kind === 'action' && flashText)) flashText = '';
    render();
  }
  function back() {
    var pt = coop() && coop().padtest && coop().padtest();
    if (pt) { coop().padtest(false); document.body.classList.remove('fsm-open'); return; }
    if (capture) { capture = null; render(); return; }
    if (editing) { editing = null; render(); return; }
    if (stack.length > 1) { stack.pop(); armed = null; flashText = ''; render(); return; }
    close('back');
  }

  //====================================================================
  // Opening and closing: the pause.
  //====================================================================
  var openedBy = '';
  function open(how, where) {
    if (isOpen) return;
    isOpen = true;
    openedBy = how || 'api';
    stack = [{ id: 'top', sel: 0 }];
    armed = null; flashText = ''; capture = null; editing = null;
    refreshDisc();
    // The game stops between two frames (not in an online room: it cannot
    // wait for one player there).
    if (!net()) {
      var clk = rt('fsaClock');
      if (clk && clk.pause) clk.pause(true);
      var au = rt('fsaAudio');
      if (au && au.hold) au.hold(true);
    }
    nav.ignore = true;  // what opened it is still held
    menu.classList.add('open');
    document.body.classList.add('fsm-open');
    entry.classList.remove('show');
    render();
    log('open (' + openedBy + (where ? ', ' + ['', 'main menu', 'pause menu'][where] : '') + ')' + (net() ? ', online: the game keeps running' : ', game paused'));
  }
  function close(how) {
    if (!isOpen) return;
    var c = coop();
    if (c && c.padtest && c.padtest()) c.padtest(false);
    isOpen = false;
    capture = null; editing = null;
    menu.classList.remove('open');
    document.body.classList.remove('fsm-open');
    // Neutral pads until every button is let go, then the game runs on.
    var mute = rt('_fsa_settings_mute');
    if (mute && running()) mute();
    var clk = rt('fsaClock');
    if (clk && clk.pause) clk.pause(false);
    var au = rt('fsaAudio');
    if (au && au.hold) au.hold(false);
    var cv = $('canvas');
    if (cv) try { cv.focus({ preventScroll: true }); } catch (e) { /* old browser */ }
    log('closed (' + (how || 'api') + ')');
  }
  // From the game's side (platform/settings.cpp): the pad chose the entry.
  var oldOpen = null;
  function hookModule() {
    if (typeof Module === 'undefined') { setTimeout(hookModule, 50); return; }
    oldOpen = Module.fsaSettingsOpen;
    Module.fsaSettingsOpen = function (how, where) { setTimeout(function () { open(how, where); }, 0); };
  }
  hookModule();

  //====================================================================
  // Input while open: keyboard, every gamepad (positional), touch (rows).
  //====================================================================
  var nav = { ignore: false, held: {}, next: {} };
  var REPEAT_DELAY = 380, REPEAT_RATE = 110;
  function typing(e) { var t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); }
  window.addEventListener('keydown', function (e) {
    if (!isOpen) {
      if ((e.code === 'Escape' || e.code === 'F1') && !typing(e) && !e.repeat) {
        e.preventDefault(); e.stopImmediatePropagation();
        open('key');
      }
      return;
    }
    if (typing(e)) return;
    // The browser's own shortcuts (reload, devtools, zoom) stay the browser's.
    if ((e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.code)) && e.code !== 'F1' && !capture) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (capture) {
      if (e.code === 'Escape') { capture = null; render(); return; }
      if (capture.set) { bindKey(capture.set, capture.gc, e.code); capture = null; render(); }
      return;
    }
    var k = e.code;
    if (k === 'ArrowUp' || k === 'KeyW' || k === 'Numpad8') move(-1);
    else if (k === 'ArrowDown' || k === 'KeyS' || k === 'Numpad5' || k === 'Numpad2') move(1);
    else if (k === 'ArrowLeft' || k === 'KeyA' || k === 'Numpad4') change(-1);
    else if (k === 'ArrowRight' || k === 'KeyD' || k === 'Numpad6') change(1);
    else if (!e.repeat && (k === 'Enter' || k === 'Space' || k === 'NumpadEnter' || k === 'KeyK' || k === 'Period' || k === 'Numpad0')) activate();
    else if (!e.repeat && (k === 'Escape' || k === 'Backspace' || k === 'ShiftLeft' || k === 'KeyJ' || k === 'Comma' || k === 'NumpadDecimal')) back();
    else if (!e.repeat && (k === 'F1' || k === 'Semicolon')) close('key');
  }, true);

  function bindKey(setName, gc, code) {
    var m = loadRemap();
    m[setName] = m[setName] || {};
    // The key leaves whatever it did in this set.
    for (var g in m[setName]) if (m[setName][g] === code) delete m[setName][g];
    m[setName][gc] = code;
    saveRemap(m);
    flash(GC_LABEL[gc] + ' is now ' + keyName(code) + '.');
  }
  function bindPad(fam, gc, control) {
    var m = loadRemap();
    m.pads = m.pads || {};
    m.pads[fam] = m.pads[fam] || {};
    m.pads[fam][gc] = control;
    saveRemap(m);
    flash(GC_LABEL[gc] + ' is now ' + controlName(fam, control) + ' on ' + (FAMILY_NAME[fam] || fam) + '.');
  }

  // Gamepads, read positionally with fsa_pads.js (so a remapping can never
  // lock anyone out of this menu): bottom chooses, right goes back (left with
  // GameCube face positions), Start closes; d-pad or left stick move.
  var padLay = {};
  function readPad(gp) {
    var P = FsaPadsRef();
    if (!P) return null;
    var key = gp.index + '|' + gp.id + '|' + gp.mapping;
    if (!padLay[key]) padLay[key] = { lay: P.layoutFor(gp), mem: {} };
    var o = P.read(gp, padLay[key].lay, padLay[key].mem);
    o.family = padLay[key].lay.info.family;
    return o;
  }
  function pads() {
    var out = [], gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (var i = 0; i < gps.length; i++) if (gps[i] && gps[i].connected) { var o = readPad(gps[i]); if (o) out.push(o); }
    return out;
  }
  var CAPTURE_CONTROLS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right'];
  function padSnapshot(fam) {
    var held = {};
    pads().forEach(function (o) { if (!fam || o.family === fam) CAPTURE_CONTROLS.forEach(function (c) { if (on(o, c)) held[c] = 1; }); });
    return held;
  }
  function on(o, c) { return c === 'lt' ? o.lt >= 0.5 : c === 'rt' ? o.rt >= 0.5 : !!o[c]; }

  function poll() {
    var t = performance.now();
    var ps = isOpen ? pads() : [];
    if (isOpen) {
      if (capture && t > capture.until) { capture = null; flash('Nothing pressed: unchanged.'); }
      if (capture && capture.fam) {
        var still = {};
        ps.forEach(function (o) {
          if (o.family !== capture.fam || !capture) return;
          CAPTURE_CONTROLS.forEach(function (c) {
            if (!capture) return;
            if (on(o, c)) { still[c] = 1; if (!capture.held[c]) { var cap = capture; capture = null; bindPad(cap.fam, cap.gc, c); } }
          });
        });
        if (capture) capture.held = still;  // released controls can be bound once pressed again
        nav.ignore = true;
      } else if (!capture) {
        var face = (coop() ? coop().options().face : get('padface', 'label'));
        var st = { up: false, down: false, left: false, right: false, a: false, b: false, start: false };
        ps.forEach(function (o) {
          st.up = st.up || o.up || o.ly < -0.5;
          st.down = st.down || o.down || o.ly > 0.5;
          st.left = st.left || o.left || o.lx < -0.5;
          st.right = st.right || o.right || o.lx > 0.5;
          st.a = st.a || o.a;
          st.b = st.b || (face === 'gc' ? o.x : o.b);
          st.start = st.start || o.start;
        });
        var any = st.up || st.down || st.left || st.right || st.a || st.b || st.start;
        if (nav.ignore) { if (!any) nav.ignore = false; }
        else {
          edge('up', st.up, t, function () { move(-1); }, true);
          edge('down', st.down, t, function () { move(1); }, true);
          edge('left', st.left, t, function () { change(-1); }, true);
          edge('right', st.right, t, function () { change(1); }, true);
          edge('a', st.a, t, function () { activate(); });
          edge('b', st.b, t, function () { back(); });
          edge('start', st.start, t, function () { close('start'); });
        }
      } else nav.ignore = true;
    }
    drawEntry();
    requestAnimationFrame(poll);
  }
  function edge(k, down, t, fn, rep) {
    var was = nav.held[k];
    nav.held[k] = down;
    if (!down) return;
    if (!was) { nav.next[k] = t + REPEAT_DELAY; fn(); return; }
    if (rep && t >= nav.next[k]) { nav.next[k] = t + REPEAT_RATE; fn(); }
  }
  // A hidden tab gets no animation frames; nothing to do there.
  requestAnimationFrame(poll);

  //====================================================================
  // The SETTINGS entry beside the game's menus: where the game is (from
  // platform/settings.cpp), placed in the 4:3 picture (menus stay 4:3 in a
  // wider picture), lit while the pad has it selected.
  //====================================================================
  // Boxes in the 4:3 frame (fractions), measured on the game's screens.
  // veil: the game's own row the cursor is on, shaded while the port's entry
  // has the focus instead (the game still draws it lit; nothing in the game is
  // changed).
  var PLACE = {
    1: { x: 0.215, y: 0.738, w: 0.215, h: 0.092, cls: '', veil: [0.451, 0.733, 0.282, 0.115] },        // main menu: left of Options
    2: { x: 0.345, y: 0.795, w: 0.19, h: 0.083, cls: 'pause', veil: [0.561, 0.787, 0.328, 0.095] },    // pause (Status): left of its last row
  };
  var lastWhere = -1;
  function drawEntry() {
    var f = rt('_fsa_settings_state');
    var stv = 0;
    if (f && running() && !isOpen) { try { stv = f(); } catch (e) { stv = 0; } }
    var where = stv & 15, lit = !!(stv & (1 << 12));
    var p = PLACE[where];
    if (!p) { if (lastWhere) { entry.classList.remove('show', 'lit'); veil.style.display = 'none'; lastWhere = 0; } return; }
    var cv = $('canvas');
    if (!cv) return;
    var r = cv.getBoundingClientRect();
    var w43 = Math.min(r.width, r.height * 4 / 3), h43 = w43 * 3 / 4;
    var x0 = r.left + (r.width - w43) / 2, y0 = r.top + (r.height - h43) / 2;
    var h = p.h * h43;
    entry.style.left = (x0 + p.x * w43) + 'px';
    entry.style.top = (y0 + p.y * h43) + 'px';
    entry.style.width = (p.w * w43) + 'px';
    entry.style.height = h + 'px';
    entry.style.setProperty('--h', h + 'px');
    entry.className = 'show' + (p.cls ? ' ' + p.cls : '') + (lit ? ' lit' : '');
    if (lit) {
      Object.assign(veil.style, { display: 'block', left: (x0 + p.veil[0] * w43) + 'px', top: (y0 + p.veil[1] * h43) + 'px',
                                  width: (p.veil[2] * w43) + 'px', height: (p.veil[3] * h43) + 'px' });
    } else veil.style.display = 'none';
    lastWhere = where;
  }

  window.fsaSettings = {
    get: get, set: set, params: params, fromUrl: fromUrl,
    isOpen: function () { return isOpen; },
    open: function (how) { open(how || 'api'); },
    close: function (how) { close(how || 'api'); },
    // Tests: the current screen's rows as text, and moves.
    rows: function () { return rows.map(function (r) { return { label: r.label, kind: r.kind, value: r.value ? String(r.value()) : undefined }; }); },
    path: function () { return stack.map(function (s) { return s.id; }); },
    selected: function () { return isOpen ? cur().sel : -1; },
    go: function (id) { if (!isOpen) open('api'); stack.push({ id: id, sel: 0 }); render(); },
    move: move, change: change, activate: activate, back: back,
    select: function (label) { var i = rows.findIndex(function (r) { return r.label === label && selectable(r); }); if (i >= 0) { cur().sel = i; render(); } return i; },
  };
})();
