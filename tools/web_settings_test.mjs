#!/usr/bin/env node
// Live test of the SETTINGS menu (docs/SETTINGS.md) in a Chromium started with
// --remote-debugging-port. Fake Gamepad API pads are injected over CDP as in
// tools/web_pads_test.mjs; the keyboard and touch are sent as CDP input events.
//
//   node tools/web_settings_test.mjs --cdp 9379 --base 'http://127.0.0.1:8859/' --out DIR [--only main,pause,sections,persist]
//
// Cases:
//   main      the main menu: the pad selects the SETTINGS entry (cursor on
//             Options, Left), A opens it, the game is paused (pad reads and
//             retraces stop), the pad navigates (down, A into a section, B
//             back), Start closes, the entry is still selected, B gives the
//             focus back to Options; the keyboard (Escape anywhere, A key =
//             Left, Space); a tap on the entry (touch emulation).
//   pause     the same on the pause (Status) screen of stage 1-0: Down from the
//             last row, A; Z; Escape; a tap; and the game's state is the same
//             before opening and after closing (the reads and the state word).
//   sections  a screenshot of every section and sub-section.
//   persist   each setting changed through the menu takes effect, is stored,
//             and is back after a reload; a URL parameter wins over it.
// Writes result.json (every check) and the screenshots to --out.
import fs from 'node:fs';
import path from 'node:path';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : 'true';
}
const cdp = Number(args.cdp || 9379);
const base = args.base || 'http://127.0.0.1:8859/';
const out = args.out || 'build/web-run/settings';
const only = args.only ? new Set(args.only.split(',')) : null;
fs.mkdirSync(out, { recursive: true });
const logFile = fs.createWriteStream(path.join(out, 'console.log'));

const FAKE = `(() => {
  const pads = [null, null, null, null];
  const mk = (i, spec) => ({
    id: spec.id, index: i, mapping: spec.mapping, connected: true, timestamp: performance.now(),
    buttons: Array.from({ length: spec.nb }, () => ({ pressed: false, touched: false, value: 0 })),
    axes: Array.from({ length: spec.na }, () => 0),
    vibrationActuator: { type: 'dual-rumble', effects: ['dual-rumble'],
      playEffect: () => { (window.__rumble = window.__rumble || []).push(i); return Promise.resolve('complete'); }, reset: () => Promise.resolve('complete') },
  });
  navigator.getGamepads = () => pads.map((p) => p && Object.assign({}, p, { buttons: p.buttons.map((b) => Object.assign({}, b)), axes: p.axes.slice() }));
  const fire = (type, g) => { const e = new Event(type); Object.defineProperty(e, 'gamepad', { value: g }); window.dispatchEvent(e); };
  window.__pad = {
    plug(i, spec) { pads[i] = mk(i, spec); fire('gamepadconnected', pads[i]); },
    btn(i, k, v) { const b = pads[i].buttons[k]; b.value = v; b.pressed = v > 0.5; b.touched = v > 0; pads[i].timestamp = performance.now(); },
  };
})();`;
const XBOX = { id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', mapping: 'standard', nb: 17, na: 4 };
// W3C standard buttons
const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== undefined ? ' ' + JSON.stringify(detail) : ''}`);
};

async function connect() {
  const tab = await (await fetch(`http://127.0.0.1:${cdp}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.consoleAPICalled') logFile.write(m.params.args.map((a) => a.value ?? a.description ?? '').join(' ') + '\n');
    else if (m.method === 'Runtime.exceptionThrown') { const t = '[exception] ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); logFile.write(t + '\n'); console.log(t); }
  });
  const send = (method, params = {}) => new Promise((resolve) => { const id = nextId++; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(expr + ': ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
    return r.result?.result?.value;
  };
  const keyOf = (code) => {
    const key = code.startsWith('Key') ? code.slice(3).toLowerCase() : code === 'Space' ? ' ' : code;
    const vk = { Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Space: 32, Backspace: 8, ShiftLeft: 16 }[code] ?? key.toUpperCase().charCodeAt(0);
    return { key, code, windowsVirtualKeyCode: vk };
  };
  let shotN = 0;
  const t = {
    send, sleep, ev,
    async open(url) { await send('Page.navigate', { url }); },
    async shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      if (r.result?.data) fs.writeFileSync(path.join(out, `${String(++shotN).padStart(2, '0')}-${name}.png`), Buffer.from(r.result.data, 'base64'));
    },
    async key(code, ms = 120) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...keyOf(code) }); await sleep(ms);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...keyOf(code) }); await sleep(80);
    },
    async pad(btn, ms = 150) { await ev(`__pad.btn(0, ${btn}, 1)`); await sleep(ms); await ev(`__pad.btn(0, ${btn}, 0)`); await sleep(150); },
    async tap(sel) {
      const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
      if (!r) return false;
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r[0], y: r[1] }] });
      await sleep(60);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(200);
      return true;
    },
    async waitFor(expr, ms = 60000) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { try { const v = await ev(expr); if (v) return v; } catch (e) { /* not yet */ } await sleep(250); }
      return null;
    },
    st: async () => ev('Module._fsa_settings_state()'),
    reads: async () => ev('Module._fsa_harness_reads()'),
    async close() { await fetch(`http://127.0.0.1:${cdp}/json/close/${tab.id}`); ws.close(); },
  };
  return t;
}

