"""Worker of tools/behaviour_diff.py: build each game unit of a tree as a standalone wasm module
in which every call that leaves the function under test is an import and every memory access is
hooked, so run.js can run one function at a time without the rest of the game.

Per unit: clang writes unoptimised IR; the IR is rewritten so that
  - calls to functions with an address in the decomp's symbols (and to virtual functions) become
    imports named after that address, which makes the two trees comparable after renames;
  - header inlines and helpers without an address stay in the module and are followed into;
  - data keeps its original address where the symbols have one (run.js reads its contents from the
    DOL) and a private one otherwise;
then it is compiled at -O1, linked and instrumented with wasm-opt. Next to UNIT.wasm go UNIT.ll and
UNIT.json (functions, imports and data with their keys).
"""
import hashlib
import json
import os
import re
import subprocess
from concurrent.futures import ProcessPoolExecutor

EM = os.path.join(os.environ.get('EMSDK', ''), 'upstream/bin/')
FL = [
    '--target=wasm32-unknown-emscripten',
    '-nostdinc',
    '-fno-rtti',
    '-fno-exceptions',
    '-fsigned-char',
    '-ffp-contract=off',
    '-DFSA_PORT=1',
    '-D__EMSCRIPTEN__=1',
    '-Wno-everything',
    '-ferror-limit=0',
    '-Wno-register',
    '-fno-strict-return',
    '-fno-strict-aliasing',
    '-mno-bulk-memory',
    '-mno-bulk-memory-opt',
    '-mno-multivalue',
    '-O1',
    '-fno-vectorize',
    '-fno-slp-vectorize',
    '-fno-unroll-loops',
    '-fno-builtin',
    '-fno-jump-tables',
]
NAME = '(?:"[^"]+"|[\\w.$-]+)'
AD = re.compile('(8[0-9A-Fa-f]{7})')
ADDR = {}   # mangled name -> address
K2A = {}    # Class_ADDR::method -> address, where only one overload exists
FN = set()  # addresses of functions
INL = set()  # addresses that are a header inline in one of the trees: never an import


def loadsyms(files, inl):
    """fill the tables from the decomp's symbols.txt files"""
    INL.update(inl)
    for f in files:
        loc = {}
        for l in open(f):
            m = re.match('^(\\S+) = \\S+?:0x([0-9A-Fa-f]+);', l)
            if not m:
                continue
            ADDR.setdefault(m[1], m[2].lower())
            if 'type:function' in l:
                FN.add(m[2].lower())
            c = re.match('^(__ct|__dt|\\w+?)__(?:Q\\d+)?((?:\\d+[A-Za-z_]\\w*?_8[0-9A-Fa-f]{7})+)C?F', m[1])
            if c:
                cls = AD.findall(c[2])[-1].lower()
                loc.setdefault(cls + '::' + {'__ct': 'C', '__dt': 'D'}.get(c[1], c[1]), set()).add(m[2].lower())
        for k, v in loc.items():
            if len(v) == 1:
                K2A.setdefault(k, next(iter(v)))


def units(G, filt):
    for l in open(G + '/units.txt'):
        p, f = l.rstrip('\n').split('\t')
        if p.startswith('@') or 'src/game/' not in p or filt not in p:
            continue
        yield (p, f.replace('--std=c++98', '--std=gnu++17').replace('--std=c99', '--std=gnu99').split())


def demangle(names):
    r = subprocess.run([EM + 'llvm-cxxfilt'], input='\n'.join(names), capture_output=True, text=True).stdout.split('\n')
    return dict(zip(names, r))


def fkey(n, dm):
    """what a function is called in both trees: its address if it has one"""
    if n.startswith('_GLOBAL__'):
        return '_GLOBAL__'
    if n in ADDR:
        return ADDR[n]
    d = dm.get(n, n)
    b = re.sub('\\(.*', '', d)
    last = b.split('::')[-1]
    parts = b.split('::')
    if len(parts) > 1 and (last == parts[-2] or last[0] == '~'):
        c = AD.findall(parts[-2])
        t = 'C' if last[0] != '~' else 'D0' if re.search('D0Ev$', n) else 'D'
        k = (c[-1].lower() if c else parts[-2]) + '::' + t
        return K2A.get(k, k + ('' if t != 'C' or k not in K2A else ''))
    a = AD.findall(last)
    if a:
        return a[-1].lower()
    c = AD.findall(b)
    if not c:
        return d
    k = c[-1].lower() + '::' + last
    return K2A.get(k, k)


