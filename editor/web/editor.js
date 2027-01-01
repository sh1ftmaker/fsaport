// The level editor's page. The open stage lives in the engine (Api.cs, on
// Venomalia's FSALib); this file shows it and sends changes. Every change is a
// step {kind, room, layer, before, after} that put() can apply either way,
// which is all undo needs.
import { openDisc } from './disc.js';

const $ = (id) => document.getElementById(id);
const TILE = 16, SIDE = 32, ROOM = TILE * SIDE, TV_ROWS = 24;

let api, defs;
let disc = null, stagePath = '';
const S = {
  name: '', shadow: false, cols: 10, rows: 10,
  room: -1, screen: 0, level: 0, single: false, cell: null,
  tab: 'map', tool: 'paint', hand: false, grid: false, zoom: 0,
  brush: { w: 1, h: 1, tiles: [1] },
  actors: [], picked: -1, placing: null,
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
const idText = (id) => String.fromCharCode(id & 255, (id >>> 8) & 255, (id >>> 16) & 255, id >>> 24);
const idNumber = (t) => (t.charCodeAt(0) | t.charCodeAt(1) << 8 | t.charCodeAt(2) << 16 | t.charCodeAt(3) << 24) >>> 0;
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
  disc = found;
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
          stagePath = s.path;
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
  Object.assign(S, { name, shadow: !!shadow, cols, rows, room: -1, screen: 0, level: 0, single: false, undo: [], redo: [], saved: null, picked: -1, placing: null });
  thumbs.clear();
  tilesets.clear();
  $('save').disabled = false;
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
    toast(`${S.name}.arc saved. "About" explains how to play it in Dolphin.`, 7000);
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
  refresh(steps);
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
  refresh(steps);
}
const undo = () => { if (!stroke) step(S.undo, S.redo, 'before'); };
const redo = () => { if (!stroke) step(S.redo, S.undo, 'after'); };

