#!/usr/bin/env python3
"""Compare what the game functions of two trees do, function by function.

    source ../fsadecomp/tools/emsdk/emsdk_env.sh
    python3 tools/behaviour_diff.py port decomp:matching          # what a sync still has to pull
    python3 tools/behaviour_diff.py port:HEAD~1 port               # what an edit changed
    python3 tools/behaviour_diff.py port decomp:matching --unit act_hinox --seeds 6000

A tree is `port` (this checkout's game/), `port:COMMIT` or `decomp:COMMIT` (the decomp's src/game
and include/game on top of the port's libraries, with the port's mechanical fixes for clang).

Every function of game/units.txt that both trees have is run on its own, in both trees, on the
same random state: memory, arguments and the results of the calls it makes are drawn from a seed.
The two runs are compared by the calls they make (target and arguments, in order), the memory they
leave and the value they return. A function that differs in many ways as text and in none here
only changed for matching; one that differs here is worth reading. See docs/PORTING.md, "Syncing
with the decomp", for what the result can and cannot tell.

Output: one line per function that differs, most frequent first, with an example, and
OUT/result.json (default build/behaviour/). A full run takes about a minute on 32 threads.
"""
import argparse
import concurrent.futures
import glob
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools', 'behaviour'))
import build_units  # noqa: E402
from decomp_fixups import FIXUPS  # noqa: E402

DECL = re.compile(r'^(\s*)((?:const\s+)?(?:unsigned\s+|signed\s+)?[A-Za-z_][\w:]*(?:<[^;=()]*>)?(?:\s*\*+\s*|\s+))'
                  r'(\w+)\s*=\s*(.+);(\s*//.*)?$')


def extract(repo, commit, paths, dest):
    os.makedirs(dest, exist_ok=True)
    tar = subprocess.run(['git', '-C', repo, 'archive', commit, *paths], capture_output=True, check=True).stdout
    subprocess.run(['tar', 'x', '-C', dest], input=tar, check=True)


def split_bypassed(tree, unit, flags):
    """`T x = e;` that a case label jumps over is an error for clang: make it `T x; x = e;`"""
    cl = build_units.EM + 'clang++'
    for _ in range(6):
        err = subprocess.run([cl, *build_units.FL, '-include', tree + '/port/port_prefix.h', *flags, '-fsyntax-only', unit],
                             cwd=tree, capture_output=True, text=True).stderr
        notes = sorted({(m[1], int(m[2])) for m in
                        re.finditer(r'^(\S+?):(\d+):\d+: note: jump bypasses variable initialization', err, re.M)})
        done = 0
        for f, n in notes:
            path = os.path.join(tree, f)
            src = open(path, errors='surrogateescape').read().split('\n')
            m = DECL.match(src[n - 1])
            if m:
                ind, typ, name, init, _ = m.groups()
                typ = re.sub(r'^const\s+', '', typ).rstrip()
                src[n - 1] = f'{ind}{typ}{"" if typ.endswith("*") else " "}{name}; {name} = {init};'
                open(path, 'w', errors='surrogateescape').write('\n'.join(src))
                done += 1
        if not done:
            return