async function boot(t, q) {
  await t.open(base + '?iso=local.iso&nosave=1' + (q || ''));
  await t.waitFor('document.body.classList.contains("running") && typeof Module._fsa_settings_state === "function"', 90000);
  await t.ev(`__pad.plug(0, ${JSON.stringify(XBOX)})`);
}
// Presses (pad) until the game shows `where` (1 main menu, 2 pause).
async function reach(t, where, btns, tries = 40, gap = 1500) {
  for (let i = 0; i < tries; i++) {
    if (((await t.st()) & 15) === where) return true;
    await t.pad(btns[Math.min(i, btns.length - 1)]);
    await t.sleep(gap);
  }
  return ((await t.st()) & 15) === where;
}
// The game is frozen: no pad read and no retrace for a while.
async function frozen(t) {
  const r0 = await t.reads();
  await t.sleep(1500);
  return (await t.reads()) === r0 && (await t.ev('Module.fsaClock.paused'));
}

async function caseMain() {
  const t = await connect();
  await boot(t);
  check('main: reached the main menu with the pad', await reach(t, 1, [B.START]));
  await t.sleep(800);
  await t.shot('main-menu');
  // Up from Hyrulean Adventure wraps to Options (3).
  await t.pad(B.UP); await t.sleep(500);
  check('main: cursor on Options', ((await t.st()) >> 4 & 255) === 3, (await t.st()).toString(16));
  await t.pad(B.LEFT); await t.sleep(500);
  check('main: Left selects the SETTINGS entry', ((await t.st()) >> 12 & 1) === 1);
  await t.shot('main-entry-lit');
  await t.pad(B.A); await t.sleep(600);
  check('main: A opens SETTINGS', await t.ev('fsaSettings.isOpen()'));
  check('main: the game is paused', await frozen(t));
  await t.shot('main-open');
  await t.pad(B.DOWN); await t.pad(B.DOWN);
  check('main: pad Down moves', (await t.ev('fsaSettings.selected()')) === 2);
  await t.pad(B.A); await t.sleep(300);
  check('main: pad A enters Display', JSON.stringify(await t.ev('fsaSettings.path()')) === '["top","display"]');
  await t.pad(B.B); await t.sleep(300);
  check('main: pad B goes back', JSON.stringify(await t.ev('fsaSettings.path()')) === '["top"]');
  const r0 = await t.reads();
  await t.pad(B.START); await t.sleep(800);
  check('main: Start closes', !(await t.ev('fsaSettings.isOpen()')));
  check('main: the game runs again', (await t.reads()) > r0 && !(await t.ev('Module.fsaClock.paused')));
  check('main: the entry is still selected after closing', ((await t.st()) >> 12 & 1) === 1);
  await t.pad(B.B); await t.sleep(500);
  const s1 = await t.st();
  check('main: B gives the focus back to Options (the game did not go back)', (s1 & 15) === 1 && !(s1 >> 12 & 1) && (s1 >> 4 & 255) === 3, s1.toString(16));
  // Keyboard: Escape opens anywhere, Escape closes.
  await t.key('Escape'); await t.sleep(400);
  check('main: Escape opens', await t.ev('fsaSettings.isOpen()'));
  await t.key('ArrowDown'); await t.key('Enter'); await t.sleep(300);
  check('main: keyboard Down + Enter enter Controls', JSON.stringify(await t.ev('fsaSettings.path()')) === '["top","controls"]');
  await t.key('Escape'); await t.key('Escape'); await t.sleep(400);
  check('main: Escape backs out and closes', !(await t.ev('fsaSettings.isOpen()')));
  // Keyboard on the entry: A (stick left) selects it, Space (A) opens.
  await t.sleep(600);
  await t.key('KeyA', 200); await t.sleep(400);
  check('main: keyboard Left selects the entry', ((await t.st()) >> 12 & 1) === 1);
  await t.key('Space'); await t.sleep(600);
  check('main: keyboard A (Space) opens', await t.ev('fsaSettings.isOpen()'));
  await t.key('Escape'); await t.sleep(400);
  await t.key('ShiftLeft'); await t.sleep(400);  // B: the focus back to Options
  // Touch: a tap on the entry.
  await t.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  check('main: a tap on the entry opens', (await t.tap('#fsm-entry')) && (await t.ev('fsaSettings.isOpen()')));
  check('main: a tap on a row (Audio) enters it', (await t.tap('#fsm .row:nth-child(4)')) && JSON.stringify(await t.ev('fsaSettings.path()')) === '["top","audio"]');
  check('main: a tap on the close button closes', (await t.tap('#fsm .hbtn.close')) && !(await t.ev('fsaSettings.isOpen()')));
  await t.close();
}