def dkey(n, dm):
    """the same for data"""
    if n in ADDR and (not n.startswith('_ZTV')):
        return ADDR[n]
    d = dm.get(n, n)
    if n.startswith(('_ZTV', '_ZTI', '_ZTS', '_ZGV')):
        a = AD.findall(d)
        return d.split(' for ')[0] + ' ' + (a[-1].lower() if a else d)
    a = AD.findall(d.split('::')[-1])
    return a[-1].lower() if a else d


def split(s):
    """split an IR list at its top-level commas"""
    out, dep, cur, q = ([], 0, '', False)
    for ch in s:
        if ch == '"':
            q = not q
        if not q:
            if ch in '([{<':
                dep += 1
            elif ch in ')]}>':
                dep -= 1
            if ch == ',' and dep == 0:
                out.append(cur)
                cur = ''
                continue
        cur += ch
    if cur.strip():
        out.append(cur)
    return [x.strip() for x in out]


def close(s, i):
    """index of the bracket that closes the one at i"""
    dep, q = (0, False)
    for j in range(i, len(s)):
        ch = s[j]
        if ch == '"':
            q = not q
        if q:
            continue
        if ch == '(':
            dep += 1
        elif ch == ')':
            dep -= 1
            if dep == 0:
                return j
    return -1


def typ(s):
    """leading IR type and the attributes that matter for the ABI"""
    s = s.strip()
    if s[0] in '[{<':
        dep = 0
        for j, ch in enumerate(s):
            if ch in '[{<':
                dep += 1
            elif ch in ']}>':
                dep -= 1
                if dep == 0:
                    break
        t = s[:j + 1]
    else:
        t = re.match('%"[^"]+"|\\S+', s)[0]
    rest = s[len(t):]
    at = [a for a in re.findall('\\b(signext|zeroext|byval\\((?:[^()"]|"[^"]*")*\\)|sret\\((?:[^()"]|"[^"]*")*\\))', rest)]
    return (t, at)


