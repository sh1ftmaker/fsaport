// The level editor's page. The open stage lives in the engine (Api.cs, on
// Venomalia's FSALib); this file shows it and sends changes. Every change is a
// step {kind, room, layer, before, after} that put() can apply either way,
// which is all undo needs.
import { openDisc } from './disc.js';
import { idText, idNumber, target, aimed, spotOf, canAim, warp } from './links.js';
import { slotOf, showGame, closeGame } from './play.js';

const $ = (id) => document.getElementById(id);
const TILE = 16, SIDE = 32, ROOM = TILE * SIDE, TV_ROWS = 24;

let api, defs;
let disc = null;
const S = {
  name: '', shadow: false, cols: 10, rows: 10,
  room: -1, screen: 0, level: 0, single: false, cell: null,
  tab: 'map', tool: 'paint', hand: false, grid: false, zoom: 0,
  brush: { w: 1, h: 1, tiles: [1] },
  actors: [], picked: -1, placing: null,
  aim: null, // a click in the room chooses a spot: {text, screen, done(half)}
  view: null, flash: null,
  undo: [], redo: [], saved: null,
};

// ---------------------------------------------------------------- small help

function make(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
const press = (group, attr, value) => {
  for (const b of $(group).children) b.setAttribute('aria-pressed', String(b.dataset[attr] === String(value)));
};
let toastTimer;
function toast(text, ms = 5000) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}
const firstLine = (e) => String((e && e.message) || e).split('\n')[0];
const lowerKeys = (o) => (Array.isArray(o) ? o.map(lowerKeys)
  : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toLowerCase(), lowerKeys(v)])) : o);
const actorName = (id) => defs.actors[idText(id)]?.name || 'Unknown actor';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------ start and files

async function start() {
  const engine = (async () => {
    const { dotnet } = await import('./_framework/dotnet.js');
    const runtime = await dotnet.create();
    return (await runtime.getAssemblyExports('FsaEditor')).FsaEditor.Api;
  })();
  const text = await (await fetch('definitions.json')).text();
  // The engine hands out typed arrays; the rest of this file wants plain ones.
  api = Object.fromEntries(Object.entries(await engine).map(([name, call]) => [name,
    (...args) => { const out = call(...args); return out instanceof Int32Array || out instanceof Float64Array ? Array.from(out) : out; }]));
  api.LoadDefinitions(new TextEncoder().encode(text));
  const files = JSON.parse(text);
  defs = { actors: {} };
  for (const [name, value] of Object.entries(files)) {
    if (name.startsWith('actors/')) defs.actors[name.slice(7, -5)] = lowerKeys(value);
    else defs[name.slice(0, -5)] = lowerKeys(value);
  }
  const kept = window.fsaDiscStore ? await window.fsaDiscStore.load() : null;
  if (kept && await useDisc(kept)) return;
  askForFiles();
}

function askForFiles(error = '') {
  $('loading').hidden = true;
  $('choose').hidden = false;
  $('error').textContent = error;
  $('curtain').hidden = false;
}

async function useDisc(file) {
  const found = await openDisc(file);
  if (!found) return false;
  const graphics = found.paths.find((p) => /^GC4Sword[^/]*\/data\.arc$/i.test(p));
  if (!graphics) throw new Error('This is not a Four Swords Adventures disc image.');
  api.LoadGraphics(await found.read(graphics));
  disc = Object.assign(found, { file });
  $('curtain').hidden = true;
  $('stagebtn').disabled = false;
  const folder = graphics.replace(/data\.arc$/i, 'Boss');
  $('aboutpath').textContent = `files/${folder}`;
  listStages();
  $('stages').showModal();
  return true;
}

async function useFiles(files) {
  $('error').textContent = '';
  let stageFile = null;
  try {
    for (const file of files) {
      if (await useDisc(file)) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const magic = String.fromCharCode(...bytes.slice(0, 4));
      if (magic !== 'Yaz0' && magic !== 'RARC') {
        throw new Error(`${file.name} is not a disc image this page can read. Use an .iso or .gcm; in Dolphin, right-click the game and choose Convert File.`);
      }
      if (/^data\.arc$/i.test(file.name)) { api.LoadGraphics(bytes); useFiles.graphics = true; } else stageFile = { file, bytes };
    }
    if (!disc && !useFiles.graphics) throw new Error("The editor also needs the game's data.arc, for the pictures. Choose it together with the stage.");
    if (!stageFile) throw new Error('Now choose a stage as well, such as Boss/boss010.arc.');
    if (!mayDrop()) return;
    try {
      openStage(stageFile.file.name.replace(/\.arc$/i, ''), stageFile.bytes);
    } catch (e) { throw new Error(`${stageFile.file.name} is not a stage this editor can open.`); }
    $('curtain').hidden = true;
    $('stagebtn').disabled = false;
    $('stages').close();
  } catch (e) {
    if ($('curtain').hidden) toast(firstLine(e), 9000); else askForFiles(firstLine(e));
  }
}

const stageTitle = (name) => defs.stages[name.toLowerCase()]?.name || (name === 'boss500' ? 'Shadow Battle maps' : name);

function listStages() {
  const groups = new Map();
  const worlds = Object.entries(defs.worlds);
  for (const [, w] of worlds) groups.set(w.name, []);
  groups.set('Other', []);
  // boss991 holds seventeen maps that are on the disc one by one as well.
  for (const path of disc ? disc.paths : []) {
    const name = /\/Boss\/(boss\d{3})\.arc$/i.exec(path)?.[1].toLowerCase();
    if (!name || name === 'boss991') continue;
    const info = defs.stages[name];
    groups.get(defs.worlds[info?.worldid]?.name || 'Other').push({ path, name, unused: info?.assetstate === 'Development' });
  }
  $('stagelist').replaceChildren(...[...groups].filter(([, list]) => list.length).flatMap(([title, list]) => [
    make('h3', { textContent: title }),
    make('div', { className: 'stages' }, ...list.map((s) => make('button', {
      onclick: async () => {
        if (!mayDrop()) return;
        try {
          openStage(s.name, await disc.read(s.path));
          $('stages').close();
        } catch (e) { toast(`${s.name} could not be opened: ${firstLine(e)}`, 9000); }
      },
    }, make('span', { textContent: stageTitle(s.name) }),
    make('small', { textContent: s.name + (s.unused ? ', not in the finished game' : '') })))),
  ]));
  if (!disc) $('stagelist').append(make('p', { className: 'note', textContent: 'No disc image is open. Open one to see its stages, or open a single stage file.' }));
}

const isDirty = () => (S.undo.at(-1) || null) !== S.saved;
const mayDrop = () => !isDirty() || confirm('The open stage has changes you have not saved. Discard them?');

function openStage(name, bytes) {
  api.OpenStage(bytes);
  const [, shadow, cols, rows] = api.StageInfo();
  Object.assign(S, { name, shadow: !!shadow, cols, rows, room: -1, screen: 0, level: 0, single: false, undo: [], redo: [], saved: null, picked: -1, placing: null, aim: null });
  thumbs.clear();
  infos.clear();
  touched.clear();
  tilesets.clear();
  $('save').disabled = $('play').disabled = false;
  const cells = api.GetCells(false), p = api.GetProperties(false, 0);
  let at = S.shadow ? cells.findIndex((r) => r >= 0) : p[1] * cols + p[0];
  if (!(cells[at] >= 0)) at = cells.findIndex((r) => r >= 0);
  const rooms = api.GetRooms();
  S.cell = at >= 0 ? { x: at % cols, y: (at / cols) | 0 } : { x: 0, y: 0 };
  openRoom(rooms.includes(cells[at]) ? cells[at] : rooms[0] ?? -1);
}

function save() {
  try {
    const bytes = api.SaveStage();
    download(new Blob([bytes], { type: 'application/octet-stream' }), `${S.name}.arc`);
    S.saved = S.undo.at(-1) || null;
    showTitle();
    toast(`${S.name}.arc saved. Play tests it here; "About" explains how to use it in Dolphin.`, 7000);
  } catch (e) { toast(`Saving failed: ${firstLine(e)}`, 9000); }
}