def prepare(spec, decomp, out):
    """returns (the tree's game/ directory, the decomp commit whose symbols name its functions)"""
    kind, _, commit = spec.partition(':')
    synced = open(os.path.join(ROOT, 'DECOMP_SYNC')).readline().split()[1]
    if spec == 'port':
        return os.path.join(ROOT, 'game'), synced
    if kind not in ('port', 'decomp') or not commit:
        sys.exit(f'not a tree: {spec} (port, port:COMMIT or decomp:COMMIT)')
    repo = ROOT if kind == 'port' else decomp
    sha = subprocess.run(['git', '-C', repo, 'rev-parse', '--verify', commit + '^{commit}'],
                         capture_output=True, text=True).stdout.strip()
    if not sha:
        sys.exit(f'{repo}: no commit {commit}')
    base = os.path.join(out, 'trees', f'{kind}-{sha[:12]}')
    game = base if kind == 'decomp' else os.path.join(base, 'game')
    if not os.path.exists(os.path.join(base, 'ready')):
        shutil.rmtree(base, ignore_errors=True)
        if kind == 'port':
            extract(repo, sha, ['game'], base)
        else:
            shutil.copytree(os.path.join(ROOT, 'game'), base)
            for d in ('src/game', 'include/game'):
                shutil.rmtree(os.path.join(base, d))
            extract(repo, sha, ['src/game', 'include/game'], base)
            files = [f for d in ('src/game', 'include/game') for e in ('*.cpp', '*.h')
                     for f in glob.glob(os.path.join(base, d, '**', e), recursive=True)]
            subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'fix_tag64.py'), *files], check=True,
                           stdout=subprocess.DEVNULL)
            # all of a file's replacements or none: half of a pair would not compile
            for f in dict.fromkeys(x[0] for x in FIXUPS):
                path = os.path.join(base, f)
                src = open(path, errors='surrogateescape').read() if os.path.exists(path) else ''
                pairs = [x[1:] for x in FIXUPS if x[0] == f]
                gone = [old for old, _ in pairs if old not in src]
                if gone:
                    print(f'tools/behaviour/decomp_fixups.py: {f} no longer has {gone[0].strip()[:60]!r}')
                    continue
                for old, new in pairs:
                    src = src.replace(old, new)
                open(path, 'w', errors='surrogateescape').write(src)
            with concurrent.futures.ThreadPoolExecutor(os.cpu_count()) as ex:
                list(ex.map(lambda u: split_bypassed(base, *u), build_units.units(base, '')))
        open(os.path.join(base, 'ready'), 'w').close()
    return game, sha if kind == 'decomp' else synced


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('a')
    ap.add_argument('b')
    ap.add_argument('--unit', default='', help='only units whose path contains this')
    ap.add_argument('--only', default='', help='only functions whose "address name" matches this regex')
    ap.add_argument('--seeds', type=int, default=500, help='states per function, at least (default 500)')
    ap.add_argument('--decomp', default=os.path.join(ROOT, '..', 'fsadecomp', 'fsa-decomp'))
    ap.add_argument('--dol', help="the game's main.dol (default: the decomp's orig/sys/main.dol)")
    ap.add_argument('--out', default=os.path.join(ROOT, 'build', 'behaviour'))
    ap.add_argument('--show', type=int, default=160, help='characters of the example to print')
    a = ap.parse_args()
    if not os.environ.get('EMSDK'):
        sys.exit('EMSDK not set: source ../fsadecomp/tools/emsdk/emsdk_env.sh')
    out, decomp = os.path.abspath(a.out), os.path.abspath(a.decomp)
    dol = os.path.abspath(a.dol or os.path.join(decomp, 'orig', 'sys', 'main.dol'))
    if not os.path.exists(dol):
        sys.exit(f'no main.dol at {dol}: pass --dol')

    # Functions are matched by address, so the names both trees use must be in the tables. The
    # import commit is added because the port keeps some names from it.
    os.makedirs(out, exist_ok=True)
    trees, symbols = [], []
    for spec in (a.a, a.b):
        game, commit = prepare(spec, decomp, out)
        trees.append(game)
        for c in ('cde64f65e', commit):
            path = os.path.join(out, f'symbols-{c[:12]}.txt')
            if not os.path.exists(path):
                text = subprocess.run(['git', '-C', decomp, 'show', f'{c}:config/G4SE01/symbols.txt'],
                                      capture_output=True, check=True).stdout
                open(path, 'wb').write(text)
            if path not in symbols:
                symbols.append(path)

    # Twice: a function that is a header inline in one tree must not be an import in the other.
    mods = [os.path.join(out, 'units-a'), os.path.join(out, 'units-b')]
    inl = set()
    for final in (False, True):
        for tree, mod in zip(trees, mods):
            shutil.rmtree(mod, ignore_errors=True)
            n, bad = build_units.build(tree, mod, symbols, inl, a.unit)
            if final:
                print(f'{tree}: {n - len(bad)} of {n} units built')
                for p, e in bad[:10]:
                    print(f'  {p}: {e[:300]}')
        inl = build_units.inlines(*mods)

    jobs = max(1, (os.cpu_count() or 4) - 4)
    env = dict(os.environ, FSA_DOL=dol, ONLY=a.only)
    run = os.path.join(ROOT, 'tools', 'behaviour', 'run.js')
    procs = [subprocess.Popen(['node', run, *mods, os.path.join(out, f'part-{i}.json'), str(i), str(jobs), '', str(a.seeds)],
                              env=env, stderr=subprocess.PIPE, text=True) for i in range(jobs)]
    result, failed = {}, 0
    for i, p in enumerate(procs):
        err = p.communicate()[1]
        if p.returncode:
            failed += 1
            print(f'worker {i} failed: {err[-400:]}')
            continue
        part = os.path.join(out, f'part-{i}.json')
        result.update(json.load(open(part)))
        os.unlink(part)
    json.dump(result, open(os.path.join(out, 'result.json'), 'w'))

    count, rows = {}, []
    for unit, funcs in result.items():
        if 'error' in funcs:
            print(f'{unit}: {funcs["error"]}')
            continue
        for key, r in funcs.items():
            count[r['st']] = count.get(r['st'], 0) + 1
            if r['st'] != 'same':
                rows.append((r.get('bad', 0) / max(1, r.get('tot', 1)), unit, key, r))
    for _, unit, key, r in sorted(rows, key=lambda x: (-x[0], x[1], x[2])):
        print(f"{r['st']:5} {r.get('bad', 0):5}/{r.get('tot', 0):<5} {unit} {key} {r.get('name', '')[:60]}  {str(r.get('ex'))[:a.show]}")
    print(', '.join(f'{v} {k}' for k, v in sorted(count.items(), key=lambda x: -x[1])))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