def job(a):
    """build one unit; returns (unit, error or None)"""
    G, O, p, f = a
    base = O + '/' + os.path.basename(p).rsplit('.', 1)[0]
    cxx = '--language=c++' in f or p.endswith('.cpp')
    r = subprocess.run([EM + ('clang++' if cxx else 'clang'), *FL, '-Xclang', '-disable-llvm-passes', '-S', '-emit-llvm', '-include', G + '/port/port_prefix.h', *f, '-o', '-', p], cwd=G, capture_output=True, text=True)
    if r.returncode:
        return (p, 'compile: ' + '; '.join([l for l in r.stderr.splitlines() if 'error' in l][:3]))
    ir = r.stdout
    fn = {}
    for m in re.finditer('^(define|declare) (.*?)@(%s)\\(' % NAME, ir, re.M):
        fn[m[3].strip('"')] = (m[1], m[2])
    al = {m[1].strip('"'): m[2].strip('"') for m in re.finditer('^@(%s) = .*?\\balias .*?, ptr @(%s)' % (NAME, NAME), ir, re.M)}
    for k in al:
        while al[k] in al:
            al[k] = al[al[k]]
    if al:
        ir = re.sub('^@%s = .*?\\balias .*\\n' % NAME, '', ir, flags=re.M)
        ir = re.sub('@(%s)' % NAME, lambda m: '@' + al[m[1].strip('"')] if m[1].strip('"') in al else m[0], ir)
    gv = [m[1].strip('"') for m in re.finditer('^@(%s) = ' % NAME, ir, re.M)]
    dm = demangle(list(fn) + gv)
    decl, fa, exts, funcs, data, out = ({}, {}, {}, {}, {}, [])
    sizes = {}

    def ext(kind, key, rt, ra, ps):
        sig = rt + ' '.join(ra) + '(' + ','.join((t + ' '.join(a) for t, a in ps)) + ')'
        nm = 'EXT$' + key + '$' + hashlib.md5(sig.encode()).hexdigest()[:6]
        ret = ' '.join([*(x for x in ra if x in ('signext', 'zeroext')), rt])
        decl[nm] = 'declare %s @"%s"(%s)' % (ret, nm, ', '.join((' '.join([t, *a]) for t, a in ps)))
        exts[nm] = {'key': key, 'ret': rt, 'rs': 'signext' in ra, 'ps': [t for t, _ in ps]}
        return nm

    def ref(m):
        n = m[1].strip('"')
        if n in fn and (not n.startswith('llvm.')):
            k = fkey(n, dm)
            fa['FA$' + k] = k
            return '@"FA$%s"' % k
        return m[0]
    REF = re.compile('@(%s)(?!\\()' % NAME)

    def isext(n):
        if n.startswith('llvm.'):
            return False
        if fn[n][0] == 'declare':
            return True
        if 'linkonce' in fn[n][1] or fkey(n, dm) in INL:
            return False
        d = dm.get(n, n)
        return fkey(n, dm) in FN and (not re.match('(static )?(pool|inl)_', d.split('::')[-1]))
    for l in ir.split('\n'):
        if l.startswith('@'):
            m = re.match('^@(%s) = (.*?)\\b(global|constant) (.*)$' % NAME, l)
            if not m:
                out.append(l)
                continue
            n = m[1].strip('"')
            pre, kind, rest = (m[2], m[3], m[4])
            if n.startswith('llvm.'):
                continue
            if 'external' in pre or 'extern_weak' in pre:
                t = split(rest)[0]
                big = re.match('\\[0 x|%.*opaque', t) or (t.startswith('%') and re.search('^%s = type opaque' % re.escape(t), ir, re.M))
                if big:
                    t = '[65536 x i8]'
                out.append('@%s = global %s zeroinitializer, align 8192' % (m[1], t))
                data[n] = [dkey(n, dm), 'unk']
                continue
            if 'private' in pre:
                T = typ(rest)[0]
                sizes[n] = 'SZ$%d' % len(sizes)
                out.append('@"%s" = constant i32 ptrtoint (ptr getelementptr (%s, ptr null, i32 1) to i32)' % (sizes[n], T))
                data[n] = ['priv ' + re.sub(', align.*', '', rest)[:300], 'const']
                out.append('@%s = %s %s' % (m[1], kind, re.sub(', align \\d+.*$', '', REF.sub(ref, rest)) + ', align 8192'))
                continue
            init = 'const' if kind == 'constant' else 'unk' if 'zeroinitializer' in rest or re.match('\\s*(0|0\\.0+e\\+00|null|undef|false)\\b', rest[len(typ(rest)[0]):]) else 'init'
            data[n] = [dkey(n, dm), init]
            T = typ(rest)[0]
            sizes[n] = 'SZ$%d' % len(sizes)
            out.append('@"%s" = constant i32 ptrtoint (ptr getelementptr (%s, ptr null, i32 1) to i32)' % (sizes[n], T))
            pre = re.sub('\\binternal\\b|\\blinkonce_odr\\b|\\bhidden\\b|\\bunnamed_addr\\b|\\blocal_unnamed_addr\\b', '', pre)
            rest = re.sub(', comdat(\\([^)]*\\))?', '', rest)
            out.append('@%s = %s%s %s' % (m[1], pre, kind, re.sub(', align \\d+.*$', '', REF.sub(ref, rest)) + ', align 8192'))
            continue
        if l.startswith('declare') and '@llvm.' not in l:
            continue
        if l.startswith('define'):
            m = re.match('^define (.*?)@(%s)\\(' % NAME, l)
            n = m[2].strip('"')
            e = close(l, m.end() - 1)
            ps = [typ(x) for x in split(l[m.end():e]) if x != '...']
            rt = re.search('(\\S+|[\\[{].*[\\]}]|%"[^"]+") $', m[1])[1]
            link = 'fn' if fkey(n, dm) in FN else 'strong' if not re.search('linkonce|weak|internal', m[1]) else 'inline'
            funcs[n] = {'key': fkey(n, dm), 'name': dm.get(n, n), 'ps': [[t, 's' if 'signext' in a else 'z'] for t, a in ps], 'ret': rt, 'link': link, 'lo': 'linkonce' in m[1]}
            if isext(n) or 'linkonce' in m[1] or 'internal' in m[1]:
                l = l.replace(' internal ', ' ', 1) if isext(n) or n.startswith('_GLOBAL__') else l.replace('linkonce_odr', 'weak_odr', 1)
            l = l.replace(' hidden ', ' ', 1)
            out.append(re.sub(' comdat(\\([^)]*\\))?', '', l))
            continue
        m = re.search('\\bcall\\b', l)
        if m and ' asm ' not in l:
            c = re.search('([@%%]%s)\\(' % NAME, l[m.end():])
            if c:
                n = c[1][1:].strip('"')
                s = m.end() + c.start()
                o = m.end() + c.end() - 1
                e = close(l, o)
                if c[1][0] == '%' or isext(n):
                    args = split(l[o + 1:e])
                    ps = [typ(x) for x in args]
                    rtxt = re.sub('\\s*\\((?:[^()]|\\([^()]*\\))*\\)\\s*$', ' ', l[m.end():s])
                    ra = re.findall('\\b(signext|zeroext)\\b', rtxt)
                    rt = re.search('(\\{.*\\}|\\[.*\\]|<.*>|%"[^"]+"|\\S+)\\s*$', rtxt)[1]
                    argt = REF.sub(ref, l[o + 1:e])
                    tail = re.sub(' #\\d+', '', l[e + 1:])
                    if c[1][0] == '%':
                        ps = [('ptr', [])] + ps
                        argt = 'ptr ' + c[1] + (', ' + argt if argt else '')
                        nm = ext('i', 'ICALL', rt, ra, ps)
                    else:
                        nm = ext('e', fkey(n, dm), rt, ra, ps)
                    out.append(l[:m.start()].replace('musttail ', '').replace('tail ', '') + 'call ' + ' '.join([*ra, rt]) + ' @"%s"(' % nm + argt + ')' + tail)
                    continue
        if l.startswith('$') and 'comdat' in l:
            continue
        out.append(REF.sub(ref, l) if '@' in l and (not l.startswith(('!', 'attributes', 'source'))) else l)
    ir2 = '\n'.join(out) + '\n' + '\n'.join(decl.values()) + '\n' + '\n'.join(('@"%s" = global [16 x i8] zeroinitializer' % x for x in fa)) + '\n'
    for x, k in fa.items():
        data[x] = ['fn ' + k, 'unk']
    open(base + '.ll', 'w').write(ir2)
    r = subprocess.run([EM + 'clang', *[x for x in FL if not x.startswith(('-D', '-nostd', '-fno-rtti'))], '-x', 'ir', '-c', '-o', base + '.o', base + '.ll'], capture_output=True, text=True)
    if r.returncode:
        return (p, 'ir: ' + r.stderr[:600])
    r = subprocess.run([EM + 'wasm-ld', '--no-entry', '--export-all', '--allow-undefined', '--no-gc-sections', '--stack-first', '-z', 'stack-size=1048576', '--global-base=187957248', '-o', base + '.0.wasm', base + '.o'], capture_output=True, text=True)
    if r.returncode:
        return (p, 'link: ' + r.stderr[:600])
    r = subprocess.run([EM + 'wasm-opt', base + '.0.wasm', '--log-execution', '--instrument-memory', '-g', '-o', base + '.wasm'], capture_output=True, text=True)
    if r.returncode:
        return (p, 'opt: ' + r.stderr[:600])
    json.dump({'unit': p, 'funcs': funcs, 'data': data, 'exts': exts, 'sizes': sizes}, open(base + '.json', 'w'))
    for x in ('.o', '.0.wasm'):
        os.unlink(base + x)
    return (p, None)
def build(tree, out, symbols, inl=(), filt=''):
    """build the units of TREE (a game/ directory) whose path contains FILT; returns the failures"""
    tree, out = os.path.abspath(tree), os.path.abspath(out)
    os.makedirs(out, exist_ok=True)
    jobs = [(tree, out, p, f) for p, f in units(tree, filt)]
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 4) - 4), initializer=loadsyms, initargs=(symbols, inl)) as ex:
        res = list(ex.map(job, jobs))
    return len(jobs), [(p, e) for p, e in res if e]


def inlines(*outs):
    """addresses that are a header inline in at least one of the built trees"""
    keys = set()
    for o in outs:
        for f in os.listdir(o):
            if f.endswith('.json'):
                for v in json.load(open(os.path.join(o, f)))['funcs'].values():
                    if v['lo'] and re.match(r'8[0-9a-f]{7}$', v['key']):
                        keys.add(v['key'])
    return keys