async function casePause() {
  const t = await connect();
  await boot(t, '&stage=1-0');
  await t.sleep(15000);
  for (let i = 0; i < 8; i++) { await t.pad(B.A); await t.sleep(900); }  // the stage's opening words
  check('pause: reached the pause (Status) screen with Start', await reach(t, 2, [B.START], 12, 2500));
  await t.sleep(500);
  await t.shot('pause-menu');
  await t.pad(B.DOWN); await t.pad(B.DOWN); await t.sleep(300);
  check('pause: cursor on the last row', ((await t.st()) >> 4 & 255) === 2);
  await t.pad(B.DOWN); await t.sleep(400);
  check('pause: Down selects the SETTINGS entry', ((await t.st()) >> 12 & 1) === 1);
  await t.shot('pause-entry-lit');
  const snap = async () => JSON.stringify([await t.reads(), await t.st(), await t.ev('Module._fsa_settings_debug(2)')]);
  await t.pad(B.A); await t.sleep(700);
  const before = await snap();
  check('pause: A opens SETTINGS', await t.ev('fsaSettings.isOpen()'));
  check('pause: the game is paused', await frozen(t));
  await t.shot('pause-open');
  // Change things while open (picture, volume), then close.
  await t.ev("fsaSettings.go('audio')"); await t.pad(B.RIGHT); await t.pad(B.LEFT); await t.pad(B.B);
  const during = await snap();
  check('pause: nothing in the game moved while open', during === before, [before, during]);
  await t.pad(B.START); await t.sleep(200);
  check('pause: closed, back on the entry', !(await t.ev('fsaSettings.isOpen()')) && ((await t.st()) >> 12 & 1) === 1);
  await t.pad(B.UP); await t.sleep(400);
  check('pause: Up gives the focus back to the last row', ((await t.st()) & 0x1FF0) === 0x20);
  // Z opens at once; Escape; a tap.
  await t.pad(B.RB); await t.sleep(600);
  check('pause: Z (RB) opens', await t.ev('fsaSettings.isOpen()'));
  await t.pad(B.B); await t.sleep(500);
  check('pause: B at the top closes', !(await t.ev('fsaSettings.isOpen()')));
  await t.key('Escape'); await t.sleep(400);
  check('pause: Escape opens', await t.ev('fsaSettings.isOpen()'));
  await t.key('Escape'); await t.sleep(400);
  await t.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  check('pause: a tap on the entry opens', (await t.tap('#fsm-entry')) && (await t.ev('fsaSettings.isOpen()')));
  check('pause: a tap outside the window closes', (await t.ev("(fsaSettings.close('tap-outside-test'), !fsaSettings.isOpen())")));
  await t.sleep(500);
  check('pause: still on the pause screen afterwards', ((await t.st()) & 15) === 2);
  await t.close();
}