function download(blob, name) {
  const a = make('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// ------------------------------------------------------------ changes, undo

const mapState = () => {
  const one = (single) => {
    const cells = api.GetCells(single);
    const rooms = S.shadow ? [...new Set(cells.filter((r) => r >= 0))] : [0];
    return { cells, props: rooms.map((r) => [r, api.GetProperties(single, r)]) };
  };
  return [one(false), one(true)];
};
const roomState = (room) => (api.GetRooms().includes(room)
  ? { tiles: Array.from({ length: 16 }, (_, l) => api.GetTiles(room, l)), actors: api.GetActors(room) } : null);

function put({ kind, room, layer }, value) {
  if (kind === 'tiles') touched.add(`${room}/${layer & 7}`);
  if (kind === 'map') { thumbs.clear(); tilesets.clear(); } else { infos.delete(room); for (let n = 0; n < 8; n++) thumbs.delete(`${room}/${n}`); }
  if (kind === 'tiles') api.SetTiles(room, layer, value);
  if (kind === 'actors') api.SetActors(room, value);
  if (kind === 'map') {
    for (const single of S.shadow ? [false] : [false, true]) {
      const { cells, props } = value[+single];
      cells.forEach((r, i) => api.SetCell(single, i % S.cols, (i / S.cols) | 0, r));
      for (const [r, p] of props) api.SetProperties(single, r, p);
    }
  }
  if (kind === 'room') {
    if (!value) { api.RemoveRoom(room); return; }
    api.AddRoom(room);
    value.tiles.forEach((t, l) => api.SetTiles(room, l, t));
    api.SetActors(room, value.actors);
  }
}

/** Applies the steps (after is the new state) and makes them one undo entry. */
function change(steps) {
  steps = steps.filter((s) => !same(s.before, s.after));
  if (!steps.length) return;
  for (const s of steps) put(s, s.after);
  S.undo.push(steps);
  S.redo = [];
  if (S.undo.length > 500) S.undo.shift();
  refresh();
}
function changeMap(edit) {
  const before = mapState(), after = structuredClone(before);
  edit(after[+S.single], after);
  change([{ kind: 'map', before, after }]);
}
function step(from, to, side) {
  const steps = from.pop();
  if (!steps) return;
  const list = side === 'before' ? [...steps].reverse() : steps;
  for (const s of list) put(s, s[side]);
  to.push(steps);
  const where = steps.find((s) => s.kind === 'tiles' || s.kind === 'actors');
  const rooms = api.GetRooms();
  if (where && where.room !== S.room) openRoom(where.room);
  else if (!rooms.includes(S.room)) openRoom(rooms[0] ?? -1);
  refresh();
  const tiles = steps.find((s) => s.kind === 'tiles'), n = tiles ? tiles.layer & 7 : S.screen;
  if (S.room >= 0) setScreen(infoOf(S.room).screens[n].used ? n : 0);
}
const undo = () => { if (!stroke) step(S.undo, S.redo, 'before'); };
const redo = () => { if (!stroke) step(S.redo, S.undo, 'after'); };

function refresh() {
  if (S.room >= 0) readActors();
  if (S.room >= 0) showScreens();
  showTitle();
  showPanels();
  drawSoon();
}

function showTitle() {
  $('stagename').textContent = S.name ? `${stageTitle(S.name)}${isDirty() ? ' (not saved)' : ''}` : '';
  $('undo').disabled = !S.undo.length;
  $('redo').disabled = !S.redo.length;
}

// ------------------------------------------------------------------ pictures

const roomCtx = $('room').getContext('2d');
const tilesets = new Map(), thumbs = new Map();

function picture(bytes, w, h) {
  const c = make('canvas', { width: w, height: h });
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.length), w, h), 0, 0);
  return c;
}
/** The tiles of a room's tileset, as the TV or the GBA screens draw them. */
function tilesetOf(room, gba) {
  const key = `${api.GetProperties(false, room)[4]}/${gba}`;
  if (!tilesets.has(key)) tilesets.set(key, picture(api.RenderTileset(room, gba), 256, 1024));
  return tilesets.get(key);
}
function drawTile(ctx, set, tile, x, y) {
  ctx.drawImage(set, (tile & 15) * TILE, (tile >> 4) * TILE, TILE, TILE, x, y, TILE, TILE);
}

let drawTimer = 0;
function drawSoon() {
  drawOver();
  if (!drawTimer) drawTimer = setTimeout(draw, 30);
}
function draw() {
  clearTimeout(drawTimer);
  drawTimer = 0;
  if (stroke) return;
  roomCtx.clearRect(0, 0, ROOM, ROOM);
  if (S.room < 0) return;
  let options = 0;
  for (const box of document.querySelectorAll('[data-show]')) if (box.checked) options |= +box.dataset.show;
  try {
    roomCtx.drawImage(picture(api.RenderRoom(S.room, S.screen, options, 0), ROOM, ROOM), 0, 0);
  } catch (e) { toast(`This room could not be drawn: ${firstLine(e)}`, 9000); }
}

/** A small picture of one screen of a room; of a GBA screen, the part in use. */
function thumb(room, screen = 0) {
  const key = `${room}/${screen}`;
  if (thumbs.has(key)) return thumbs.get(key);
  const set = tilesetOf(room, screen > 0), ground = api.GetTiles(room, screen), above = api.GetTiles(room, screen + 8);
  const box = screen ? infoOf(room).screens[screen].box : { x: 0, y: 0, w: SIDE, h: TV_ROWS };
  const big = make('canvas', { width: box.w * TILE, height: box.h * TILE }), ctx = big.getContext('2d');
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const i = (box.y + y) * SIDE + box.x + x;
      drawTile(ctx, set, ground[i], x * TILE, y * TILE);
      if (above[i]) drawTile(ctx, set, above[i], x * TILE, y * TILE);
    }
  }
  const small = make('canvas', { width: 128, height: 96 }), sctx = small.getContext('2d'), k = Math.min(128 / big.width, 96 / big.height);
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(big, (128 - big.width * k) / 2, (96 - big.height * k) / 2, big.width * k, big.height * k);
  thumbs.set(key, small);
  return small;
}
/** A copy to put in the page: one canvas can only be in one place. */
function thumbCopy(room, screen) {
  const c = make('canvas', { width: 128, height: 96 });
  c.getContext('2d').drawImage(thumb(room, screen), 0, 0);
  return c;
}

// ------------------------------------------- GBA screens and the ways between

const infos = new Map();
const touched = new Set(); // the screens changed since the stage was opened
const screenName = (n) => (n ? `GBA ${n}` : 'TV');

