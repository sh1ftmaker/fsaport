// One worker of tools/behaviour_diff.py: runs every function that both trees define on the same
// random state and compares what it does (calls and their arguments, memory it leaves, result).
//   node run.js A_DIR B_DIR OUT.json WORKER NWORKERS [UNIT_REGEX] [SEEDS]
// env: FSA_DOL (main.dol, for data a unit only declares), ONLY (regex on "address name").
const fs = require('fs'),
  path = require('path');
const [, , DA, DB, OUT, WI, WN, FILT, SEEDS] = process.argv;
const MAXRUN = +(SEEDS || 400),
  FUEL = 6000;
function h32(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}
const f32 = new Float32Array(1),
  u32 = new Uint32Array(f32.buffer);
const f2u = (x) => {
    f32[0] = x;
    return u32[0];
  },
  u2f = (x) => {
    u32[0] = x;
    return f32[0];
  };
const names = new Map();
const snames = new Map();
const isym = (s) => {
  let i = snames.get(s);
  if (i === undefined) snames.set(s, (i = snames.size));
  return i;
};
const intern = (s) => {
  let i = names.get(s);
  if (i === undefined) names.set(s, (i = names.size));
  return i;
};
// original DOL contents for addressed data that the unit only declares
const dol = fs.readFileSync(process.env.FSA_DOL);
const secs = [];
for (let i = 0; i < 18; i++) {
  const o = dol.readUInt32BE(i * 4),
    a = dol.readUInt32BE(0x48 + i * 4),
    n = dol.readUInt32BE(0x90 + i * 4);
  if (n) secs.push([a, a + n, o]);
}
function dolByte(a) {
  for (const s of secs) if (a >= s[0] && a < s[1]) return dol[s[2] + a - s[0]];
  return -1;
}
const RO = []; // read-only-like: only .rodata/.data/.sdata/.sdata2 are in the DOL
class Ctx {
  // shared by both trees for one function
  constructor(pool, fpool) {
    this.kind = new Map();
    this.ptr = new Map();
    this.ptrSrc = [];
    this.pool = pool;
    this.fpool = fpool;
    this.gen = 0;
  }
  seed(key) {
    const c = this.chain;
    for (let i = c.length - 1; i > 0; i--) if ((h32(key, c[i]) & 7) < 2) return c[i];
    return c[0];
  }
  small(r, q) {
    // small-integer distribution
    const k = r % 100;
    if (k < 38) return q % 4;
    if (k < 60) return q % 24;
    if (k < 88 && this.pool.length) return this.pool[q % this.pool.length] | 0;
    if (k < 93) return -1;
    if (k < 97) return q & 0xff;
    return q | 0;
  }
  fl(r, q) {
    const k = r % 100;
    if (k < 14) return 0;
    if (k < 50 && this.fpool.length)
      return (
        this.fpool[q % this.fpool.length] * ((r >>> 8) % 5 == 0 ? -1 : 1) +
        ((r >>> 12) % 4 == 0 ? ((q >>> 8) % 100) / 50 - 1 : 0)
      );
    if (k < 60) return (q % 2000) / 1000 - 1;
    if (k < 85) return (q % 4000) / 10 - 200;
    return (q % 20000) / 10;
  }
  setKind(w, k) {
    const o = this.kind.get(w) || 0;
    const rank = [0, 1, 2, 3, 4, 5];
    if (k > o) {
      this.kind.set(w, k);
      this.gen++;
    }
  }
  // kinds: 0/1 int32, 2 half, 3 bytes, 4 float, 5 pointer
  pointer(w) {
    let i = this.ptr.get(w);
    if (i === undefined) {
      i = this.ptrSrc.length;
      this.ptr.set(w, i);
      this.ptrSrc.push(w);
    }
    return i < 14000 ? (0x10000000 + i * 0x20000) >>> 0 : 0x10000000;
  }
  word(w) {
    // value of an untouched word with canonical address w
    const s = this.seed(w),
      r = h32(w, s),
      q = h32(r, 77),
      k = this.kind.get(w) || 0;
    if (k == 5) return r % 100 < 5 ? 0 : this.pointer(w);
    if (k == 4) return f2u(this.fl(r, q));
    if (k == 3) {
      let v = 0;
      for (let i = 0; i < 4; i++) {
        const a = h32(r, i),
          b = h32(q, i);
        let x = this.small(a, b);
        if (x > 255 || x < -128) x = b & 7;
        v |= (x & 0xff) << (8 * i);
      }
      return v >>> 0;
    }
    if (k == 2) {
      let v = 0;
      for (let i = 0; i < 2; i++) {
        const a = h32(r, i),
          b = h32(q, i);
        let x = this.small(a, b);
        if (x > 65535 || x < -32768) x = b & 63;
        v |= (x & 0xffff) << (16 * i);
      }
      return v >>> 0;
    }
    if (this.warm && r % 100 < this.warm) return this.pointer(w);
    return this.small(r, q) >>> 0;
  }
}
class Stop extends Error {}
class Unit {
  constructor(dir, name) {
    this.meta = JSON.parse(fs.readFileSync(path.join(dir, name + '.json')));
    const mod = new WebAssembly.Module(fs.readFileSync(path.join(dir, name + '.wasm')));
    const env = {};
    this.types = new Map();
    this.pend = new Map();
    this.cov = new Set();
    const self = this;
    for (const im of WebAssembly.Module.imports(mod)) {
      if (im.kind != 'function') {
        continue;
      }
      env[im.name] = this.imp(im.name);
    }
    Object.assign(env, {
      log_execution: (i) => {
        if (--self.fuel < 0) throw new Stop('fuel');
      },
      memory_grow_pre: (i, d) => d,
      memory_grow_post: (i, d) => d,
      load_ptr: (id, n, off, a) => {
        self.cov.add(id);
        return self.load(id, n, off, a);
      },
      store_ptr: (id, n, off, a) => {
        self.cov.add(-id);
        self.pend.set(id, [(a + off) >>> 0, n]);
        return 0;
      },
      load_val_i32: (id, v) => v,
      load_val_f64: (id, v) => v,
      load_val_i64: (id, v) => v,
      load_val_f32: (id, v) => {
        if (self.types.get(id) != 4) {
          self.types.set(id, 4);
          const ea = self.lastEa;
          if (!self.isStack(ea)) {
            const w = self.canon(ea);
            self.ctx.setKind((w & ~3) >>> 0, 4);
            if (self.lastFresh) {
              const nv = self.ctx.word((w & ~3) >>> 0);
              self.val.set(ea >>> 2, nv);
              return u2f(nv);
            }
          }
        }
        return v;
      },
      store_val_i32: (id, v) => {
        const [ea, n] = self.pend.get(id);
        self.store(ea, n, v >>> 0, 0);
        return v;
      },
      store_val_f32: (id, v) => {
        const [ea, n] = self.pend.get(id);
        self.store(ea, 4, f2u(v), 1);
        return v;
      },
      store_val_i64: (id, v) => {
        const [ea, n] = self.pend.get(id);
        const b = BigInt.asUintN(64, v);
        self.store(ea, Math.min(n, 4), Number(b & 0xffffffffn), 0);
        if (n > 4) self.store(ea + 4, 4, Number(b >> 32n), 0);
        return v;
      },
      store_val_f64: (id, v) => {
        const [ea] = self.pend.get(id);
        const d = new Float64Array([v]),
          q = new Uint32Array(d.buffer);
        self.store(ea, 4, q[0], 0);
        self.store(ea + 4, 4, q[1], 0);
        return v;
      },
    });
    this.inst = new WebAssembly.Instance(mod, { env });
    const ex = (this.ex = this.inst.exports);
    this.mem = new DataView(ex.memory.buffer);
    this.u8 = new Uint8Array(ex.memory.buffer);
    this.top = ex.__stack_pointer.value;
    this.end = ex.memory.buffer.byteLength;
    this.sb = ex.__global_base.value;
    this.image = this.u8.slice(this.sb);
    this.syms = [];
    for (const [n, [k, init]] of Object.entries(this.meta.data)) {
      const g = ex[n];
      if (!g || typeof g != 'object') continue;
      const a = g.value >>> 0;
      let b;
      if (/^8[0-9a-f]{7}$/.test(k)) b = parseInt(k, 16);
      else b = 0xe0000000 + ((isym(k) * 0x10000) % 0x1f000000);
      const sz = this.meta.sizes[n] && ex[this.meta.sizes[n]];
      let size = 1e9;
      if (sz) {
        const p = sz.value - this.sb;
        size =
          this.image[p] | (this.image[p + 1] << 8) | (this.image[p + 2] << 16) | (this.image[p + 3] << 24);
      }
      this.syms.push([a, b, init, k, size]);
    }
    this.syms.sort((x, y) => x[0] - y[0]);
    this.funcs = new Map();
    const seen = new Map();
    for (const [n, f] of Object.entries(this.meta.funcs)) {
      seen.set(f.key, (seen.get(f.key) || 0) + 1);
      this.funcs.set(f.key, [n, f]);
    }
    for (const [k, c] of seen) if (c > 1) this.funcs.delete(k);
    this.exByName = new Map();
    for (const [n, e] of Object.entries(this.meta.exts)) this.exByName.set(e.key, e);
  }
  isStack(a) {
    return a < this.top;
  }
  sym(a) {
    const s = this.syms;
    let lo = 0,
      hi = s.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (s[m][0] <= a) lo = m + 1;
      else hi = m;
    }
    return lo ? s[lo - 1] : null;
  }
  canon(a) {
    a >>>= 0;
    if (a >= this.sb && a < this.end) {
      const s = this.sym(a);
      if (s) return (s[1] + a - s[0]) >>> 0;
    }
    return a;
  }
  cstr(a) {
    let s = '';
    for (let i = 0; i < 40 && a + i < this.end; i++) {
      const c = this.image[a - this.sb + i];
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  }
  fresh(ea) {
    // word address (byte, aligned) -> initial value
    if (this.isStack(ea)) {
      const f = this.fill.get(ea);
      if (f !== undefined) return this.ctx.word(f);
      this.uninit = true;
      return 0;
    }
    const c = this.canon(ea);
    if (c >= 0x80003100 && c < 0x80600000 && ea < 0x80000000 && dolByte(c) >= 0) return null;
    if (ea >= this.sb && ea < this.end) {
      const s = this.sym(ea);
      if (!s || (s[2] != 'unk' && ea - s[0] < s[4]))
        return (
          (this.image[ea - this.sb] |
            (this.image[ea - this.sb + 1] << 8) |
            (this.image[ea - this.sb + 2] << 16) |
            (this.image[ea - this.sb + 3] << 24)) >>>
          0
        );
    }
    if (c >= 0x80003100 && c < 0x80600000 && dolByte(c) >= 0) return null;
    return this.ctx.word(c);
  }
  dolval(c, n) {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + Math.max(0, dolByte(c + i));
    return v >>> 0;
  }
  rd(wa, n, off) {
    let v = this.val.get(wa >>> 2);
    this.lastFresh = false;
    if (v === undefined) {
      v = this.fresh(wa);
      if (v === null) {
        const c = this.canon(wa) + off;
        const x = this.dolval(c, n);
        return (n == 4 ? x : x << (8 * off)) >>> 0;
      }
      this.val.set(wa >>> 2, v);
      this.lastFresh = true;
    }
    return v;
  }
  note(ea, n, id) {
    if (this.isStack(ea)) return;
    const w = (this.canon(ea) & ~3) >>> 0;
    const k = n == 1 ? 3 : n == 2 ? 2 : this.types.get(id) == 4 ? 4 : 1;
    this.ctx.setKind(w, k);
    this.deref(ea);
  }
  deref(ea) {
    if (ea < 0x1000 && ea >= 0) {
      this.nul = true;
    }
    if (ea >= 0x10000000 && ea < 0x80000000) {
      const i = (ea - 0x10000000) >>> 17;
      const s = this.ctx.ptrSrc[i];
      if (s !== undefined) this.ctx.setKind(s, 5);
    }
  }
  load(id, n, off, a) {
    if (--this.fuel < 0) throw new Stop('fuel');
    const ea = (a + off) >>> 0;
    if (ea < 0x1000) {
      this.nul = true;
      throw new Stop('null');
    }
    this.note(ea, n, id);
    if (off + 8 > this.end) throw new Stop('range');
    const m = this.mem;
    if (n == 8) {
      m.setUint32(off, this.get(ea, 4), true);
      m.setUint32(off + 4, this.get(ea + 4, 4), true);
      return 0;
    }
    const v = this.get(ea, n);
    this.lastEa = ea;
    if (n == 4) m.setUint32(off, v, true);
    else if (n == 2) m.setUint16(off, v, true);
    else m.setUint8(off, v);
    return 0;
  }
  get(ea, n) {
    const wa = (ea & ~3) >>> 0,
      o = ea & 3;
    if (o + n > 4) {
      return (
        (this.get(ea, 1) |
          (this.get(ea + 1, 1) << 8) |
          (n > 2 ? (this.get(ea + 2, 1) << 16) | (this.get(ea + 3, 1) << 24) : 0)) >>>
        0
      );
    }
    const v = this.rd(wa, n, o);
    return n == 4 ? v : n == 2 ? (v >>> (8 * o)) & 0xffff : (v >>> (8 * o)) & 0xff;
  }
  store(ea, n, v, isf) {
    if (--this.fuel < 0) throw new Stop('fuel');
    if (ea < 0x1000) {
      this.nul = true;
      throw new Stop('null');
    }
    const wa = (ea & ~3) >>> 0,
      o = ea & 3;
    if (o + n > 4) {
      for (let i = 0; i < n; i++) this.store(ea + i, 1, (v >>> (8 * i)) & 0xff, 0);
      return;
    }
    if (!this.isStack(ea)) {
      this.deref(ea);
      const w = this.canon(wa);
      this.ctx.setKind(w, n == 1 ? 3 : n == 2 ? 2 : isf ? 4 : 1);
      this.dirty.set(w, wa);
      if (n == 4) isf ? this.fw.add(w) : this.fw.delete(w);
    } else {
      this.swr.add(wa >>> 2);
    }
    if (n == 4) this.val.set(wa >>> 2, v >>> 0);
    else {
      const old = this.rd(wa, 4, 0),
        mask = (n == 1 ? 0xff : 0xffff) << (8 * o);
      this.val.set(wa >>> 2, ((old & ~mask) | ((v << (8 * o)) & mask)) >>> 0);
    }
  }
  carg(v, t) {
    // canonical form of a value leaving the function
    if (typeof v == 'bigint') return Number(BigInt.asIntN(64, v));
    if (t == 'float' || t == 'double') return Object.is(v, -0) ? 0 : v;
    v >>>= 0;
    if (v >= 65536 && v < this.top && v >= this.low) {
      const o = [];
      if (v & 3) return ['S', this.get(v, 1)];
      for (let i = 0; i < 3; i++) {
        if (!this.swr.has((v >>> 2) + i)) break;
        const x = this.val.get((v >>> 2) + i);
        o.push(this.cval(x));
      }
      return ['S', ...o];
    }
    return this.cval(v);
  }
  cval(v) {
    if (v >= this.sb && v < this.end) {
      const s = this.sym(v);
      if (s && s[3].startsWith('priv') && v - s[0] < s[4]) {
        const c = this.cstr(v);
        if (c.length > 1) return '"' + c;
      }
      if (s) return (s[1] + v - s[0]) >>> 0;
      if (v - this.sb < this.image.length) {
        const c = this.cstr(v);
        if (c.length > 0 || this.image[v - this.sb] == 0) return '"' + c;
      }
    }
    if (v >= this.low && v < this.top) return 'STK';
    return v;
  }
  imp(name) {
    const self = this;
    return (...args) => {
      const e = self.meta.exts[name];
      if (--self.fuel < 0) throw new Stop('fuel');
      if (!e) {
        return self.lib(name, args);
      }
      const lib = self.lib(e.key, args, true);
      if (lib !== undefined) return lib;
      let key = e.key;
      const ca = args.map((v, i) => self.carg(v, e.ps[i]));
      if (key == 'ICALL') key = 'ICALL';
      self.cov.add(key + ca.length);
      const n = self.cnt.get(key) || 0;
      self.cnt.set(key, n + 1);
      {
        const isf = (i) => e.ps[i] == 'float' || e.ps[i] == 'double';
        self.ev.push([key, [...ca.filter((_, i) => !isf(i)), ...ca.filter((_, i) => isf(i))]]);
      }
      if (PURE.test(key)) {
        let q = 7;
        for (const c of ca) q = h32(q, typeof c == 'number' ? (Number.isInteger(c) ? c | 0 : f2u(c)) : 3);
        const x = e.ret == 'float' || e.ret == 'double' ? (q % 2000) / 1000 - 1 : q;
        return x;
      }
      let aq = 5;
      for (let i = 0; i < args.length; i++) {
        const v = args[i],
          t = e.ps[i];
        if (typeof v == 'bigint') aq = h32(aq, Number(v & 0xffn));
        else if (t[0] == 'i' && t != 'i1') aq = h32(aq, v & 0xff);
      }
      const base = ((0xb0000000 + (h32(intern(key), aq) % 0x0fff0000)) & ~0x3fff) >>> 0,
        slot = (base + Math.min(n, 60) * 256) >>> 0;
      args.forEach((v, i) => {
        if (typeof v == 'bigint') return;
        v >>>= 0;
        if (e.ps[i] == 'ptr' && v >= self.low && v < self.top && !(v & 3))
          for (let j = 0; j < 12; j++) {
            const a = v + j * 4;
            if (a < self.top && !self.swr.has(a >>> 2)) {
              self.val.delete(a >>> 2);
              self.fill.set(a, (slot + 32 + (i % 3) * 64 + j * 4) >>> 0);
            }
          }
      });
      return self.retv(slot, e.ret, e.rs, NARROW.get(key));
    };
  }
  retv(slot, t, signed, nar) {
    const c = this.ctx;
    if (t == 'void') return;
    if (t == 'ptr') {
      c.setKind(slot, 5);
      return c.word(slot);
    }
    if (t == 'float' || t == 'double') {
      c.setKind(slot, 4);
      return u2f(c.word(slot));
    }
    let v = c.word(slot) | 0;
    const w = nar || t;
    if (w == 'i1') return h32(slot, c.seed(slot)) & 1;
    if (w == 'i8') v = signed ? (v << 24) >> 24 : v & 0xff;
    else if (w == 'i16') v = signed ? (v << 16) >> 16 : v & 0xffff;
    if (t == 'i64') return BigInt(v | 0);
    return v;
  }
  lib(k, a, quiet) {
    k = k.replace(/\(.*/, '');
    if (k == 'memcpy' || k == 'memmove') {
      const n = Math.min(a[2] >>> 0, 0x4000);
      for (let i = 0; i < n; ) {
        const s = (a[1] + i) >>> 0,
          d = (a[0] + i) >>> 0,
          m = !((s | d) & 3) && n - i >= 4 ? 4 : 1;
        if (--this.fuel < 0) throw new Stop('fuel');
        if (!this.isStack(s)) this.deref(s);
        const v = this.get(s, m);
        const isf = !this.isStack(s) && this.ctx.kind.get(this.canon(s)) == 4;
        this.store(d, m, v, m == 4 && isf);
        i += m;
      }
      return a[0];
    }
    if (k == 'memset') {
      const n = Math.min(a[2] >>> 0, 0x4000),
        b = a[1] & 0xff;
      for (let i = 0; i < n; ) {
        const d = (a[0] + i) >>> 0,
          m = !(d & 3) && n - i >= 4 ? 4 : 1;
        this.store(d, m, m == 4 ? (b * 0x01010101) >>> 0 : b, 0);
        i += m;
      }
      return a[0];
    }
    if (k == 'fmodf' || k == 'fmod') return a[1] ? a[0] % a[1] : 0;
    if (k == 'fabsf' || k == '__fabsf' || k == 'fabs') return Math.abs(a[0]);
    if (k == 'sqrtf') return Math.sqrt(Math.abs(a[0]));
    if (quiet) return undefined;
    if (!this.ev) return 0;
    this.ev.push([
      k,
      a.map((v) => (typeof v == 'number' ? this.carg(v, Number.isInteger(v) ? 'i32' : 'float') : String(v))),
    ]);
    return 0;
  }
  run(ctx, key, sig) {
    this.ctx = ctx;
    this.val = new Map();
    this.fill = new Map();
    this.dirty = new Map();
    this.fw = new Set();
    this.swr = new Set();
    this.cnt = new Map();
    this.ev = [];
    this.fuel = FUEL;
    this.nul = false;
    this.uninit = false;
    this.low = 0x1000;
    this.end = this.ex.memory.buffer.byteLength;
    if (this.mem.buffer !== this.ex.memory.buffer) {
      this.mem = new DataView(this.ex.memory.buffer);
    }
    this.ex.__stack_pointer.value = this.top;
    const [n, f] = this.funcs.get(key);
    const args = f.ps.map(([t, s], i) => {
      const slot = (0xd0000000 + i * 16) >>> 0;
      const nt = sig[i] || t;
      if (t == 'float' || t == 'double') {
        ctx.setKind(slot, 4);
        return u2f(ctx.word(slot));
      }
      if (t == 'ptr') {
        return this.par(ctx, slot);
      }
      return this.retv(slot, t, s == 's', nt);
    });
    let end = 'ret',
      rv;
    try {
      rv = this.ex[n](...args);
    } catch (e) {
      if (e instanceof Stop) end = e.message;
      else if (e instanceof WebAssembly.RuntimeError || e instanceof RangeError)
        end = 'trap ' + e.message.slice(0, 40);
      else throw e;
    }
    this.end_ = end;
    this.rv = end == 'ret' && f.ret != 'void' ? this.carg(rv, f.ret) : undefined;
    if (typeof this.rv == 'number' && f.ret == 'i8') this.rv &= 0xff;
    if (typeof this.rv == 'number' && f.ret == 'i16') this.rv &= 0xffff;
    return this;
  }
  par(ctx, slot) {
    return ctx.warm || (ctx.kind.get(slot) || 0) == 5
      ? h32(slot, ctx.seed(slot)) % 100 < 2 && !ctx.warm
        ? 0
        : ctx.pointer(slot)
      : ctx.pointer(slot);
  }
  final(w) {
    const wa = this.dirty.get(w);
    if (wa !== undefined) return this.val.get(wa >>> 2);
    return null;
  }
  init(w) {
    // initial value in canonical space
    for (const [wa, v] of this.val) {
    }
    return this.ctx.word(w);
  }
}
const PURE = /^(8048|JMath|sinf|cosf|atan2f|JMASSin|JMASCos)/;
const NARROW = new Map();
const close = (a, b) =>
  a === b ||
  Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(a), Math.abs(b)) ||
  (Number.isNaN(a) && Number.isNaN(b));
