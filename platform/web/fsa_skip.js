// --pre-js (deluxe): fast forward, and skipping the opening.
//
//   fast forward  hold Tab: the game runs at up to four times its speed
//                 (fsaClock.setTurbo, fsa_sched.js) for as long as the key is
//                 down. In the opening also: hold R on a pad, or the button
//                 on the screen.
//   skip          the opening of a new file (some five minutes): hold START
//                 (Enter) for a second, or the button on the screen
//                 (game/src/port/opening.cpp does it at a pad read).
//
// The two buttons are on the screen while the opening runs. There is no fast
// forward in an online room (every browser keeps the same time) nor when a
// harness script drives the pads; skipping works in a room, for everybody.
Module.fsaSkipInit = function () {
  const q = new URLSearchParams(location.search);
  const net = !!Module.fsaNetSession || q.has('rbtest');
  const harness = q.has('script') || q.has('inputs');
  const canFast = !net && !harness && !!Module.fsaClock.setTurbo;
  const SPEED = Math.max(2, Math.min(8, Number(q.get('ffspeed')) || 4));
  const log = (s) => (window.fsaLog || console.log)('[skip] ' + s);

  const css = document.createElement('style');
  css.textContent = `
#skip{position:fixed;left:50%;bottom:max(14px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:58;display:none;
  gap:8px;font:600 13px/1.2 system-ui,sans-serif;-webkit-user-select:none;user-select:none}
#skip.show{display:flex}
body.touch-on #skip{bottom:auto;top:max(10px,env(safe-area-inset-top))}
#skip button{position:relative;overflow:hidden;font:inherit;color:#fff;background:rgba(12,14,18,.72);border:1px solid rgba(255,255,255,.34);
  border-radius:999px;padding:9px 16px;cursor:pointer;touch-action:none;white-space:nowrap}
#skip button small{font-weight:400;opacity:.75;margin-left:6px}
#skip button:hover,#skip button.on{background:rgba(48,72,110,.9)}
#skip button i{position:absolute;left:0;bottom:0;height:3px;width:0;background:#8ec5ff}
#ff{position:fixed;left:14px;top:12px;z-index:58;display:none;font:700 15px/1 system-ui,sans-serif;color:#fff;
  background:rgba(0,0,0,.6);border-radius:999px;padding:7px 12px;pointer-events:none}
#ff.show{display:block}`;
  document.head.append(css);
  const bar = document.createElement('div');
  bar.id = 'skip';
  const skipBtn = document.createElement('button');
  skipBtn.type = 'button';
  skipBtn.tabIndex = -1;
  skipBtn.innerHTML = 'Skip the opening<small>hold Enter / Start</small><i></i>';
  const fastBtn = document.createElement('button');
  fastBtn.type = 'button';
  fastBtn.tabIndex = -1;
  fastBtn.innerHTML = 'Fast forward ▸▸<small>hold Tab / R</small>';
  bar.append(skipBtn);
  if (canFast) bar.append(fastBtn);
  const mark = document.createElement('div');
  mark.id = 'ff';
  mark.textContent = '▸▸';
  document.body.append(bar, mark);
  const fill = skipBtn.querySelector('i');

  let tab = false, held = false, state = 0, pressed = false;
  const menuOpen = () => !!(window.fsaSettings && window.fsaSettings.isOpen());
  const typing = (e) => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
  function apply() {
    const fast = canFast && !menuOpen() && !document.hidden && (tab || (state & 1 && (held || state & 2)));
    Module.fsaClock.setTurbo(fast ? SPEED : 1);
    mark.classList.toggle('show', !!fast);
    fastBtn.classList.toggle('on', !!fast);
  }
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || typing(e) || menuOpen() || !canFast) return;
    e.preventDefault();
    tab = true;
    apply();
  }, true);
  window.addEventListener('keyup', (e) => { if (e.code === 'Tab' && tab) { tab = false; apply(); } }, true);
  window.addEventListener('blur', () => { tab = held = false; press(false); apply(); });
  document.addEventListener('visibilitychange', apply);

  // The skip button: one click is enough; it holds START until the game has skipped.
  function press(on) { if (on !== pressed) { pressed = on; Module._fsa_opening_press(on ? 1 : 0); } }
  skipBtn.addEventListener('click', () => press(true));
  fastBtn.addEventListener('pointerdown', (e) => { held = true; try { fastBtn.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ } e.preventDefault(); apply(); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) fastBtn.addEventListener(t, () => { held = false; apply(); });

  setInterval(() => {
    const s = Module._fsa_opening_state();
    if (!(s & 1) && state & 1) { press(false); held = false; log('the opening is over'); }
    state = s;
    bar.classList.toggle('show', !!(s & 1) && !menuOpen());
    fill.style.width = (((s >> 8) & 255) / 2.55).toFixed(0) + '%';
    skipBtn.classList.toggle('on', ((s >> 8) & 255) > 0);
    apply();
  }, 60);
  window.fsaSkip = { state: () => state, fast: () => Module.fsaClock.turbo, skip: () => press(true) };
};