function actorsOf(room) {
  const list = api.GetActors(room), out = [];
  for (let i = 0; i < list.length; i += 5) out.push({ id: list[i], layer: list[i + 1], x: list[i + 2], y: list[i + 3], v: list[i + 4] });
  return out;
}
/** {links: [{i, a, to, x, y, twoWay}], screens: [{used, actors, into, box}]} of a room. */
function infoOf(room) {
  if (infos.has(room)) return infos.get(room);
  const actors = actorsOf(room);
  const links = actors.flatMap((a, i) => { const t = target(a); return t ? [{ i, a, ...t }] : []; });
  const screens = Array.from({ length: 8 }, (_, n) => {
    const ground = api.GetTiles(room, n), above = api.GetTiles(room, n + 8), kinds = new Set();
    let x0 = SIDE, x1 = -1, y0 = SIDE, y1 = -1, count = 0;
    for (let i = 0; i < SIDE * SIDE; i++) {
      if (!ground[i] && !above[i]) continue;
      kinds.add(ground[i] * 1024 + above[i]);
      count++;
      x0 = Math.min(x0, i % SIDE); x1 = Math.max(x1, i % SIDE); y0 = Math.min(y0, i >> 5); y1 = Math.max(y1, i >> 5);
    }
    const into = links.filter((l) => l.to === n && l.a.layer !== n), own = actors.filter((a) => a.layer === n).length;
    const box = x1 < 0 ? { x: 0, y: 0, w: 15, h: 10 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    // Many rooms have GBA screens that nothing uses: one tile or two all over,
    // or a few left in a corner.
    const drawn = kinds.size > 3 || (kinds.size > 1 && count > 40 && count < 640) || (count > 0 && touched.has(`${room}/${n}`));
    return { used: !n || drawn || own > 0 || into.length > 0, actors: own, into, box };
  });
  const info = { links, screens };
  infos.set(room, info);
  return info;
}
const gbaScreens = (room) => infoOf(room).screens.flatMap((s, n) => (n && s.used ? [n] : []));

// Warp kinds in a word; the actor's form has the full names.
const KINDS = [['Stairs', 0, 1, 2, 3], ['Hole', 4, 9, 0x20, 0x24, 0x28], ['Magic circle', 6], ['Fall', 7, 8], ['Whirlpool', 14], ['Water', 15],
  ['Door', 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x23]];
const linkName = (a) => (idText(a.id) === 'WARP' ? KINDS.find(([, ...k]) => k.includes(a.v & 127))?.[0] || 'Warp' : actorName(a.id));
/** In words, how players get to screen n of a room. */
function howIn(room, n) {
  const { into } = infoOf(room).screens[n];
  if (into.length) {
    const from = into.find((l) => !l.a.layer) || into[0];
    return `${linkName(from.a)} from ${from.a.layer ? screenName(from.a.layer) : 'the TV'}`;
  }
  // A screen can go on in the next room, as the Shadow World does.
  for (const single of S.shadow ? [false] : [S.single, !S.single]) {
    const cells = api.GetCells(single), at = cells.indexOf(room), x = at % S.cols;
    if (at < 0) continue;
    for (const [i, ok] of [[at - 1, x > 0], [at + 1, x < S.cols - 1], [at - S.cols, true], [at + S.cols, true]]) {
      const next = cells[i];
      if (ok && next >= 0 && next !== room && api.GetRooms().includes(next) && infoOf(next).screens[n].used) return `Beside ${screenName(n)} of room ${next}`;
    }
  }
  return 'No way in found';
}

/** Opens the other end of a link. back: from where it arrives to where it starts. */
function follow(l, back) {
  const to = back ? { n: l.a.layer, ...spotOf(l.a) } : { n: l.to, x: l.x, y: l.y };
  setScreen(to.n);
  if (back && S.tab === 'actors') pick(l.i);
  showSpot(to.x, to.y);
}
/** Scrolls to a spot (half tiles) and rings it for a moment. */
function showSpot(x, y) {
  const box = $('scroll'), z = scale() * 8, far = (at, from, size) => at < from + 30 || at > from + size - 30;
  if (far(x * z, box.scrollLeft, box.clientWidth)) box.scrollLeft = x * z - box.clientWidth / 2;
  if (far(y * z, box.scrollTop, box.clientHeight)) box.scrollTop = y * z - box.clientHeight / 2;
  clearTimeout(S.flash?.timer);
  S.flash = { x, y, timer: setTimeout(() => { S.flash = null; drawOver(); }, 1800) };
  drawOver();
}

// The marks of the links, and what a click on them does.
let hits = [];
function drawLinks(c, z) {
  hits = [];
  if (S.tab === 'tiles' || !$('links').checked || S.room < 0) return;
  const { links } = infoOf(S.room), spots = new Map();
  c.font = `600 ${11 / z}px system-ui`;
  c.textBaseline = 'middle';
  const pill = (x, y, text, color, hit) => {
    const w = c.measureText(text).width + 12 / z, h = 18 / z, limit = rowsShown() * TILE;
    const left = Math.max(1 / z, Math.min(ROOM - w - 1 / z, x - w / 2)), top = y - 28 / z > 0 ? y - 28 / z : Math.min(limit - h, y + 10 / z);
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(left, top, w, h, 9 / z);
    c.fill();
    c.fillStyle = '#08111d';
    c.fillText(text, left + 6 / z, top + h / 2);
    hits.push({ x: left, y: top, w, h, ...hit });
  };
  for (const l of links) {
    if (l.to === l.a.layer) {
      if (l.a.layer !== S.screen) continue;
      c.strokeStyle = 'rgba(127,224,138,.7)';
      c.lineWidth = 2 / z;
      c.setLineDash([6 / z, 5 / z]);
      c.beginPath(); c.moveTo(spotOf(l.a).x * 8, spotOf(l.a).y * 8); c.lineTo(l.x * 8, l.y * 8); c.stroke();
      c.setLineDash([]);
      continue;
    }
    // Doors are often several warps side by side: one mark for each group.
    for (const back of [false, true]) {
      if ((back ? l.to : l.a.layer) !== S.screen) continue;
      const here = back ? l : spotOf(l.a), there = back ? l.a.layer : l.to;
      const near = [...spots.values()].find((s) => s.back === back && s.there === there && Math.hypot(s.x - here.x, s.y - here.y) < 6);
      if (!near) spots.set(`${back}${l.i}`, { back, there, x: here.x, y: here.y, l });
    }
  }
  for (const s of spots.values()) {
    const x = s.x * 8, y = s.y * 8;
    if (s.back) {
      c.strokeStyle = '#ffb05c';
      c.lineWidth = 2.5 / z;
      c.beginPath(); c.arc(x, y, 7 / z, 0, 7); c.stroke();
      if (S.tab === 'actors') hits.push({ x: x - 9 / z, y: y - 9 / z, w: 18 / z, h: 18 / z, l: s.l, back: true, grip: true });
    }
    pill(x, y, s.back ? `from ${screenName(s.there)}` : `to ${screenName(s.there)}`, s.back ? '#ffb05c' : '#7fe08a', { l: s.l, back: s.back });
  }
}
const hitAt = (at) => hits.find((h) => at.x >= h.x && at.x <= h.x + h.w && at.y >= h.y && at.y <= h.y + h.h);

// Choosing a spot with a click, for a new GBA room or a link's other end.
function startAim(aim) {
  S.aim = aim;
  S.placing = null;
  toast(aim.text, 1e6);
  showStatus();
  drawOver();
}
function stopAim() {
  if (!S.aim) return;
  S.aim = null;
  $('toast').hidden = true;
  showStatus();
  drawOver();
}
function aimLink(i) {
  const room = S.room, a = { ...S.actors[i] };
  startAim({
    text: 'Open the screen it should lead to, then click the spot where players arrive. Escape cancels.',
    done(half) {
      if (S.room !== room || !same(S.actors[i], a)) { toast('The room changed meanwhile. Choose the actor again.'); return; }
      const to = S.screen;
      editActors(() => { S.actors[i].v = aimed(a, to, half.x, half.y); });
      showSpot(half.x, half.y);
      toast(`${linkName(a)} now leads to ${screenName(to)}.`, 3000);
    },
  });
}

/** {floor, wall} of a plain GBA room: from a room of the stage seen from above,
 *  else from the TV screens. */
function plainTiles() {
  const common = (screens, want) => {
    const count = new Map();
    for (const [room, n] of screens) {
      for (const t of api.GetTiles(room, n)) if (t && !defs.tileproperties[t]?.interaction && want(t)) count.set(t, (count.get(t) || 0) + 1);
    }
    return [...count].sort((x, y) => y[1] - x[1])[0]?.[0];
  };
  const solid = (t) => defs.tileproperties[t]?.collision === 'Solid', tv = api.GetRooms().map((r) => [r, 0]);
  for (const from of [...models().filter((m) => m.doors[0].twoWay).map((m) => [[m.room, m.n]]), tv]) {
    const floor = common(from, walkable), wall = common(from, solid);
    if (floor && wall) return { floor, wall };
  }
  return { floor: 0, wall: 0 };
}
/** 15 x 10 tiles, what a GBA shows at once, with a wall around them. */
function plainRoom() {
  const { floor, wall } = plainTiles();
  return Array.from({ length: SIDE * SIDE }, (_, i) => {
    const x = i % SIDE, y = i >> 5;
    return x > 14 || y > 9 ? 0 : x && y && x < 14 && y < 9 ? floor : wall;
  });
}
const walkable = (t) => { const p = defs.tileproperties[t] || {}; return (p.collision || 'None') === 'None' && (p.surface || 'None') === 'None'; };

/** The GBA rooms of the stage a new one can be copied from: those with a warp from the TV. */
const models = () => api.GetRooms().flatMap((room) => gbaScreens(room).flatMap((n) => {
  const doors = infoOf(room).screens[n].into.filter((l) => !l.a.layer && idText(l.a.id) === 'WARP');
  doors.sort((a, b) => ((b.a.v & 127) === 0x19) - ((a.a.v & 127) === 0x19));
  return doors.length ? [{ room, n, doors: doors.filter((l) => Math.hypot(l.a.x - doors[0].a.x, l.a.y - doors[0].a.y) <= 8) }] : [];
}));

function askNewGba() {
  const { screens } = infoOf(S.room);
  if (screens.every((s) => s.used)) { toast('All seven GBA screens of this room are in use. Delete one first, or use another room.'); return; }
  let model = null;
  const choose = (m) => {
    model = m;
    for (const b of $('models').children) b.setAttribute('aria-pressed', String(b.model === m));
    $('entrancerow').hidden = !!m;
  };
  const card = (m, picture, text) => Object.assign(make('button', { className: 'shot', onclick: () => choose(m) }, picture, make('span', { textContent: text })), { model: m });
  const plain = make('canvas', { width: 128, height: 96 }), pc = plain.getContext('2d'), set = tilesetOf(S.room, true);
  pc.scale(128 / (15 * TILE), 128 / (15 * TILE));
  plainRoom().forEach((t, i) => { if (t) drawTile(pc, set, t, (i % SIDE) * TILE, (i >> 5) * TILE); });
  $('models').replaceChildren(card(null, plain, 'A plain room'),
    ...models().map((m) => card(m, thumbCopy(m.room, m.n), `Like room ${m.room}, ${screenName(m.n)}`)));
  choose(null);
  $('newgbago').onclick = () => {
    $('newgba').close();
    const room = S.room, entrance = $('entrance').value;
    if (S.screen) setScreen(0);
    startAim({
      text: 'Click the spot on the TV where players go in. Escape cancels.', screen: 0,
      done(half) { if (S.room === room) addGba(model, entrance, half); },
    });
  };
  $('newgba').showModal();
}

function addGba(model, entrance, at) {
  const room = S.room, n = infoOf(room).screens.findIndex((s) => !s.used), before = api.GetActors(room), actors = S.actors.map((a) => ({ ...a }));
  let ground, above = new Array(SIDE * SIDE).fill(0), arrive, dropped = 0;
  if (model) {
    ground = api.GetTiles(model.room, model.n);
    above = api.GetTiles(model.room, model.n + 8);
    const door = model.doors[0], dx = at.x - spotOf(door.a).x, dy = at.y - spotOf(door.a).y, keep = (v, max) => Math.max(0, Math.min(max, v));
    for (const a of actorsOf(model.room).filter((b) => b.layer === model.n)) {
      const t = target(a);
      a.layer = n;
      if (t && t.to === model.n) a.v = aimed(a, n, t.x, t.y);
      // The ways out lead to the new entrance, as far from it as before.
      else if (t && !t.to) a.v = aimed(a, 0, keep(t.x + dx, 63), keep(t.y + dy, 47));
      else if (t) { dropped++; continue; }
      actors.push(a);
    }
    for (const l of model.doors) {
      const a = { ...l.a, x: keep(l.a.x + dx, 63), y: keep(l.a.y + dy, 47) };
      // Open from the start: the switch that opened the original is in its own room.
      a.v = (aimed(a, n, l.x, l.y) & 0x07ffffff) >>> 0;
      actors.push(a);
    }
    arrive = door;
  } else {
    ground = plainRoom();
    const make1 = { up: () => [warp(0x19, 0, at.x, at.y, n, 15, 16)], down: () => [warp(0x1a, 0, at.x, at.y, n, 15, 4)],
      hole: () => [warp(4, 0, at.x, at.y, n, 15, 11), warp(3, n, 15, 4, 0, at.x, Math.min(46, at.y + 5))] }[entrance]();
    actors.push(...make1);
    arrive = target(make1[0]);
  }
  change([
    { kind: 'tiles', room, layer: n, before: api.GetTiles(room, n), after: ground },
    { kind: 'tiles', room, layer: n + 8, before: api.GetTiles(room, n + 8), after: above },
    { kind: 'actors', room, before, after: flat(actors) },
  ]);
  setScreen(n);
  showSpot(arrive.x, arrive.y);
  toast(`${screenName(n)} of room ${room} is ready. The orange ring is where players arrive.${model?.doors.length > 1 ? ` It has ${model.doors.length} entrances on the TV, as far apart as in the original.` : ''}${dropped ? ' Its ways to other GBA screens were left out.' : ''}`, 9000);
}

function deleteGba() {
  const room = S.room, n = S.screen, none = new Array(SIDE * SIDE).fill(0), links = new Set(infoOf(room).links.filter((l) => l.to === n).map((l) => l.i));
  if (!n) return;
  const before = api.GetActors(room), after = flat(S.actors.filter((a, i) => a.layer !== n && !links.has(i)));
  change([n, n + 8].map((layer) => ({ kind: 'tiles', room, layer, before: api.GetTiles(room, layer), after: none })).concat({ kind: 'actors', room, before, after }));
  setScreen(0);
  toast(`${screenName(n)} of room ${room} and the ways into it are deleted. Undo brings them back.`);
}

// -------------------------------------------------------------- playing it

const inGame = () => !$('game').hidden;
/** The cell to start in, on the map one player uses if the room is there. */
function startCell() {
  for (const single of [true, false]) {
    const cells = api.GetCells(single);
    if (S.cell && single === S.single && cells[S.cell.y * S.cols + S.cell.x] === S.room) return { single, ...S.cell };
    const at = cells.indexOf(S.room);
    if (at >= 0) return { single, x: at % S.cols, y: (at / S.cols) | 0 };
  }
  const at = api.GetCells(true).indexOf(-1);
  return at < 0 ? null : { single: true, x: at % S.cols, y: (at / S.cols) | 0 };
}
/** The open room's actors for a test of it, or [] to leave them as they are.
 *  Players always start on the TV. To begin in the open GBA room they start on
 *  a hole that leads there, in a corner away from the room's own ways. */
function startActors() {
  const isStart = (a) => idText(a.id) === 'PLAS', { links, screens } = infoOf(S.room);
  if (!S.screen && S.actors.some((a) => isStart(a) && !a.layer)) return [];
  const free = (n, rows) => {
    const ground = api.GetTiles(S.room, n), spots = [];
    for (let ty = 1; ty < rows - 1; ty++) {
      for (let tx = 1; tx < SIDE - 1; tx++) if (ground[ty * SIDE + tx] && walkable(ground[ty * SIDE + tx])) spots.push({ x: tx * 2 + 1, y: ty * 2 + 1 });
    }
    return spots;
  };
  const nearest = (spots, x, y) => spots.reduce((a, b) => (a && Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b), null);
  // Where things on the TV send players, or players arrive.
  const busy = links.flatMap((l) => [...(l.a.layer ? [] : [spotOf(l.a)]), ...(l.to ? [] : [l])]), room = free(0, TV_ROWS);
  const calm = (p) => Math.min(99, ...busy.map((b) => Math.hypot(b.x - p.x, b.y - p.y)));
  const at = S.screen ? room.reduce((a, b) => (a && calm(a) >= calm(b) ? a : b), null) : nearest(room.filter((p) => calm(p) > 4), 32, 24) || room[0];
  if (!at) return [];
  const actors = [...S.actors.filter((a) => !isStart(a)), ...[0, 1, 2, 3].map((color) => ({ id: idNumber('PLAS'), layer: 0, x: at.x, y: at.y, v: color }))];
  if (S.screen) {
    const { into, box } = screens[S.screen];
    const to = into.find((l) => !l.a.layer) || into[0] || nearest(free(S.screen, SIDE), box.x * 2 + box.w, box.y * 2 + box.h) || { x: 16, y: 16 };
    // The four Links stand in a row around the spot; the hole only takes the first.
    for (let d = -5; d < 6; d++) actors.push(warp(4, 0, Math.max(1, Math.min(63, at.x + d)), at.y, S.screen, to.x, to.y));
  }
  return flat(actors);
}
function play(fromStart) {
  if (!disc) { toast('To play here, open your disc image first (Stages, then Open a file). A stage file alone is not enough.', 9000); return; }
  const folder = disc.paths.find((p) => /\/Boss\/boss010\.arc$/i.test(p))?.replace(/boss010\.arc$/i, '');
  const own = api.StageInfo()[0], { index, jump } = S.shadow ? { index: own, jump: null } : slotOf(own);
  const number3 = String(index).padStart(3, '0');
  let spot = null, actors = [];
  if (!S.shadow) {
    const p = api.GetProperties(true, 0);
    spot = fromStart ? { single: true, x: p[0], y: p[1], room: api.GetCells(true)[p[1] * S.cols + p[0]] } : S.room >= 0 && startCell();
    if (!spot) { toast('This room cannot be played: the map has no free cell for it.'); return; }
    if (fromStart && !(spot.room >= 0)) { toast('The single-player map has no room where players start.'); return; }
    spot.room ??= S.room;
    if (!fromStart) actors = startActors();
  }
  try {
    const bytes = api.PlayCopy(index, spot?.single ?? true, spot?.x ?? 0, spot?.y ?? 0, spot?.room ?? 0, actors);
    showGame({ disc: disc.file, path: `${folder}boss${number3}.arc`, bytes, jump });
  } catch (e) { toast(`The stage could not be started: ${firstLine(e)}`, 9000); return; }
  $('gametitle').textContent = S.shadow ? 'Choose Shadow Battle in the game\'s menu. It needs two players.' : `${stageTitle(S.name)}, room ${spot.room}${!fromStart && S.screen ? `, ${screenName(S.screen)}` : ''}`;
  $('gamehere').textContent = S.room >= 0 ? `Restart in room ${S.room}${S.screen ? `, ${screenName(S.screen)}` : ''}` : 'Restart';
  $('gamehere').hidden = $('gamestart').hidden = S.shadow;
  $('toast').hidden = true;
  $('game').hidden = false;
}
function stopGame() {
  closeGame();
  $('game').hidden = true;
  $('play').focus();
}

// The layer above the picture: grid, what the TV does not show, actor marks,
// the tile under the pointer.
const over = $('over'), overCtx = over.getContext('2d');
let hover = null;
// A screen is stored with 32 rows; the TV shows the first 24 of them.
const rowsShown = () => (S.screen ? SIDE : TV_ROWS);
function scale() {
  if (S.zoom) return S.zoom;
  const box = $('scroll'), part = S.view || { w: SIDE, h: rowsShown() };
  return Math.max(0.5, Math.min(4, (box.clientWidth - 24) / (part.w * TILE), (box.clientHeight - 24) / (part.h * TILE)));
}
/** "Fit" shows the part of a GBA screen in use, and a tile around it. */
function fitView() {
  S.view = null;
  if (S.screen && S.room >= 0) {
    const b = infoOf(S.room).screens[S.screen].box, x = Math.max(0, b.x - 1), y = Math.max(0, b.y - 1);
    S.view = { x, y, w: Math.max(17, Math.min(SIDE, b.x + b.w + 1) - x), h: Math.max(12, Math.min(SIDE, b.y + b.h + 1) - y) };
  }
  drawOver();
  if (S.zoom) return;
  $('scroll').scrollLeft = (S.view?.x || 0) * TILE * scale();
  $('scroll').scrollTop = (S.view?.y || 0) * TILE * scale();
}
function drawOver() {
  const z = scale(), dpr = window.devicePixelRatio || 1, px = ROOM * z;
  $('sheet').style.width = `${px}px`;
  $('sheet').style.height = `${px * rowsShown() / SIDE}px`;
  for (const canvas of $('sheet').children) canvas.style.width = canvas.style.height = `${px}px`;
  $('sheet').hidden = S.room < 0;
  if (over.width !== Math.round(px * dpr)) over.width = over.height = Math.round(px * dpr);
  const c = overCtx;
  c.setTransform(z * dpr, 0, 0, z * dpr, 0, 0);
  c.clearRect(0, 0, ROOM, ROOM);
  if (S.room < 0) return;
  if (S.grid) {
    c.strokeStyle = 'rgba(255,255,255,.22)';
    c.lineWidth = 1 / z;
    c.beginPath();
    for (let i = 1; i < SIDE; i++) { c.moveTo(i * TILE, 0); c.lineTo(i * TILE, ROOM); c.moveTo(0, i * TILE); c.lineTo(ROOM, i * TILE); }
    c.stroke();
  }
  if (S.tab === 'actors') {
    c.font = `600 ${10 / z}px ui-monospace, monospace`;
    c.textBaseline = 'middle';
    S.actors.forEach((a, i) => {
      if (a.layer !== S.screen || i === S.picked) return;
      mark(c, a, z, '#6fb2ff', false);
    });
    const a = S.actors[S.picked];
    if (a && a.layer === S.screen) mark(c, a, z, '#ffd257', true);
    if (S.placing && hover) mark(c, { ...S.placing, ...hover.half }, z, '#7fe08a', true);
  }
  drawLinks(c, z);
  for (const [spot, color] of [[S.flash, '#fff'], [S.aim && hover && (S.aim.screen ?? S.screen) === S.screen && hover.half, '#ffb05c']]) {
    if (!spot) continue;
    c.strokeStyle = color;
    c.lineWidth = 3 / z;
    c.beginPath(); c.arc(spot.x * 8, spot.y * 8, 13 / z, 0, 7); c.stroke();
  }
  if (S.tab === 'tiles' && hover && !S.hand && !S.aim) {
    const box = region || (S.tool === 'copy' || S.tool === 'fill'
      ? { x: hover.tx, y: hover.ty, w: 1, h: 1 } : { x: hover.tx, y: hover.ty, w: S.tool === 'erase' ? 1 : S.brush.w, h: S.tool === 'erase' ? 1 : S.brush.h });
    if (S.tool === 'paint' && !region && !stroke) {
      c.globalAlpha = .75;
      const set = tilesetOf(S.room, S.screen > 0);
      S.brush.tiles.forEach((t, i) => drawTile(c, set, t, (box.x + i % box.w) * TILE, (box.y + ((i / box.w) | 0)) * TILE));
      c.globalAlpha = 1;
    }
    c.strokeStyle = region ? '#7fe08a' : '#ffd257';
    c.lineWidth = 2 / z;
    c.strokeRect(box.x * TILE, box.y * TILE, box.w * TILE, box.h * TILE);
  }
}
function mark(c, a, z, color, strong) {
  const x = a.x * 8, y = a.y * 8, r = (strong ? 7 : 5) / z;
  c.strokeStyle = '#000';
  c.lineWidth = 4 / z;
  c.strokeRect(x - r, y - r, r * 2, r * 2);
  c.strokeStyle = color;
  c.lineWidth = 2 / z;
  c.strokeRect(x - r, y - r, r * 2, r * 2);
  if (strong || z >= 1.4) {
    const label = idText(a.id), w = c.measureText(label).width + 6 / z;
    const left = x + r + 2 / z + w > ROOM ? x - r - 2 / z - w : x + r + 2 / z, top = Math.max(0, y - 7 / z);
    c.fillStyle = 'rgba(0,0,0,.72)';
    c.fillRect(left, top, w, 14 / z);
    c.fillStyle = color;
    c.fillText(label, left + 3 / z, top + 7 / z);
  }
}

// ------------------------------------------------------------------ the room

const layerIndex = () => S.screen + S.level;

function openRoom(room) {
  if (room !== S.room) stopAim();
  S.room = room;
  S.picked = -1;
  S.placing = null;
  if (room >= 0) {
    readActors();
    if (!infoOf(room).screens[S.screen].used) S.screen = 0;
    const cells = api.GetCells(S.single), here = S.cell ? cells[S.cell.y * S.cols + S.cell.x] : -1;
    if (here !== room) {
      const at = cells.indexOf(room);
      if (at >= 0) S.cell = { x: at % S.cols, y: (at / S.cols) | 0 };
    }
  }
  showScreens();
  showTitle();
  showPanels();
  fitView();
  drawSoon();
}

function readActors() {
  const old = S.actors[S.picked];
  S.actors = actorsOf(S.room);
  S.picked = old ? S.actors.findIndex((a) => same(a, old)) : -1;
}

/** The strip under the room: the TV and the GBA screens in use. */
function showScreens() {
  const list = S.room < 0 ? [] : [0, ...new Set([...gbaScreens(S.room), ...(S.screen ? [S.screen] : [])])].sort((a, b) => a - b);
  $('screens').replaceChildren(...list.map((n) => {
    const empty = !infoOf(S.room).screens[n].used;
    const b = make('button', { className: 'shot', title: n ? `${screenName(n)}: ${empty ? 'empty' : howIn(S.room, n)} (key ${n})` : 'The TV screen (key 0)', onclick: () => setScreen(n) },
      thumbCopy(S.room, n), make('span', { textContent: screenName(n) + (empty ? ' (empty)' : '') }));
    b.dataset.screen = n;
    b.setAttribute('aria-pressed', String(n === S.screen));
    return b;
  }));
  $('gbanew').hidden = S.room < 0;
  $('gbadel').hidden = !S.screen;
  $('gbadel').textContent = `Delete ${screenName(S.screen)}`;
  press('level', 'level', S.level);
}

function setScreen(n) { S.screen = n; S.picked = -1; showScreens(); showPanels(); fitView(); drawSoon(); $('screens').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
function setLevel(n) { S.level = n; press('level', 'level', n); showPanels(); drawSoon(); }
function setZoom(d) {
  const steps = [0.5, 1, 1.5, 2, 3, 4], now = scale();
  S.zoom = !d ? 0 : d > 0 ? steps.find((s) => s > now + .01) || 4 : steps.findLast((s) => s < now - .01) || 0.5;
  if (d) drawOver(); else fitView();
}
function setHand(on) { S.hand = on; $('hand').setAttribute('aria-pressed', String(on)); over.style.cursor = on ? 'grab' : ''; drawOver(); }

// ------------------------------------------------------- pointer on the room

let stroke = null, region = null, drag = null, pan = null;

function spot(e) {
  const r = over.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * ROOM, y = (e.clientY - r.top) / r.height * ROOM;
  const clamp = (v, max) => Math.max(0, Math.min(max, v));
  return {
    x, y, tx: clamp(Math.floor(x / TILE), SIDE - 1), ty: clamp(Math.floor(y / TILE), rowsShown() - 1),
    half: { x: clamp(Math.round(x / 8), 63), y: clamp(Math.round(y / 8), rowsShown() * 2 - 1) },
  };
}
const boxOf = (a, b) => ({ x: Math.min(a.tx, b.tx), y: Math.min(a.ty, b.ty), w: Math.abs(a.tx - b.tx) + 1, h: Math.abs(a.ty - b.ty) + 1 });

function paintTile(x, y, tile) {
  if (x < 0 || y < 0 || x >= SIDE || y >= SIDE || stroke.tiles[y * SIDE + x] === tile) return;
  stroke.tiles[y * SIDE + x] = tile;
  // At once on screen; the engine draws the whole room when the stroke ends.
  const set = tilesetOf(S.room, S.screen > 0), i = y * SIDE + x;
  const ground = S.level ? stroke.other[i] : tile, above = S.level ? tile : stroke.other[i];
  roomCtx.clearRect(x * TILE, y * TILE, TILE, TILE);
  drawTile(roomCtx, set, ground, x * TILE, y * TILE);
  if (above) drawTile(roomCtx, set, above, x * TILE, y * TILE);
}
function paintAt(tx, ty) {
  const { w, h, tiles } = S.tool === 'erase' ? { w: 1, h: 1, tiles: [0] } : S.brush;
  // A brush of several tiles repeats in step with where the stroke began.
  const bx = stroke.at.tx + Math.floor((tx - stroke.at.tx) / w) * w, by = stroke.at.ty + Math.floor((ty - stroke.at.ty) / h) * h;
  tiles.forEach((t, i) => paintTile(bx + i % w, by + ((i / w) | 0), t));
}
function fill(at) {
  const tiles = stroke.tiles, from = tiles[at.ty * SIDE + at.tx], { w, h } = S.brush, seen = new Set(), todo = [[at.tx, at.ty]];
  while (todo.length) {
    const [x, y] = todo.pop(), i = y * SIDE + x;
    if (x < 0 || y < 0 || x >= SIDE || y >= rowsShown() || seen.has(i) || tiles[i] !== from) continue;
    seen.add(i);
    todo.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  for (const i of seen) {
    const x = i % SIDE, y = (i / SIDE) | 0;
    paintTile(x, y, S.brush.tiles[(((y - at.ty) % h + h) % h) * w + ((x - at.tx) % w + w) % w]);
  }
}
function endStroke() {
  const { before, tiles, layer } = stroke;
  stroke = null;
  change([{ kind: 'tiles', room: S.room, layer, before, after: tiles }]);
  draw();
}

over.addEventListener('pointerdown', (e) => {
  if (S.room < 0) return;
  const at = spot(e);
  hover = at;
  e.preventDefault();
  over.setPointerCapture(e.pointerId);
  if (S.hand || e.button === 1) {
    pan = { x: e.clientX, y: e.clientY, left: $('scroll').scrollLeft, top: $('scroll').scrollTop };
  } else if (S.aim) {
    if (e.button) return;
    if ((S.aim.screen ?? S.screen) !== S.screen) { setScreen(S.aim.screen); return; }
    const { done } = S.aim;
    stopAim();
    done(at.half);
    return;
  } else if (S.tab === 'tiles') {
    if (e.button === 2 || S.tool === 'copy') region = { from: at, ...boxOf(at, at) };
    else {
      const layer = layerIndex(), before = api.GetTiles(S.room, layer);
      stroke = { at, last: at, layer, before, tiles: [...before], other: api.GetTiles(S.room, S.level ? S.screen : S.screen + 8) };
      if (S.tool === 'fill') { fill(at); endStroke(); } else paintAt(at.tx, at.ty);
    }
  } else if (!e.button && !S.placing && hitAt(at)) {
    const h = hitAt(at);
    if (h.grip) drag = { from: at, link: h.l, start: { ...S.actors[h.l.i] }, before: api.GetActors(S.room) };
    else follow(h.l, h.back);
    return;
  } else if (S.tab === 'actors' && e.button === 0) {
    if (S.placing) { addActor({ ...S.placing, layer: S.screen, ...at.half }); if (!e.shiftKey) S.placing = null; $('toast').hidden = true; showStatus(); return; }
    let best = -1, near = 14 / Math.min(1, scale());
    S.actors.forEach((a, i) => {
      const d = a.layer === S.screen ? Math.hypot(a.x * 8 - at.x, a.y * 8 - at.y) : 1e9;
      if (d < near || (d === near && i === S.picked)) { near = d; best = i; }
    });
    pick(best);
    if (best >= 0) drag = { from: at, start: { ...S.actors[best] }, before: api.GetActors(S.room) };
  }
  drawOver();
});
over.addEventListener('pointermove', (e) => {
  if (S.room < 0) return;
  const at = spot(e);
  hover = at;
  if (pan) {
    $('scroll').scrollLeft = pan.left + pan.x - e.clientX;
    $('scroll').scrollTop = pan.top + pan.y - e.clientY;
    return;
  }
  if (region) region = { from: region.from, ...boxOf(region.from, at) };
  if (stroke) {
    const { last } = stroke, n = Math.max(Math.abs(at.tx - last.tx), Math.abs(at.ty - last.ty));
    for (let i = 1; i <= n; i++) paintAt(Math.round(last.tx + (at.tx - last.tx) * i / n), Math.round(last.ty + (at.ty - last.ty) * i / n));
    stroke.last = at;
  }
  if (drag?.link) {
    const { link: l, start } = drag, move = (v, d) => Math.max(0, Math.min(63, v + Math.round(d / 8)));
    S.flash = { x: move(l.x, at.x - drag.from.x), y: move(l.y, at.y - drag.from.y) };
    S.actors[l.i].v = aimed(start, l.to, S.flash.x, S.flash.y);
  } else if (drag) {
    const a = S.actors[S.picked], clamp = (v) => Math.max(0, Math.min(63, v));
    a.x = clamp(drag.start.x + Math.round((at.x - drag.from.x) / 8));
    a.y = clamp(drag.start.y + Math.round((at.y - drag.from.y) / 8));
  }
  over.style.cursor = S.hand ? 'grab' : !S.aim && !S.placing && !drag && hitAt(at) ? 'pointer' : '';
  showStatus();
  drawOver();
});
function release() {
  if (stroke) endStroke();
  if (region) {
    const tiles = api.GetTiles(S.room, layerIndex()), { x, y, w, h } = region;
    region = null;
    setBrush({ w, h, tiles: Array.from({ length: w * h }, (_, i) => tiles[(y + ((i / w) | 0)) * SIDE + x + i % w]) });
    if (S.tool === 'copy' || S.tool === 'erase') setTool('paint');
  }
  if (drag) { const { before, link } = drag; drag = null; if (link) S.flash = null; commitActors(before); }
  pan = null;
  drawOver();
}
over.addEventListener('pointerup', release);
over.addEventListener('pointercancel', release);
over.addEventListener('pointerleave', () => { if (!stroke && !region) { hover = null; drawOver(); } });
over.addEventListener('contextmenu', (e) => e.preventDefault());
$('scroll').addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); setZoom(e.deltaY < 0 ? 1 : -1); } }, { passive: false });