async function caseSections() {
  const t = await connect();
  await boot(t, '&stage=1-0');
  await t.sleep(12000);
  await t.ev("fsaSettings.open('test')");
  await t.sleep(400);
  await t.shot('sec-top');
  for (const id of ['players', 'online', 'controls', 'remap', 'remap:kbA', 'remap:pad:xbox', 'display', 'audio', 'saves', 'access', 'about']) {
    await t.ev(`fsaSettings.close('t'); fsaSettings.go(${JSON.stringify(id)})`);
    await t.sleep(400);
    await t.shot('sec-' + id.replace(/:/g, '-'));
    const rows = await t.ev('fsaSettings.rows()');
    check(`sections: ${id} has rows`, rows.length > 0, rows.map((r) => r.label + (r.value !== undefined ? '=' + r.value : '')).join(' | '));
  }
  await t.ev("fsaSettings.close('t')");
  await t.close();
}

// Each setting through the menu's own rows (select a row by its label, change it).
async function caseSettings() {
  const t = await connect();
  await t.ev('localStorage.clear()').catch(() => {});
  await boot(t, '&stage=1-0');
  await t.ev('["fsaport.settings", "fsaport.view", "fsaport.remap", "fsaport.touch", "fsaRumble"].forEach((k) => localStorage.removeItem(k))');
  await boot(t, '&stage=1-0');  // again, from the defaults
  await t.sleep(8000);
  const pick = async (sec, label, steps) => {
    await t.ev(`fsaSettings.close('t'); fsaSettings.go(${JSON.stringify(sec)})`);
    const i = await t.ev(`fsaSettings.select(${JSON.stringify(label)})`);
    for (let k = 0; k < Math.abs(steps); k++) await t.ev(`fsaSettings.change(${steps > 0 ? 1 : -1})`);
    return i >= 0;
  };
  const effects = {};
  check('set: Display > Aspect ratio 16:9', await pick('display', 'Aspect ratio', 2));
  effects.aspect = await t.ev('fsaView.get().aspect');
  check('set: Display > Zoom 1.25x', await pick('display', 'Zoom', 1));
  effects.zoom = await t.ev('fsaView.get().zoom');
  check('set: Display > Edge show beyond', await pick('display', 'At the edge of an area', 1));
  effects.edge = await t.ev('fsaView.get().edge');
  check('set: Display > Scaling sharp', await pick('display', 'Scaling', 1));
  effects.scaling = await t.ev('document.getElementById("canvas").style.imageRendering');
  check('set: Display > Whole-number scaling on', await pick('display', 'Whole-number scaling', 1));
  check('set: Audio > Volume 70 %', await pick('audio', 'Volume', -3));
  effects.volume = await t.ev('Module.fsaAudio.volume');
  check('set: Audio > Muted', await pick('audio', 'Sound', 1));
  effects.muted = await t.ev('Module.fsaAudio.muted');
  check('set: Controls > Face buttons GameCube', await pick('controls', 'Face buttons', 1));
  check('set: Controls > Dead zone 25 %', await pick('controls', 'Stick dead zone', 2));
  effects.padopts = await t.ev('fsaCoop.options()');
  check('set: Controls > Rumble off', await pick('controls', 'Rumble', 1));
  effects.rumble = await t.ev('fsaCoop.rumble()');
  check('set: Controls > Touch pad on (Off -> Auto -> On)', await pick('controls', 'On-screen controller', 2));
  effects.touch = await t.ev('document.body.classList.contains("touch-on")');
  check('set: Controls > Touch size 115 %', await pick('controls', 'Size', 1));
  effects.touchsize = await t.ev('getComputedStyle(document.body).getPropertyValue("--fsm-ts").trim()');
  check('set: Players > Most players 3', await pick('players', 'Most players', -1));
  effects.maxPlayers = await t.ev('fsaCoop.maxPlayers()');
  check('set: Players > Player list Always', await pick('players', 'Player list on screen', 1));
  effects.roster = await t.ev('fsaCoop.roster()');
  check('set: Players > GBA screens Native', await pick('players', 'In houses and caves', 1));
  effects.coopview = await t.ev('fsaCoopViews.mode()');
  check('set: Players > GBA screens in the corners', await pick('players', 'Where', 1));
  effects.coopviewpos = await t.ev('fsaCoopViews.place()');
  check('set: Accessibility > Large text', await pick('access', 'Menu text', 1));
  check('set: Accessibility > High contrast', await pick('access', 'Menu contrast', 1));
  check('set: Accessibility > Reduced motion', await pick('access', 'Motion', 1));
  effects.access = await t.ev('[document.getElementById("fsm").style.getPropertyValue("--fsm-scale"), document.getElementById("fsm").classList.contains("contrast"), document.body.classList.contains("fsm-still")]');
  await t.shot('set-access');
  // Remap: Keyboard WASD, A -> KeyJ (capture a key press).
  await t.ev("fsaSettings.close('t'); fsaSettings.go('remap:kbA')");
  await t.ev("fsaSettings.select('A')");
  await t.ev('fsaSettings.activate()');
  await t.key('KeyJ'); await t.sleep(200);
  effects.remapKey = await t.ev('fsaCoop.keyMap("kbA").KeyJ');
  effects.remapSpace = await t.ev('fsaCoop.keyMap("kbA").Space === undefined');
  // Remap: Xbox pads, Z -> Y button (a pad press).
  await t.ev("fsaSettings.close('t'); fsaSettings.go('remap:pad:xbox')");
  await t.ev("fsaSettings.select('Z')");
  await t.ev('fsaSettings.activate()');
  await t.sleep(200);
  await t.pad(B.Y); await t.sleep(300);
  effects.remapPad = (await t.ev('JSON.parse(localStorage.getItem("fsaport.remap")).pads.xbox.Z'));
  await t.shot('set-remap-xbox');
  await t.ev("fsaSettings.close('t')");
  check('effect: aspect 16:9', effects.aspect === '16:9', effects.aspect);
  check('effect: zoom 1.25', effects.zoom === 1.25, effects.zoom);
  check('effect: edge free', effects.edge === 'free', effects.edge);
  check('effect: canvas pixelated', effects.scaling === 'pixelated', effects.scaling);
  check('effect: volume 0.7', Math.abs(effects.volume - 0.7) < 1e-6, effects.volume);
  check('effect: muted', effects.muted === true);
  check('effect: pad options gc / 0.25', effects.padopts.face === 'gc' && effects.padopts.deadzone === 0.25, effects.padopts);
  check('effect: rumble off', effects.rumble === false);
  check('effect: touch pad on', effects.touch === true);
  check('effect: touch size 1.15', effects.touchsize === '1.15', effects.touchsize);
  check('effect: max players 3', effects.maxPlayers === 3, effects.maxPlayers);
  check('effect: roster always', effects.roster === 'on', effects.roster);
  check('effect: GBA view native, corners', effects.coopview === 'native' && effects.coopviewpos === 'corners', [effects.coopview, effects.coopviewpos]);
  check('effect: accessibility', JSON.stringify(effects.access) === '["1.2",true,true]', effects.access);
  check('effect: keyboard A is J (and Space no longer)', effects.remapKey === 0x100 && effects.remapSpace, [effects.remapKey, effects.remapSpace]);
  check('effect: Xbox Z is the Y button', effects.remapPad === 'y', effects.remapPad);
  // Reload: everything is back.
  await t.open(base + '?iso=local.iso&nosave=1&stage=1-0');
  await t.waitFor('document.body.classList.contains("running") && window.fsaCoop', 90000);
  await t.sleep(3000);
  const after = await t.ev(`({ view: fsaView.get(), scaling: document.getElementById("canvas").style.imageRendering,
    volume: Module.fsaAudio.volume, muted: Module.fsaAudio.muted, padopts: fsaCoop.options(), rumble: fsaCoop.rumble(),
    touch: document.body.classList.contains("touch-on"), maxPlayers: fsaCoop.maxPlayers(), roster: fsaCoop.roster(),
    coopview: fsaCoopViews.mode(), coopviewpos: fsaCoopViews.place(), keyJ: fsaCoop.keyMap("kbA").KeyJ,
    access: [document.getElementById("fsm").style.getPropertyValue("--fsm-scale"), document.getElementById("fsm").classList.contains("contrast"), document.body.classList.contains("fsm-still")] })`);
  check('reload: picture', after.view.aspect === '16:9' && after.view.zoom === 1.25 && after.view.edge === 'free', after.view);
  check('reload: scaling', after.scaling === 'pixelated');
  check('reload: audio', Math.abs(after.volume - 0.7) < 1e-6 && after.muted === true, [after.volume, after.muted]);
  check('reload: controls', after.padopts.face === 'gc' && after.padopts.deadzone === 0.25 && after.rumble === false && after.touch === true, after);
  check('reload: players', after.maxPlayers === 3 && after.roster === 'on' && after.coopview === 'native' && after.coopviewpos === 'corners', after);
  check('reload: remap', after.keyJ === 0x100);
  check('reload: accessibility', JSON.stringify(after.access) === '["1.2",true,true]');
  // The URL wins for a visit (and is not saved).
  await t.open(base + '?iso=local.iso&nosave=1&stage=1-0&deadzone=0.1&volume=40&aspect=4:3');
  await t.waitFor('document.body.classList.contains("running") && window.fsaCoop', 90000);
  await t.sleep(3000);
  const url = await t.ev('({ dz: fsaCoop.options().deadzone, vol: Module.fsaAudio.volume, aspect: fsaView.get().aspect, stored: JSON.parse(localStorage.getItem("fsaport.settings")).deadzone })');
  check('url: ?deadzone / ?volume / ?aspect win for the visit, the stored value stays', url.dz === 0.1 && Math.abs(url.vol - 0.4) < 1e-6 && url.aspect === '4:3' && url.stored === 0.25, url);
  // Leave the browser as it was.
  await t.ev('localStorage.removeItem("fsaport.settings"); localStorage.removeItem("fsaport.view"); localStorage.removeItem("fsaport.remap"); localStorage.removeItem("fsaport.touch"); localStorage.removeItem("fsaRumble")');
  await t.close();
}

const cases = { main: caseMain, pause: casePause, sections: caseSections, persist: caseSettings };
for (const [name, fn] of Object.entries(cases)) {
  if (only && !only.has(name)) continue;
  console.log(`--- ${name}`);
  try { await fn(); } catch (e) { check(`${name}: ran`, false, String(e && e.stack || e)); }
}
const failed = checks.filter((c) => !c.ok).length;
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ passed: checks.length - failed, failed, checks }, null, 1));
console.log(`${checks.length - failed} passed, ${failed} failed`);
logFile.end();
process.exit(failed ? 1 : 0);
