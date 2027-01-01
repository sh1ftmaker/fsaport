// How a room's screens (the TV, GBA 1-7) are joined. Four kinds of actor send
// a player to another screen; all keep the target in the same bits of their
// value: 8-13 y, 16-21 x (half tiles), 24-26 the screen. Read from the game's
// own code (act_warp.cpp, act_magic_circle.cpp).
export const idText = (id) => String.fromCharCode(id & 255, (id >>> 8) & 255, (id >>> 16) & 255, id >>> 24);
export const idNumber = (t) => (t.charCodeAt(0) | t.charCodeAt(1) << 8 | t.charCodeAt(2) << 16 | t.charCodeAt(3) << 24) >>> 0;

const SENDERS = new Set(['WARP', 'CIRC', 'MJGR', 'FALL']);
// Holes and circles without a target spot: the same spot on the other screen.
const SAME_SPOT = new Set([4, 6, 0x20, 0x24]);
// These warps make their own way back at the spot they lead to.
const TWO_WAY = new Set([0x19, 0x1a, 0x1b, 0x1c]);

const kind = (a) => a.v & 127;
// The game adds half a tile to the target, unless a warp's bit 7 is set.
const nudge = (a) => (idText(a.id) === 'WARP' && a.v & 128 ? 0 : 1);

/** Where actor a sends a player: {to, x, y, twoWay}, x and y in half tiles; or null. */
export function target(a) {
  const id = idText(a.id);
  if (!SENDERS.has(id) || (id === 'FALL' && a.v & 2)) return null;
  const to = a.v >>> 24 & 7, x = a.v >>> 16 & 63, y = a.v >>> 8 & 63;
  if (!x && !y && (id === 'CIRC' || (id === 'WARP' && SAME_SPOT.has(kind(a))))) return { to, x: a.x, y: a.y, twoWay: false };
  return { to, x: x + nudge(a), y: y + nudge(a), twoWay: id === 'WARP' && TWO_WAY.has(kind(a)) };
}
/** Actor a's value with another target. */
export function aimed(a, to, x, y) {
  const at = (v) => Math.max(0, Math.min(63, v - nudge(a)));
  return ((a.v & ~0x073f3f00) | to << 24 | at(x) << 16 | at(y) << 8) >>> 0;
}
/** Where actor a works: the game moves a warp half a tile right and down, unless bit 7 is set. */
export const spotOf = (a) => (idText(a.id) === 'WARP' ? { x: a.x + nudge(a), y: a.y + nudge(a) } : { x: a.x, y: a.y });
export const canAim = (a) => SENDERS.has(idText(a.id));
/** A warp of this kind that works at x, y on `layer`, leading to tx, ty on screen `to`. */
export function warp(kindNumber, layer, x, y, to, tx, ty) {
  const a = { id: idNumber('WARP'), layer, x: Math.max(0, x - 1), y: Math.max(0, y - 1), v: kindNumber };
  a.v = aimed(a, to, tx, ty);
  return a;
}