const tileName = (t) => defs.tileproperties[t]?.name || 'no name known';
const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
function showStatus() {
  let text = '';
  if (S.placing) text = `Click in the room to place ${actorName(S.placing.id)}. Shift keeps placing, Escape stops.`;
  else if (S.aim) text = S.aim.text;
  else if (hover && S.room >= 0) {
    const h = S.tab !== 'tiles' && hitAt(hover);
    if (h) text = h.grip ? 'Drag to move the spot where players arrive.' : `${linkName(h.l.a)}, ${screenName(h.l.a.layer)} to ${screenName(h.l.to)}${h.l.twoWay ? ' and back' : ''}. Click to see the other end.`;
    else if (S.tab === 'actors') text = `x ${hover.half.x}, y ${hover.half.y}`;
    else {
      const t = (stroke ? stroke.tiles : api.GetTiles(S.room, layerIndex()))[hover.ty * SIDE + hover.tx];
      text = `Column ${hover.tx}, row ${hover.ty}: tile ${hex(t, 3)}, ${tileName(t)}`;
    }
  }
  $('status').textContent = text;
}

// -------------------------------------------------------------------- panels

function showPanels() {
  for (const name of ['map', 'tiles', 'actors']) $(`tab-${name}`).hidden = name !== S.tab;
  press('tabs', 'tab', S.tab);
  if (!S.name) return;
  if (S.tab === 'map') showMap();
  if (S.tab === 'tiles' && S.room >= 0) showTiles();
  if (S.tab === 'actors' && S.room >= 0) showActors();
  showStatus();
}
function setTab(name) { S.tab = name; if (name !== 'actors') S.placing = null; showPanels(); drawSoon(); }

