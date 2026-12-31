// --pre-js: the page side of the platform layer.
//
// fsaSched: the coroutine switch. Each OS thread is a wasm stack suspended on a
// promise; switching resolves the target's promise (or starts it through the
// fsa_thread_entry promising export) from a microtask, after the caller has
// suspended.
//
// fsaClock: VI retraces at 59.94 Hz from requestAnimationFrame, whatever the
// display's refresh rate, plus setTimeout for alarms between retraces.
Module.fsaSched = {
  waiters: new Map(),
  switchTo(from, to, start) {
    return new Promise((resolve) => {
      this.waiters.set(from, resolve);
      queueMicrotask(() => this.resume(to, start));
    });
  },
  idle(from) {
    queueMicrotask(() => { Module.fsaClock.armTimer(); Module.fsaClock.idle(); });
    return new Promise((resolve) => this.waiters.set(from, resolve));
  },
  // Switches run as microtasks, which the browser drains before any task, so
  // threads that keep handing over to each other would starve rendering, input
  // and timers. Every ~8 ms a switch goes through a MessageChannel task instead.
  lastTask: 0,
  channel: null,
  later: [],
  defer(fn) {
    const now = performance.now();
    if (now - this.lastTask < 8) { queueMicrotask(fn); return; }
    if (!this.channel) {
      this.channel = new MessageChannel();
      this.channel.port1.onmessage = () => {
        this.lastTask = performance.now();
        const fns = this.later; this.later = [];
        for (const f of fns) f();
      };
    }
    this.later.push(fn);
    if (this.later.length === 1) this.channel.port2.postMessage(0);
  },
  resume(to, start) {
    if (start) {
      this.defer(() => Module._fsa_thread_entry(to));
      return;
    }
    const resolve = this.waiters.get(to);
    if (!resolve) throw new Error('fsaSched: thread ' + to + ' is not suspended');
    this.waiters.delete(to);
    this.defer(resolve);
  },
};

// The game's GPU device (Aurora asks for it): fast forward waits for its queue.
if (typeof GPUAdapter !== 'undefined' && !GPUAdapter.prototype.fsaHooked) {
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.fsaHooked = true;
  GPUAdapter.prototype.requestDevice = async function (...a) {
    const d = await request.apply(this, a);
    Module.fsaGpuDevice = d;
    return d;
  };
}

Module.fsaClock = {
  period: 1000 / 59.94,
  next: 0,
  timer: 0,
  // Lockstep (the behaviour harness, docs/HARNESS.md): a retrace is only
  // delivered while every game thread is blocked, so the game never sees one
  // in the middle of a frame or a disc read; one that falls due while it is
  // busy is owed and delivered as soon as it goes idle. fast: no wall-clock
  // pacing, the next retrace as soon as the game is idle.
  lockstep: false,
  fast: false,
  owed: false,
  skip: 0,
  // The SETTINGS menu (settings.js, docs/SETTINGS.md): while paused no
  // retrace and no alarm is delivered, so every game thread stays blocked
  // where it is and the game does not change until it is resumed.
  paused: false,
  // Fast forward (fsa_skip.js): up to `turbo` retraces per period instead of
  // one, each only once the game is idle again and while the GPU has at most
  // MAX_AHEAD frames to finish (without that bound its queue grows until the
  // page hangs). The sound keeps its own clock (platform/audio.cpp), so music
  // plays at its normal speed.
  turbo: 1,
  extra: 0,
  ahead: 0,
  setTurbo(n) {
    n = Math.max(1, Math.min(8, n | 0));
    if (n === this.turbo) return;
    this.turbo = n;
    if (n === 1) this.extra = 0;
  },
  more() {
    if (this.extra <= 0 || this.moreAsked || this.paused || this.lockstep || this.ahead >= 3) return;
    this.moreAsked = true;
    const go = () => {
      this.moreAsked = false;
      if (this.extra <= 0 || this.paused || !Module._fsa_is_idle()) return;
      this.extra--;
      const q = Module.fsaGpuDevice && Module.fsaGpuDevice.queue;
      if (q) {
        this.ahead++;
        const done = () => { this.ahead--; this.more(); };
        q.onSubmittedWorkDone().then(done, done);
      }
      Module._fsa_retrace();
      this.armTimer();
    };
    if (!this.moreChannel) {
      this.moreChannel = new MessageChannel();
      this.moreChannel.port1.onmessage = () => { const f = this.moreGo; this.moreGo = null; if (f) f(); };
    }
    this.moreGo = go;
    this.moreChannel.port2.postMessage(0);
  },
  moreAsked: false,
  pause(on) {
    on = !!on;
    if (on === this.paused) return;
    this.paused = on;
    if (on) { clearTimeout(this.timer); this.timer = 0; return; }
    this.next = performance.now() + this.period;
    if (this.fast) this.owed = true;
    this.armTimer();
    this.idle();
  },
  start() {
    this.next = performance.now() + this.period;
    const tick = (now) => {
      if (this.paused) {
        // nothing: the game is frozen (pause above)
      } else if (this.fast) {
        this.owed = true;
        this.idle();
      } else if (now >= this.next) {
        // At most one retrace per animation frame; drop time we cannot catch up.
        this.next += this.period;
        if (now - this.next > this.period * 2) this.next = now + this.period;
        // Netplay time sync (fsa_net.js) asks for a retrace to be left out.
        if (this.skip > 0) this.skip--;
        else this.deliver();
        if (this.turbo > 1) { this.extra = this.turbo - 1; this.more(); }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  },
  deliver() {
    if (this.paused) return;
    if (this.lockstep && !Module._fsa_is_idle()) { this.owed = true; return; }
    this.owed = this.fast;
    Module._fsa_retrace();
    this.armTimer();
    if (this.fast) this.idle();
  },
  idle() {
    if (this.extra > 0) this.more();
    if (!this.owed || this.idleTimer || this.paused) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = 0;
      if (this.owed && !this.paused && Module._fsa_is_idle()) this.deliver();
    }, 0);
  },
  idleTimer: 0,
  armTimer() {
    if (this.paused) return;
    const ms = Module._fsa_next_timer_ms();
    if (ms < 0 || ms > this.period) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.paused) return; Module._fsa_timer(); this.armTimer(); }, ms);
  },
};
