// Reads files out of a GameCube disc image (.iso / .gcm) the player chose, in
// the browser: only the file table and the files asked for are read.
//   openDisc(file) -> null when it is not such an image, else
//     {id, paths, read(path) -> Uint8Array}
export async function openDisc(file) {
  const head = new DataView(await file.slice(0, 0x440).arrayBuffer());
  if (head.byteLength < 0x440 || head.getUint32(0x1c) !== 0xc2339f3d) return null;
  const id = String.fromCharCode(...new Uint8Array(head.buffer, 0, 6));
  const at = head.getUint32(0x424), size = head.getUint32(0x428);
  const bytes = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
  const table = new DataView(bytes.buffer);
  const count = table.getUint32(8), names = count * 12;
  const files = new Map(), open = [{ end: count, path: '' }];
  for (let i = 1; i < count; i++) {
    while (i >= open.at(-1).end) open.pop();
    const word = table.getUint32(i * 12);
    let p = names + (word & 0xffffff), name = '';
    while (bytes[p]) name += String.fromCharCode(bytes[p++]);
    const path = open.at(-1).path + name;
    if (word >>> 24) open.push({ end: table.getUint32(i * 12 + 8), path: path + '/' });
    else files.set(path, { at: table.getUint32(i * 12 + 4), size: table.getUint32(i * 12 + 8) });
  }
  return {
    id,
    paths: [...files.keys()],
    async read(path) {
      const f = files.get(path);
      return new Uint8Array(await file.slice(f.at, f.at + f.size).arrayBuffer());
    },
  };
}