// Map
function showMap() {
  $('mode').hidden = S.shadow;
  press('mode', 'single', +S.single);
  const canvas = $('map'), dpr = window.devicePixelRatio || 1, width = canvas.clientWidth || 360;
  const cw = width / S.cols, ch = cw * .75, cells = api.GetCells(S.single), rooms = api.GetRooms(), p = api.GetProperties(S.single, S.room);
  canvas.style.height = `${ch * S.rows}px`;
  canvas.width = width * dpr;
  canvas.height = ch * S.rows * dpr;
  const c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  c.fillStyle = '#0b0d12';
  c.fillRect(0, 0, width, ch * S.rows);
  c.font = '600 10px system-ui';
  cells.forEach((room, i) => {
    const x = (i % S.cols) * cw, y = ((i / S.cols) | 0) * ch;
    c.strokeStyle = 'rgba(255,255,255,.1)';
    c.strokeRect(x + .5, y + .5, cw - 1, ch - 1);
    if (room < 0) return;
    if (rooms.includes(room)) c.drawImage(thumb(room), x + 1, y + 1, cw - 2, ch - 2);
    c.fillStyle = 'rgba(0,0,0,.65)';
    c.fillRect(x + 1, y + 1, 8 + 6 * String(room).length, 13);
    c.fillStyle = rooms.includes(room) ? '#fff' : '#ff9c8f';
    c.fillText(room, x + 4, y + 11);
  });
  // How many GBA rooms each room has.
  cells.forEach((room, i) => {
    const n = rooms.includes(room) ? gbaScreens(room).length : 0;
    if (!n) return;
    const x = (i % S.cols + 1) * cw - 14, y = (((i / S.cols) | 0) + 1) * ch - 14;
    c.fillStyle = '#c9a7ff';
    c.fillRect(x, y, 13, 13);
    c.fillStyle = '#160d24';
    c.fillText(n, x + 3.5, y + 10);
  });
  const frame = (x, y, color, inset) => { c.strokeStyle = color; c.lineWidth = 2; c.strokeRect(x * cw + inset, y * ch + inset, cw - 2 * inset, ch - 2 * inset); };
  if (!S.shadow) frame(p[0], p[1], '#7fe08a', 3);
  if (S.cell) frame(S.cell.x, S.cell.y, '#ffd257', 1);

  const here = S.cell ? cells[S.cell.y * S.cols + S.cell.x] : -1;
  const option = (r, text) => make('option', { value: r, textContent: text });
  $('cell').replaceChildren(option(-1, 'None'), ...rooms.map((r) => option(r, `Room ${r}`)));
  if (here >= 0 && !rooms.includes(here)) $('cell').append(option(here, `Room ${here} (missing)`));
  $('cell').value = here;
  $('start').hidden = S.shadow;
  const isStart = S.cell && p[0] === S.cell.x && p[1] === S.cell.y;
  $('start').disabled = !!isStart;
  $('start').textContent = isStart ? 'Players start here' : 'Start here';
  $('roomlist').replaceChildren(...rooms.map((r) => option(r, `Room ${r}${cells.includes(r) ? '' : ' (not on this map)'}`)));
  $('roomlist').value = S.room;
  for (const b of ['roomcopy', 'roomdel']) $(b).disabled = S.room < 0;

  const all = rooms.flatMap((r) => gbaScreens(r).map((n) => [r, n]));
  $('gbahead').textContent = `GBA rooms in this stage (${all.length})`;
  $('gbanote').textContent = all.length ? 'The purple numbers on the map count them for each room.' : 'This stage has none yet. "New GBA room" under the room adds one.';
  $('gbalist').replaceChildren(...all.map(([r, n]) => {
    const b = make('button', { className: 'shot', onclick: () => { S.screen = n; if (r === S.room) setScreen(n); else openRoom(r); } },
      thumbCopy(r, n), make('span', { textContent: `Room ${r}, ${screenName(n)}` }), make('small', { textContent: howIn(r, n) }));
    b.setAttribute('aria-pressed', String(r === S.room && n === S.screen));
    return b;
  }));

  $('propshead').textContent = S.shadow ? `Properties of room ${S.room}` : 'Map properties';
  const choices = (o) => Object.entries(o).map(([k, v]) => [+k, `${k}: ${v.name || v}`]);
  const yesNo = [[0, 'No'], [1, 'Yes']];
  const rows = [
    // The limits are what the game's own parser reads (fn_802D3D48).
    [4, 'Tileset', choices(defs.tilesets)], [2, 'Music', choices(defs.songs)], [5, 'Sprite set', 39], [6, 'Overlay picture', 19],
    [8, 'Keep Tingle out', yesNo], [3, 'Show the E3 banner', yesNo], [7, 'Unknown value', 9],
  ];
  $('props').replaceChildren(...rows.flatMap(([i, label, list]) => {
    const set = (v) => {
      if (i === 4 && !defs.tilesets[v]) return;
      changeMap((m) => { const entry = m.props.find(([r]) => !S.shadow || r === S.room); if (entry) entry[1][i] = v; });
    };
    return field(label, '', Array.isArray(list) ? chooser(list, p[i], set) : number(p[i], 0, list, set));
  }));
}
let fieldCount = 0;
function field(label, help, control) {
  const id = `f${fieldCount++}`;
  if (control.matches('input, select')) control.id = id;
  const out = [make('label', { htmlFor: id, textContent: label }), control];
  if (help) out.push(make('small', { textContent: help }));
  return out;
}
function number(value, min, max, set) {
  const input = make('input', { type: 'number', value, min, max });
  input.onchange = () => {
    const v = Math.round(+input.value);
    if (input.value === '' || !Number.isFinite(v) || v < min || v > max) { input.value = value; toast(`Use a number from ${min} to ${max}.`); } else set(v);
  };
  return input;
}
function chooser(list, value, set) {
  const s = make('select', {}, ...list.map(([v, t]) => make('option', { value: v, textContent: t })));
  if (!list.some(([v]) => v === value)) s.append(make('option', { value, textContent: `${value}: unknown` }));
  s.value = value;
  s.onchange = () => set(+s.value);
  return s;
}

