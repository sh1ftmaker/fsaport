// Memory card persistence: Aurora keeps the cards under /save/GC/ (see
// extern/aurora/lib/card/DolphinCardPath.cpp). /save is mounted as IDBFS,
// filled from IndexedDB before main() and written back every few seconds and
// when the page is hidden, so saves survive a reload. ?nosave=1 and online
// rooms (?room=CODE: every browser needs the same card) start with an empty
// card that is not written back.
Module.fsaSaveInit = function () {
  var log = function (s) { (window.fsaLog || console.log)('[save] ' + s); };
  var q = new URLSearchParams(location.search);
  var off = q.get('nosave') === '1' || !!q.get('room');
  try { FS.mkdir('/save'); } catch (e) { /* exists */ }
  if (off || typeof IDBFS === 'undefined') {
    try { FS.mkdir('/save/GC'); } catch (e) { /* exists */ }
    log(off ? 'nosave or a room: card kept in memory only' : 'no IDBFS: card kept in memory only');
    return Promise.resolve();
  }
  FS.mount(IDBFS, {}, '/save');
  var busy = false, again = false;
  function sync(why) {
    if (busy) { again = true; return; }
    busy = true;
    FS.syncfs(false, function (err) {
      busy = false;
      if (err) log('write failed (' + why + '): ' + err);
      if (again) { again = false; sync('queued'); }
    });
  }
  Module.fsaSaveSync = sync;
  return new Promise(function (resolve) {
    FS.syncfs(true, function (err) {
      if (err) log('load failed: ' + err);
      try { FS.mkdir('/save/GC'); } catch (e) { /* exists */ }
      var files = [];
      (function walk(dir) {
        FS.readdir(dir).forEach(function (n) {
          if (n === '.' || n === '..') return;
          var p = dir + '/' + n, st = FS.stat(p);
          if (FS.isDir(st.mode)) walk(p); else files.push(p + ' (' + st.size + ' bytes)');
        });
      })('/save');
      log(files.length ? 'loaded ' + files.join(', ') : 'no saved card yet');
      setInterval(function () { sync('timer'); }, 3000);
      addEventListener('pagehide', function () { sync('pagehide'); });
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') sync('hidden');
      });
      resolve();
    });
  });
};

// SETTINGS > DISC & SAVES (settings.js, docs/SETTINGS.md): the files of the
// memory cards, and a backup of them as one JSON file
// {"fsaport-saves": 1, "files": {path: base64}} that can be put back.
Module.fsaSaveFiles = function () {
  var out = [];
  try {
    (function walk(dir) {
      FS.readdir(dir).forEach(function (n) {
        if (n === '.' || n === '..') return;
        var p = dir + '/' + n, st = FS.stat(p);
        if (FS.isDir(st.mode)) walk(p); else out.push({ path: p, size: st.size, mtime: +st.mtime });
      });
    })('/save');
  } catch (e) { /* not mounted yet */ }
  return out;
};
Module.fsaSaveExport = function () {
  var files = {};
  Module.fsaSaveFiles().forEach(function (f) {
    var b = FS.readFile(f.path), s = '';
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    files[f.path] = btoa(s);
  });
  return JSON.stringify({ 'fsaport-saves': 1, files: files });
};
// Writes the files of a backup over the card's (and keeps them: IndexedDB).
// The game reads a card when it mounts it, so the page reloads after this.
Module.fsaSaveImport = function (text) {
  var o = JSON.parse(text);
  if (!o || o['fsaport-saves'] !== 1 || !o.files) throw new Error('not an fsaport save backup');
  var n = 0;
  Object.keys(o.files).forEach(function (p) {
    if (!/^\/save\/[\w .\/-]+$/.test(p) || p.indexOf('..') >= 0) return;
    var parts = p.split('/'), dir = '';
    for (var i = 1; i < parts.length - 1; i++) { dir += '/' + parts[i]; try { FS.mkdir(dir); } catch (e) { /* exists */ } }
    var s = atob(o.files[p]), b = new Uint8Array(s.length);
    for (var j = 0; j < s.length; j++) b[j] = s.charCodeAt(j);
    FS.writeFile(p, b);
    n++;
  });
  return new Promise(function (resolve, reject) {
    if (!Module.fsaSaveSync) { resolve(n); return; }  // nosave: kept in memory only
    FS.syncfs(false, function (err) { if (err) reject(err); else resolve(n); });
  });
};
