#!/usr/bin/env node
// Live test of the keyboard (docs/MULTIPLAYER.md "The keyboard") with real key
// events sent over CDP: every key of player 1's set reaches the GameCube
// control it stands for, the arrow player joins on a held ; only, the two
// players then keep to their halves, and in the opening (?stage=8-3) Tab runs
// the game fast and a held Enter ends it.
//
//   node tools/web_keys_test.mjs --cdp 9377 --base 'http://127.0.0.1:8857/?iso=local.iso&nosave=1' [--only keys,opening]
//
// The browser needs --remote-debugging-port and WebGPU. Exit 1 on a failure.
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].slice(2)] = process.argv[i + 1];
const cdp = Number(args.cdp || 9377), base = args.base || 'http://127.0.0.1:8857/?iso=local.iso&nosave=1';
const only = (args.only || 'keys,opening').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, detail) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== undefined ? ' ' + JSON.stringify(detail) : ''}`); };
const VK = { Space: 32, Enter: 13, Tab: 9, ShiftLeft: 16, ShiftRight: 16, Semicolon: 186, Comma: 188, Period: 190, Slash: 191, Quote: 222, Backspace: 8,
             ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };

async function open(query) {
  const tab = await (await fetch(`http://127.0.0.1:${cdp}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  const key = (type, code) => send('Input.dispatchKeyEvent', { type, code, key: code === 'Space' ? ' ' : code.replace(/^(Key|Digit)/, '').toLowerCase(),
                                                              windowsVirtualKeyCode: VK[code] || code.charCodeAt(code.length - 1) });
  await send('Page.enable');
  await send('Page.navigate', { url: base + '&' + query });
  return { ev, down: (c) => key('keyDown', c), up: (c) => key('keyUp', c), send,
           close: () => fetch(`http://127.0.0.1:${cdp}/json/close/${tab.id}`),
           until: async (expr, s = 60) => { for (let i = 0; i < s * 5; i++) { if (await ev(`try{!!(${expr})}catch(e){false}`)) return true; await sleep(200); } return false; } };
}

if (only.includes('keys')) {
  const t = await open('stage=1-0');
  check('stage 1-0 runs', await t.until('Module._fsa_coop_in_stage() && fsaCoop.enabled()'));
  // Every pad the page hands to the game, by port: [buttons, sx, sy, cx, cy] of the presses seen.
  await t.ev(`(()=>{const o=Module._fsa_coop_pad;window.__p=[0,1,2,3].map(()=>[0,0,0,0,0]);
    Module._fsa_coop_pad=(...a)=>{const p=__p[a[0]];p[0]|=a[2];for(let i=1;i<5;i++)if(a[2+i])p[i]=a[2+i];return o(...a)}})()`);
  const press = async (code, ms = 120) => {
    await t.ev('__p.forEach((p)=>p.fill(0))');
    await t.down(code); await sleep(ms); await t.up(code); await sleep(80);
    return t.ev('__p.map((p)=>p.slice())');
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const B = { A: 0x100, B: 0x200, X: 0x400, Y: 0x800, START: 0x1000, Z: 0x10, L: 0x40, R: 0x20 };
  const btn = (n) => [B[n], 0, 0, 0, 0], none = [0, 0, 0, 0, 0];
  const SET_A = { KeyW: [0, 0, 127, 0, 0], KeyS: [0, 0, -127, 0, 0], KeyA: [0, -127, 0, 0, 0], KeyD: [0, 127, 0, 0, 0],
                  KeyJ: btn('B'), ShiftLeft: btn('B'), KeyK: btn('A'), Space: btn('A'), KeyL: btn('R'), KeyC: btn('R'), KeyU: btn('L'), KeyZ: btn('L'),
                  KeyI: btn('X'), KeyE: btn('X'), KeyQ: btn('Y'), KeyO: btn('Z'), KeyF: btn('Z'),
                  Digit1: [0, 0, 0, 0, 127], Digit2: [0, 0, 0, 0, -127], Digit3: [0, 0, 0, -127, 0], Digit4: [0, 0, 0, 127, 0] };
  for (const [code, want] of Object.entries(SET_A)) { const p = await press(code); check(`one player: ${code}`, same(p[0], want), p[0]); }
  let p = await press('Enter'); check('one player: Enter', same(p[0], btn('START')), p[0]);
  await sleep(600); await press('Enter'); await sleep(600);  // the pause screen, opened and closed
  p = await press('Semicolon', 150);
  check('a tap on ; joins nobody and presses nothing', same(p[0], none) && await t.ev('fsaCoop.state().joined') !== 0b11 && await t.ev('fsaCoop.list().find((d)=>d.id==="kbB").slot') < 0, p[0]);
  await press('Semicolon', 900);
  check('; held joins the arrow player', await t.ev('fsaCoop.list().find((d)=>d.id==="kbB").slot') === 1);
  p = await press('ArrowUp'); check('two players: ArrowUp is P2\'s', same(p[0], none) && same(p[1], [0, 0, 127, 0, 0]), p.slice(0, 2));
  p = await press('Comma'); check('two players: , is P2\'s B', same(p[0], none) && same(p[1], btn('B')), p.slice(0, 2));
  p = await press('KeyL'); check('two players: L is P2\'s L', same(p[0], none) && same(p[1], btn('L')), p.slice(0, 2));
  p = await press('KeyJ'); check('two players: J is nobody\'s', same(p[0], none) && same(p[1], none), p.slice(0, 2));
  p = await press('ShiftLeft'); check('two players: Left Shift is P1\'s B', same(p[0], btn('B')) && same(p[1], none), p.slice(0, 2));
  const h = await t.ev('fsaCoop.keyHelp()'); await press('KeyH');
  check('H shows / hides the key list', await t.ev('fsaCoop.keyHelp()') === !h);
  await t.close();
}

if (only.includes('opening')) {
  const t = await open('stage=8-3');
  check('the opening runs', await t.until('Module._fsa_opening_state() & 1'));
  await sleep(1000);
  const rate = async (ms) => { const a = await t.ev('Module._fsa_harness_reads()'), x = Date.now(); await sleep(ms); return Math.round((await t.ev('Module._fsa_harness_reads()') - a) / (Date.now() - x) * 1000); };
  const r1 = await rate(1500);
  await t.down('Tab'); const r2 = await rate(3000); await t.up('Tab'); await sleep(200); const r3 = await rate(1500);
  check('Tab held runs it faster, let go at the normal speed', r2 > r1 * 2 && r3 < r1 * 1.3, [r1, r2, r3]);
  await t.down('Enter'); await sleep(300); await t.up('Enter'); await sleep(1500);
  check('a short Enter does not end it', await t.ev('Module._fsa_opening_state() & 1') === 1);
  await t.down('Enter'); await sleep(1500); await t.up('Enter');
  check('Enter held ends it', await t.until('!(Module._fsa_opening_state() & 1)', 5));
  await t.close();
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