let soft = null;
function same(x, y) {
  if (x === y) return true;
  if (typeof x == 'number' && typeof y == 'number') {
    if (close(x, y)) return !Number.isInteger(x) || !Number.isInteger(y) || x === y;
    const a = u2f(x),
      b = u2f(y);
    if (a !== a && b !== b) return true;
    return (
      Number.isInteger(x) && Number.isInteger(y) && Math.abs(a) > 1e-6 && Math.abs(a) < 1e8 && close(a, b)
    );
  }
  if (Array.isArray(x) && Array.isArray(y)) {
    const n = Math.min(x.length, y.length);
    if (n > 1 && !same(x[1], y[1])) return false;
    if ((x.length == 1) != (y.length == 1)) soft = 'uninit';
    for (let i = 2; i < n; i++) if (!same(x[i], y[i])) soft = 'S';
    return true;
  }
  return false;
}
function cmp(A, B) {
  const r = [];
  if (A.end_ != B.end_) return [['end', A.end_, B.end_]];
  const partial = A.end_ != 'ret';
  const n = Math.min(A.ev.length, B.ev.length);
  let order = true;
  const eq = (e, g) => e[0] === g[0] && e[1].length == g[1].length && e[1].every((v, i) => same(v, g[1][i]));
  for (let i = 0; i < n; i++)
    if (!eq(A.ev[i], B.ev[i])) {
      order = false;
      break;
    }
  if (partial) {
    return order ? [] : null;
  }
  if (order && A.ev.length != B.ev.length) order = false;
  if (!order) {
    const rest = B.ev.slice();
    for (const e of A.ev) {
      const j = rest.findIndex((g) => eq(e, g));
      if (j < 0) r.push(['A call', ...e]);
      else rest.splice(j, 1);
    }
    for (const e of rest) r.push(['B call', ...e]);
    if (!r.length) r.order = true;
  }
  if (A.rv !== undefined && B.rv !== undefined && !same(A.rv, B.rv)) r.push(['ret', A.rv, B.rv]);
  const ws = new Set([...A.dirty.keys(), ...B.dirty.keys()]);
  for (const w of ws) {
    let x = A.final(w),
      y = B.final(w);
    if (x === undefined || y === undefined) continue;
    const ctx = A.ctx;
    const iv = () => {
      for (const U of [A, B]) {
        const wa = U.dirty.get(w);
        if (wa !== undefined) {
          const v = U.fresh(wa);
          return v === null ? U.dolval(w, 4) : v;
        }
      }
    };
    if (x === null) x = iv();
    if (y === null) y = iv();
    const cx = A.cval(x),
      cy = B.cval(y);
    if (!same(cx, cy)) r.push(['mem', wname(ctx, w), fmt(cx, A.fw.has(w)), fmt(cy, B.fw.has(w))]);
  }
  return r;
}
const fmt = (v, f) => (typeof v == 'number' ? (f ? +u2f(v).toPrecision(7) : v | 0) : v);
function wname(ctx, w, d = 0) {
  if (d > 6) return '..';
  if (w >= 0x10000000 && w < 0x80000000) {
    const i = (w - 0x10000000) >>> 17,
      o = (w - 0x10000000) & 0x1ffff;
    return wname(ctx, ctx.ptrSrc[i], d + 1) + '->' + o.toString(16);
  }
  if (w >= 0xd0000000 && w < 0xd0001000) return 'arg' + ((w - 0xd0000000) >> 4);
  if (w >= 0xe0000000) {
    const k = [...snames.keys()][(w - 0xe0000000) >> 16];
    return k + '+' + (w & 0xffff).toString(16);
  }
  if (w >= 0xb0000000 && w < 0xc0000000) return 'ret' + (w >>> 0).toString(16);
  return (w >>> 0).toString(16);
}
function consts(ll, set, fset) {
  for (const m of ll.matchAll(/(?<=[ ,(])i(?:8|16|32) (-?\d+)/g)) {
    const v = +m[1];
    if (Math.abs(v) < 0x10000) {
      set.add(v);
    } else set.add(v | 0);
  }
  for (const m of ll.matchAll(/(?:float|double) (-?\d\.\d+e[+-]\d+|0x[0-9A-F]{16})/g)) {
    let v;
    if (m[1].startsWith('0x')) {
      const b = Buffer.from(m[1].slice(2), 'hex');
      v = b.readDoubleBE(0);
    } else v = +m[1];
    if (Number.isFinite(v) && Math.abs(v) < 1e7) fset.add(v);
  }
  for (const m of ll.matchAll(/(?:icmp \w+ i(?:8|16|32) %[^,]+, |^ +i32 )(-?\d+)/gm)) {
    const v = +m[1];
    for (const d of [-1, 0, 1]) set.add((v + d) | 0);
  }
  for (const m of ll.matchAll(/fcmp \w+ (?:float|double) %[^,]+, (-?\d\.\d+e[+-]\d+)/g)) fset.add(+m[1]);
}
function bodies(dir, u) {
  const s = fs.readFileSync(path.join(dir, u + '.ll'), 'utf8'),
    m = new Map();
  for (const x of s.matchAll(/^define .*?@("[^"]+"|[\w.$-]+)\([\s\S]*?\n\}/gm))
    m.set(x[1].replace(/"/g, ''), x[0]);
  return m;
}
function helpers(b, n, seen, out) {
  if (seen.has(n)) return;
  seen.add(n);
  const t = b.get(n);
  if (!t) return;
  out.push(t);
  for (const m of t.matchAll(/call [^@\n]*@("[^"]+"|[\w.$-]+)\(/g))
    helpers(b, m[1].replace(/"/g, ''), seen, out);
}
const NR = { i1: 0, i8: 1, i16: 2, i32: 3 };
const narrow = (a, b) => (a in NR && b in NR ? (NR[a] < NR[b] ? a : b) : a);
const units = fs
  .readdirSync(DB)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -5))
  .filter((u) => fs.existsSync(path.join(DA, u + '.json')) && (!FILT || new RegExp(FILT).test(u)))
  .sort(
    (a, b) => fs.statSync(path.join(DB, b + '.wasm')).size - fs.statSync(path.join(DB, a + '.wasm')).size,
  );
const res = {};
const t0 = Date.now();
units.forEach((u, ui) => {
  names.clear();
  snames.clear();
  if (ui % +WN != +WI) return;
  let A, B;
  try {
    A = new Unit(DA, u);
    B = new Unit(DB, u);
  } catch (e) {
    res[u] = { error: String(e).slice(0, 300) };
    return;
  }
  const ba = bodies(DA, u),
    bb = bodies(DB, u);
  const o = (res[u] = {});
  for (const [key, [nb, fb]] of B.funcs) {
    if (fb.link == 'inline' || nb.startsWith('__cxx_global') || !A.funcs.has(key)) continue;
    const [na, fa] = A.funcs.get(key);
    const ta = [],
      tb = [];
    helpers(ba, na, new Set(), ta);
    helpers(bb, nb, new Set(), tb);
    if (process.env.ONLY && !new RegExp(process.env.ONLY).test(key + ' ' + nb)) continue;
    const S = new Set(),
      F = new Set();
    for (const t of [...ta, ...tb]) consts(t, S, F);
    const pool = [...S].slice(0, 400),
      fpool = [...F].slice(0, 200);
    NARROW.clear();
    for (const [k, e] of B.exByName) {
      const e2 = A.exByName.get(k);
      if (e2 && e.ret != e2.ret) NARROW.set(k, narrow(e.ret, e2.ret));
      else if (e.ret == 'i1') NARROW.set(k, 'i1');
    }
    const sig = fb.ps.map(([t], i) => (fa.ps[i] ? narrow(t, fa.ps[i][0]) : t));
    const ctx = new Ctx(pool, fpool);
    if (fa.ps.length != fb.ps.length) o[key] = { name: nb, st: 'args', n: 0 };
    for (let i = 0; i < 60; i++) {
      ctx.warm = [50, 80, 95][i % 3];
      ctx.chain = [i * 7919 + 1];
      try {
        A.run(ctx, key, sig);
        B.run(ctx, key, sig);
      } catch (e) {
        if (process.env.DBG) console.error(key, e);
      }
    }
    ctx.warm = 0;
    let corpus = [[12345]],
      tot = 0,
      bad = 0,
      ord = 0,
      skip = 0,
      ends = 0,
      first = null,
      firsts = [],
      last = 0;
    A.cov = new Set();
    B.cov = new Set();
    let cv = 0;
    const t1 = Date.now();
    const endc = {},
      softc = {};
    for (let i = 0; i < MAXRUN * 4; i++) {
      if (i > MAXRUN && i - last > MAXRUN) break;
      if (Date.now() - t1 > 2500) break;
      const p = corpus[h32(i, 3) % corpus.length];
      const ch = i % 3 == 0 ? [h32(i, 1)] : [...p, h32(i, 2)];
      ctx.chain = ch;
      let g;
      let ok = true;
      soft = null;
      try {
        for (let k = 0; k < 40; k++) {
          g = ctx.gen;
          A.run(ctx, key, sig);
          B.run(ctx, key, sig);
          if (ctx.gen == g) break;
        }
      } catch (e) {
        o[key] = { name: nb, st: 'crash', e: String(e.stack).slice(0, 300) };
        ok = false;
        break;
      }
      const c = A.cov.size + B.cov.size;
      if (c > cv) {
        cv = c;
        last = i;
        if (ch.length < 24) corpus.push(ch);
      }
      tot++;
      endc[B.end_] = (endc[B.end_] || 0) + 1;
      if (A.nul && B.nul) {
        skip++;
      }
      const d = cmp(A, B);
      if (d === null) {
        skip++;
        continue;
      }
      if (soft && !d.length) {
        softc[soft] = (softc[soft] || 0) + 1;
      }
      if (d.order) ord++;
      if (d.length) {
        bad++;
        if (d[0][0] == 'end') ends++;
        if (firsts.length < 400) firsts.push(d);
      }
    }
    if (o[key]) continue;
    firsts.sort((x, y) => x.length - y.length);
    const pick = firsts.filter((d) => d[0][0] != 'end')[0] || firsts[0];
    const freq = {};
    for (const d of firsts)
      for (const k of new Set(
        d.map((e) =>
          e[0] == 'mem'
            ? 'mem ' + e[1]
            : e[0] == 'end'
              ? 'end ' + e[1] + '/' + e[2]
              : e[0] + ' ' + (typeof e[1] == 'string' ? e[1] : ''),
        ),
      ))
        freq[k] = (freq[k] || 0) + 1;
    o[key] = {
      name: fb.name,
      st: bad ? 'diff' : ord ? 'order' : 'same',
      tot,
      bad,
      ord,
      skip,
      ends,
      cov: cv,
      soft: softc,
      endc,
      ex: pick && pick.slice(0, 12),
      freq: Object.fromEntries(
        Object.entries(freq)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 14),
      ),
    };
  }
});
fs.writeFileSync(OUT, JSON.stringify(res));
console.error(WI, 'done', Date.now() - t0, 'ms');