$('map').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  S.cell = { x: Math.min(S.cols - 1, Math.floor((e.clientX - r.left) / r.width * S.cols)), y: Math.min(S.rows - 1, Math.floor((e.clientY - r.top) / r.height * S.rows)) };
  const room = api.GetCells(S.single)[S.cell.y * S.cols + S.cell.x];
  if (api.GetRooms().includes(room) && room !== S.room) openRoom(room); else showMap();
});
$('cell').onchange = (e) => {
  const room = +e.target.value, { x, y } = S.cell;
  changeMap((m) => { m.cells[y * S.cols + x] = room; });
  if (room >= 0 && room !== S.room) openRoom(room);
};
$('start').onclick = () => changeMap((m) => { m.props[0][1][0] = S.cell.x; m.props[0][1][1] = S.cell.y; });
$('roomlist').onchange = (e) => openRoom(+e.target.value);
function newRoom(content) {
  const rooms = api.GetRooms();
  let room = 0;
  // File names have two digits for the room.
  while (rooms.includes(room)) room++;
  if (room > 99) { toast('A stage holds at most 100 rooms.'); return; }
  const before = mapState(), after = structuredClone(before), { x, y } = S.cell;
  const empty = before[+S.single].cells[y * S.cols + x] < 0;
  if (empty) after[+S.single].cells[y * S.cols + x] = room;
  if (S.shadow) after[0].props = after[0].cells.filter((r) => r >= 0).map((r) => [r, api.GetProperties(false, r)]);
  change([{ kind: 'room', room, before: null, after: content }, { kind: 'map', before, after }]);
  openRoom(room);
  toast(empty ? `Room ${room} is in the chosen cell.` : `Room ${room} is not on the map yet. Choose a cell, then set its room.`);
}
$('roomnew').onclick = () => newRoom({ tiles: Array.from({ length: 16 }, () => new Array(SIDE * SIDE).fill(0)), actors: [] });
$('roomcopy').onclick = () => newRoom(roomState(S.room));
$('roomdel').onclick = () => {
  const room = S.room, before = mapState(), after = structuredClone(before);
  for (const m of after) m.cells = m.cells.map((r) => (r === room ? -1 : r));
  if (S.shadow) for (const m of after) m.props = m.props.filter(([r]) => r !== room);
  const old = roomState(room);
  S.room = -1;
  change([{ kind: 'map', before, after }, { kind: 'room', room, before: old, after: null }]);
  openRoom(api.GetRooms()[0] ?? -1);
  toast(`Room ${room} deleted. Undo brings it back.`);
};