function refresh(steps) {
  for (const s of steps) {
    if (s.kind === 'map') { thumbs.clear(); tilesets.clear(); } else thumbs.delete(s.room);
  }
  if (S.room >= 0) readActors();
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

function thumb(room) {
  if (thumbs.has(room)) return thumbs.get(room);
  const set = tilesetOf(room, false), ground = api.GetTiles(room, 0), above = api.GetTiles(room, 8);
  const big = make('canvas', { width: ROOM, height: TV_ROWS * TILE }), ctx = big.getContext('2d');
  for (let i = 0; i < SIDE * TV_ROWS; i++) {
    const x = (i % SIDE) * TILE, y = ((i / SIDE) | 0) * TILE;
    drawTile(ctx, set, ground[i], x, y);
    if (above[i]) drawTile(ctx, set, above[i], x, y);
  }
  const small = make('canvas', { width: 96, height: 72 }), sctx = small.getContext('2d');
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(big, 0, 0, 96, 72);
  thumbs.set(room, small);
  return small;
}

// The layer above the picture: grid, what the TV does not show, actor marks,
// the tile under the pointer.
const over = $('over'), overCtx = over.getContext('2d');
let hover = null;
// A screen is stored with 32 rows; the TV shows the first 24 of them.
const rowsShown = () => (S.screen ? SIDE : TV_ROWS);
function scale() {
  if (S.zoom) return S.zoom;
  const box = $('scroll');
  return Math.max(0.5, Math.min((box.clientWidth - 24) / ROOM, (box.clientHeight - 24) / (rowsShown() * TILE)));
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
  if (S.tab === 'tiles' && hover && !S.hand) {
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
  S.room = room;
  S.picked = -1;
  S.placing = null;
  if (room >= 0) {
    readActors();
    const cells = api.GetCells(S.single), here = S.cell ? cells[S.cell.y * S.cols + S.cell.x] : -1;
    if (here !== room) {
      const at = cells.indexOf(room);
      if (at >= 0) S.cell = { x: at % S.cols, y: (at / S.cols) | 0 };
    }
  }
  showScreens();
  showTitle();
  showPanels();
  drawSoon();
}

function readActors() {
  const old = S.actors[S.picked], flat = api.GetActors(S.room);
  S.actors = [];
  for (let i = 0; i < flat.length; i += 5) S.actors.push({ id: flat[i], layer: flat[i + 1], x: flat[i + 2], y: flat[i + 3], v: flat[i + 4] });
  S.picked = old ? S.actors.findIndex((a) => same(a, old)) : -1;
}

function showScreens() {
  const list = [];
  for (let n = 0; n < 8; n++) {
    let used = false;
    if (S.room >= 0) used = S.actors.some((a) => a.layer === n) || [n, n + 8].some((l) => api.GetTiles(S.room, l).some((t) => t));
    list.push(make('option', { value: n, textContent: `${n ? `${n}: GBA` : '0: TV'}${used ? '' : ' (empty)'}` }));
  }
  $('screen').replaceChildren(...list);
  $('screen').value = S.screen;
  press('level', 'level', S.level);
}

function setScreen(n) { S.screen = n; S.picked = -1; showScreens(); showPanels(); drawSoon(); }
function setLevel(n) { S.level = n; press('level', 'level', n); showPanels(); drawSoon(); }
function setZoom(d) {
  const steps = [0.5, 1, 1.5, 2, 3, 4], now = scale();
  S.zoom = !d ? 0 : d > 0 ? steps.find((s) => s > now + .01) || 4 : steps.findLast((s) => s < now - .01) || 0.5;
  drawOver();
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
  } else if (S.tab === 'tiles') {
    if (e.button === 2 || S.tool === 'copy') region = { from: at, ...boxOf(at, at) };
    else {
      const layer = layerIndex(), before = api.GetTiles(S.room, layer);
      stroke = { at, last: at, layer, before, tiles: [...before], other: api.GetTiles(S.room, S.level ? S.screen : S.screen + 8) };
      if (S.tool === 'fill') { fill(at); endStroke(); } else paintAt(at.tx, at.ty);
    }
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
  if (drag) {
    const a = S.actors[S.picked], clamp = (v) => Math.max(0, Math.min(63, v));
    a.x = clamp(drag.start.x + Math.round((at.x - drag.from.x) / 8));
    a.y = clamp(drag.start.y + Math.round((at.y - drag.from.y) / 8));
  }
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
  if (drag) { const { before } = drag; drag = null; commitActors(before); }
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
  else if (hover && S.room >= 0) {
    if (S.tab === 'actors') text = `x ${hover.half.x}, y ${hover.half.y}`;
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
  const layers = Array.from({ length: Math.max(8, a.layer + 1) }, (_, n) => [n, n ? `${n}: GBA` : '0: TV']);
  return [
    make('h3', { textContent: `${actorName(a.id)} (${idText(a.id)})` }),
    make('p', { className: 'note', textContent: def.description || '' }),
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
$('screen').onchange = (e) => setScreen(+e.target.value);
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
addEventListener('resize', () => { if (S.name) { drawOver(); if (S.tab === 'map') showMap(); } });
addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

addEventListener('keydown', (e) => {
  if (!S.name || document.querySelector('dialog[open]') || !$('curtain').hidden) return;
  const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
  if (ctrl && key === 's') { e.preventDefault(); save(); return; }
  if (e.target.matches('input:not([type="checkbox"]), select')) return;
  const a = S.tab === 'actors' ? S.actors[S.picked] : null;
  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
  const run = ctrl
    ? { z: e.shiftKey ? redo : undo, y: redo, c: a && copyActor }[key]
    : { p: () => setTool('paint'), f: () => setTool('fill'), c: () => setTool('copy'), e: () => setTool('erase'),
      g: () => $('grid').click(), x: () => setLevel(S.level ? 0 : 8), '+': () => setZoom(1), '=': () => setZoom(1), '-': () => setZoom(-1),
      delete: a && deleteActor, backspace: a && deleteActor, escape: () => { S.placing = null; togglePicker(false); showStatus(); drawOver(); } }[key]
      || (/^[0-7]$/.test(key) && (() => setScreen(+key)))
      || (a && arrows && (() => editActors(() => { a.x = Math.max(0, Math.min(63, a.x + arrows[0])); a.y = Math.max(0, Math.min(63, a.y + arrows[1])); })));
  if (run && S.room >= 0) { e.preventDefault(); run(); }
});
addEventListener('paste', (e) => {
  if (S.tab !== 'actors' || S.room < 0 || e.target.matches('input')) return;
  pasteActor(e.clipboardData.getData('text'));
});

setTab('map');
press('level', 'level', 0);
start().catch((e) => askForFiles(`The editor could not start: ${firstLine(e)}`));
