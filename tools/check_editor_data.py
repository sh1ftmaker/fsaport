#!/usr/bin/env python3
"""Check that the built level editor carries nothing from the game's disc.

    python3 tools/check_editor_data.py path/to/G4SE01.iso SITE_DIR

Takes main.dol, data.arc and every stage file from the disc, unpacked (an
archive's files are compressed on their own, so each is unpacked too), cuts
them into 32-byte pieces and looks for each piece at every position of every
file of the site. Pieces with fewer than 12 different bytes (padding, plain
tables) and pieces that only count up (1 2 3 ...; the .NET runtime has the same
tables) are left out. Exit status 1 when a piece is found.
"""
import pathlib
import struct
import sys

PIECE = 32


def unyaz(b):
    if b[:4] != b'Yaz0':
        return b
    size, s, out = struct.unpack_from('>I', b, 4)[0], 16, bytearray()
    while len(out) < size:
        code = b[s]
        s += 1
        for bit in range(7, -1, -1):
            if len(out) >= size:
                break
            if code >> bit & 1:
                out.append(b[s])
                s += 1
            else:
                a, c = b[s], b[s + 1]
                s += 2
                n = a >> 4
                if n:
                    n += 2
                else:
                    n = b[s] + 18
                    s += 1
                d = ((a & 15) << 8 | c) + 1
                if d >= n:
                    out += out[len(out) - d:len(out) - d + n]
                else:
                    for _ in range(n):
                        out.append(out[-d])
    return bytes(out)


def unpacked(b):
    """The archive's own bytes and each of its files, unpacked."""
    b = unyaz(b)
    yield b
    if b[:4] != b'RARC':
        return
    data = struct.unpack_from('>I', b, 12)[0] + 32
    count, entries = struct.unpack_from('>II', b, 32 + 8)
    for i in range(count):
        e = entries + 32 + i * 20
        if not b[e + 4] & 2:
            at, size = struct.unpack_from('>II', b, e + 8)
            if b[data + at:data + at + 4] == b'Yaz0':
                yield unyaz(b[data + at:data + at + size])


def disc_files(path):
    with open(path, 'rb') as f:
        def read(at, size):
            f.seek(at)
            return f.read(size)
        dol, at, size = struct.unpack('>III', read(0x420, 12))
        head = read(dol, 0x100)
        sections = struct.unpack('>54I', head[:0xd8])
        yield 'main.dol', read(dol, max(o + s for o, s in zip(sections[:18], sections[36:54])))
        table = read(at, size)
        count = struct.unpack_from('>I', table, 8)[0]
        for i in range(1, count):
            word, at, size = struct.unpack_from('>III', table, i * 12)
            name = table[count * 12 + (word & 0xffffff):].split(b'\0', 1)[0].decode('latin1')
            if not word >> 24 and name.endswith('.arc') and (name == 'data.arc' or name.startswith('boss')):
                yield name, read(at, size)


def telling(p):
    counting = all(len({(p[i + 2] - p[i]) & 255 for i in range(k, PIECE - 2, 2)}) == 1 for k in (0, 1))
    return len(set(p)) >= 12 and not counting


def main():
    disc, site = sys.argv[1], pathlib.Path(sys.argv[2])
    pieces = {}
    for name, packed in disc_files(disc):
        for b in unpacked(packed):
            for i in range(0, len(b) - PIECE + 1, PIECE):
                p = b[i:i + PIECE]
                if telling(p):
                    pieces.setdefault(p, name)
    assert len(pieces) > 100000, 'the disc was not read'
    found = 0
    for path in sorted(p for p in site.rglob('*') if p.is_file()):
        b = path.read_bytes()
        hits = {pieces[b[i:i + PIECE]] for i in range(len(b) - PIECE + 1) if b[i:i + PIECE] in pieces}
        if hits:
            found += 1
            print(f'{path.relative_to(site)}: has data of {", ".join(sorted(hits))}', file=sys.stderr)
    print(f'check_editor_data: {len(pieces)} pieces of the disc, {"FOUND in %d files" % found if found else "none in the site"}')
    return 1 if found else 0


if __name__ == '__main__':
    sys.exit(main())