// Tiles
function setBrush(b) { S.brush = b; showTiles(); drawOver(); }
function setTool(t) { S.tool = t; showTiles(); drawOver(); }
let setPick = null;
function showTiles() {
  press('tool', 'tool', S.tool);
  const set = tilesetOf(S.room, S.screen > 0), c = $('tileset').getContext('2d'), { w, h, tiles } = S.brush;
  c.clearRect(0, 0, 256, 1024);
  c.drawImage(set, 0, 0);
  // Outline the brush where it lies in one piece in the tileset.
  const t0 = tiles[0], whole = tiles.every((t, i) => t === t0 + i % w + ((i / w) | 0) * 16);
  const box = setPick || (whole ? { x: t0 & 15, y: t0 >> 4, w, h } : null);
  if (box) { c.strokeStyle = '#ffd257'; c.lineWidth = 2; c.strokeRect(box.x * TILE + 1, box.y * TILE + 1, box.w * TILE - 2, box.h * TILE - 2); }
  const b = $('brush'), bc = b.getContext('2d');
  b.width = b.height = Math.max(w, h) * TILE;
  tiles.forEach((t, i) => drawTile(bc, set, t, (i % w) * TILE, ((i / w) | 0) * TILE));
  const info = defs.tileproperties[t0] || {};
  $('tileinfo').textContent = tiles.length > 1 ? `${w} x ${h} tiles`
    : [`Tile ${hex(t0, 3)}: ${tileName(t0)}`, info.surface && `Surface: ${info.surface}`, info.collision && `Collision: ${info.collision}`,
      info.interaction && `Reacts to: ${info.interaction}`, info.description].filter(Boolean).join('. ');
}
const setSpot = (e) => {
  const r = $('tileset').getBoundingClientRect(), at = (v, max) => Math.max(0, Math.min(max, Math.floor(v)));
  return { tx: at((e.clientX - r.left) / r.width * 16, 15), ty: at((e.clientY - r.top) / r.height * 64, 63) };
};
$('tileset').addEventListener('pointerdown', (e) => {
  if (e.button || S.room < 0) return;
  const from = setSpot(e);
  setPick = { from, ...boxOf(from, from) };
  // A finger scrolls the tileset; a mouse or pen drags out several tiles.
  if (e.pointerType !== 'touch') $('tileset').setPointerCapture(e.pointerId);
  showTiles();
});
$('tileset').addEventListener('pointermove', (e) => {
  if (!setPick || e.pointerType === 'touch') return;
  setPick = { from: setPick.from, ...boxOf(setPick.from, setSpot(e)) };
  showTiles();
});
$('tileset').addEventListener('pointerup', () => {
  if (!setPick) return;
  const { x, y, w, h } = setPick;
  setPick = null;
  if (S.tool === 'copy' || S.tool === 'erase') S.tool = 'paint';
  setBrush({ w, h, tiles: Array.from({ length: w * h }, (_, i) => (y + ((i / w) | 0)) * 16 + x + i % w) });
});
$('tileset').addEventListener('pointercancel', () => { setPick = null; if (S.room >= 0) showTiles(); });

// Actors
const flat = (list) => list.flatMap((a) => [a.id, a.layer, a.x, a.y, a.v]);
function commitActors(before) {
  const room = S.room, after = flat(S.actors);
  change([{ kind: 'actors', room, before, after }]);
}
function editActors(edit) { const before = api.GetActors(S.room); edit(); commitActors(before); }
function addActor(a) { editActors(() => { S.picked = S.actors.push(a) - 1; }); showPanels(); }
function pick(i) { S.picked = i; showActors(); drawOver(); }

function showActors() {
  const list = S.actors.map((a, i) => [a, i]).filter(([a]) => a.layer === S.screen);
  $('actorlist').replaceChildren(...list.map(([a, i]) => {
    const li = make('li', { onclick: () => pick(i) }, make('code', { textContent: idText(a.id) }), make('span', { textContent: actorName(a.id) }), make('span', { className: 'at', textContent: `${a.x}, ${a.y}` }));
    li.setAttribute('aria-selected', String(i === S.picked));
    return li;
  }));
  if (!list.length) $('actorlist').append(make('li', { className: 'empty', textContent: 'No actors on this screen.' }));
  $('actorlist').querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  const a = S.actors[S.picked];
  $('actorcopy').disabled = $('actordel').disabled = !a;
  $('actorform').replaceChildren(...(a ? actorForm(a) : [make('p', { className: 'note', textContent: 'Choose an actor here or in the room. Drag it to move it.' })]));
}

function actorForm(a) {
  const def = defs.actors[idText(a.id)] || {}, set = (key) => (v) => editActors(() => { a[key] = v; });
  const rows = [];
  for (const f of def.fields || []) {
    const mask = 2 ** f.bitsize - 1, value = Math.floor(a.v / 2 ** f.bitoffset) % (mask + 1);
    const write = (v) => set('v')(a.v + (v - value) * 2 ** f.bitoffset);
    const names = Object.entries(f.enumvalues || {}).map(([k, v]) => [+k, v]);
    let control;
    if (f.valuetype === 'Boolean' && mask === 1) control = make('input', { type: 'checkbox', checked: !!value, onchange: (e) => write(+e.target.checked) });
    else if (f.valuetype === 'Enum' && names.length) control = chooser(names.map(([k, v]) => [k, `${k}: ${v.name}`]), value, write);
    else if (f.valuetype === 'Flags') {
      const bits = names.filter(([k]) => k > 0);
      control = make('div', { className: 'flags' }, ...bits.map(([k, v]) => make('label', { title: v.description || '' },
        make('input', { type: 'checkbox', checked: Math.floor(value / k) % 2 === 1, onchange: (e) => write(value + (e.target.checked ? k : -k)) }), v.name)));
    } else control = number(value, 0, mask, write);
    rows.push(...field(f.name, f.description, control));
  }
  const raw = make('input', { value: hex(a.v, 8), maxLength: 8, spellcheck: false });
  raw.onchange = () => { if (/^[0-9a-f]{1,8}$/i.test(raw.value)) set('v')(parseInt(raw.value, 16)); else { raw.value = hex(a.v, 8); toast('Use up to eight hexadecimal digits.'); } };
  const layers = Array.from({ length: Math.max(8, a.layer + 1) }, (_, n) => [n, screenName(n)]);
  const t = target(a), i = S.picked, ways = [];
  if (t && t.to !== a.layer) ways.push(make('button', { textContent: `Go to ${screenName(t.to)}`, onclick: () => follow({ i, a, ...t }) }));
  if (canAim(a)) ways.push(make('button', { textContent: 'Choose where it leads', onclick: () => aimLink(i) }));
  return [
    make('h3', { textContent: `${actorName(a.id)} (${idText(a.id)})` }),
    make('p', { className: 'note', textContent: def.description || '' }),
    ...(ways.length ? [make('div', { className: 'row' }, ...ways)] : []),
    make('div', { className: 'form' }, ...rows,
      ...field('x (half tiles)', '', number(a.x, 0, 255, set('x'))), ...field('y (half tiles)', '', number(a.y, 0, 255, set('y'))),
      ...field('Screen', '', chooser(layers, a.layer, (v) => { set('layer')(v); setScreen(v); })), ...field('All values (hex)', '', raw)),
  ];
}

// The same one-line text EFSAdvent puts on the clipboard.
const actorText = (a) => `${idText(a.id)}, L:${a.layer}, X:${a.x}, Y:${a.y}, V:${[24, 16, 8, 0].map((n) => (a.v / 2 ** n) & 255).join(',')}.`;
function actorFromText(text) {
  const m = /^(.{4}), L:(\d+), X:(\d+), Y:(\d+), V:(\d+),(\d+),(\d+),(\d+)/.exec(text);
  if (!m) return null;
  const n = m.slice(2).map(Number);
  return n.some((v) => v > 255) ? null : { id: idNumber(m[1]), layer: n[0], x: n[1], y: n[2], v: ((n[3] << 24 | n[4] << 16 | n[5] << 8 | n[6]) >>> 0) };
}
let copied = '';
function copyActor() {
  const a = S.actors[S.picked];
  if (!a) return;
  copied = actorText(a);
  navigator.clipboard?.writeText(copied).catch(() => {});
  toast(`${actorName(a.id)} copied.`, 2000);
}
function pasteActor(text) {
  const a = actorFromText(text) || actorFromText(copied);
  if (!a) { toast('There is no copied actor.'); return; }
  S.placing = a;
  showStatus();
  drawOver();
  toast(`Click in the room to place ${actorName(a.id)}.`, 3000);
}
function deleteActor() {
  if (S.actors[S.picked]) editActors(() => { S.actors.splice(S.picked, 1); S.picked = -1; });
}
$('actorcopy').onclick = copyActor;
$('actorpaste').onclick = async () => pasteActor(await navigator.clipboard?.readText?.().catch(() => '') || '');
$('actordel').onclick = deleteActor;
$('actoradd').onclick = () => { togglePicker(true); showFound(); $('find').focus(); };
$('pickclose').onclick = () => togglePicker(false);
$('find').oninput = $('category').onchange = showFound;
function togglePicker(on) { $('picker').hidden = !on; $('actorpane').hidden = on; }
const CATEGORIES = { Object: 'Objects', TileObject: 'Objects on tiles', Item: 'Items', NPC: 'Characters', Enemy: 'Enemies', Boss: 'Bosses', Property: 'Room properties', Cutscene: 'Cutscenes', Intern: 'Internal' };
function showFound() {
  if (!$('category').children.length) $('category').append(new Option('All', ''), ...Object.entries(CATEGORIES).map(([k, t]) => new Option(t, k)));
  const words = $('find').value.toLowerCase().split(/\s+/).filter(Boolean), category = $('category').value;
  const hits = Object.entries(defs.actors).filter(([id, d]) => (!category || d.category?.toLowerCase() === category.toLowerCase())
    && words.every((w) => `${id} ${d.name} ${d.description}`.toLowerCase().includes(w)))
    .sort((a, b) => (a[1].category === 'Intern') - (b[1].category === 'Intern') || a[1].name.localeCompare(b[1].name));
  $('found').replaceChildren(...hits.map(([id, d]) => make('li', {
    title: d.description,
    onclick: () => {
      S.placing = { id: idNumber(id.padEnd(4, ' ')), layer: S.screen, x: 0, y: 0, v: 0 };
      togglePicker(false);
      showStatus();
      toast(`Click in the room to place ${d.name}.`, 3000);
    },
  }, make('code', { textContent: id }), make('span', { textContent: d.name }), make('span', { className: 'at', textContent: CATEGORIES[d.category] || '' }))));
  if (!hits.length) $('found').append(make('li', { className: 'empty', textContent: 'Nothing found.' }));
}

// ------------------------------------------------------------------ controls

$('file').onchange = async (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await useFiles(files); };
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (api && e.dataTransfer.files.length) useFiles([...e.dataTransfer.files]); });
$('otherfile').onclick = () => $('file').click();
$('stagebtn').onclick = () => { listStages(); $('stages').showModal(); };
$('aboutbtn').onclick = () => $('about').showModal();
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
$('undo').onclick = undo;
$('redo').onclick = redo;
$('save').onclick = save;
$('gbanew').onclick = askNewGba;
$('gbadel').onclick = deleteGba;
$('links').onchange = drawOver;
$('play').onclick = () => play(false);
$('gamehere').onclick = () => play(false);
$('gamestart').onclick = () => play(true);
$('gamestop').onclick = stopGame;
$('hand').onclick = () => setHand(!S.hand);
$('grid').onchange = (e) => { S.grid = e.target.checked; drawOver(); };
$('picture').onclick = () => $('room').toBlob((b) => download(b, `${S.name}-room${S.room}-screen${S.screen}.png`));
const onGroup = (id, attr, fn) => $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) fn(b.dataset[attr]); });
onGroup('level', 'level', (v) => setLevel(+v));
onGroup('zoom', 'zoom', (v) => setZoom(+v));
onGroup('tabs', 'tab', setTab);
onGroup('tool', 'tool', (t) => { if (S.room >= 0) setTool(t); });
onGroup('mode', 'single', (v) => { S.single = v === '1'; showMap(); });
for (const box of document.querySelectorAll('[data-show]')) box.onchange = drawSoon;
addEventListener('click', (e) => { if (!$('show').contains(e.target)) $('show').open = false; });
addEventListener('resize', () => { if (S.name) { fitView(); if (S.tab === 'map') showMap(); } });
addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

addEventListener('keydown', (e) => {
  if (!S.name || inGame() || document.querySelector('dialog[open]') || !$('curtain').hidden) return;
  const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
  if (ctrl && key === 's') { e.preventDefault(); save(); return; }
  if (e.target.matches('input:not([type="checkbox"]), select')) return;
  const a = S.tab === 'actors' ? S.actors[S.picked] : null;
  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
  const run = ctrl
    ? { z: e.shiftKey ? redo : undo, y: redo, c: a && copyActor }[key]
    : { p: () => setTool('paint'), f: () => setTool('fill'), c: () => setTool('copy'), e: () => setTool('erase'),
      g: () => $('grid').click(), x: () => setLevel(S.level ? 0 : 8), '+': () => setZoom(1), '=': () => setZoom(1), '-': () => setZoom(-1),
      delete: a && deleteActor, backspace: a && deleteActor, escape: () => { stopAim(); S.placing = null; togglePicker(false); showStatus(); drawOver(); } }[key]
      || (/^[0-7]$/.test(key) && (() => setScreen(+key)))
      || (a && arrows && (() => editActors(() => { a.x = Math.max(0, Math.min(63, a.x + arrows[0])); a.y = Math.max(0, Math.min(63, a.y + arrows[1])); })));
  if (run && S.room >= 0) { e.preventDefault(); run(); }
});
addEventListener('paste', (e) => {
  if (S.tab !== 'actors' || S.room < 0 || e.target.matches?.('input')) return;
  pasteActor(e.clipboardData.getData('text'));
});

setTab('map');
press('level', 'level', 0);
start().catch((e) => askForFiles(`The editor could not start: ${firstLine(e)}`));
