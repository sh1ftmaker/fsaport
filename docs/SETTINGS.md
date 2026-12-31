# SETTINGS: the port's menu (branch `deluxe`)

katam-port has a SETTINGS screen in its front end and on its pause menu
(`katamport/port` fd72fc2, f56e71c, 32b6005, 9e2e87b, 3396536): every option
of the port in sections, driven by the pad, kept per device. This is the same
for Four Swords Adventures: one menu with every option the page had (buttons,
the roster, URL parameters), reachable from the game's main menu and pause
menu, from the keyboard, and from one small button on the page.

Conventions as in MULTIPLAYER.md: **verified** = run in this branch's build
(the run is named), **read** = from the code only.

![the main menu: the port's SETTINGS entry, selected, left of Options](settings/main-menu-entry.jpg)

## How it is put together

| Part | File | What |
|---|---|---|
| The menu | `platform/web/settings.js` | Sections, drawing, input (pad, keyboard, touch), storage, the entry drawn beside the game's menus. Loaded by `index.html` before `fsa.js`; `window.fsaSettings`. |
| The pause | `platform/web/fsa_sched.js` | `fsaClock.pause(on)`: no retrace and no alarm is delivered while paused. |
| The sound | `platform/web/fsa_audio.js` | `hold(on)` suspends the AudioContext while paused; `setVolume`, `setMuted`. |
| The pad's way in | `platform/settings.cpp` | At each pad read (live pads only, before the harness and netplay see them): the SETTINGS entry selected / opened from the game's menus, Z, swallowing the presses it takes. |
| Where the game is | `game/src/port/settings_game.cpp` | Read-only: is the main menu or a pause menu waiting for input, and where is its cursor. |
| Devices | `platform/web/fsa_coop.js`, `fsa_pads.js` | Remapping, dead zone, face layout, rumble, most players, the roster, the GBA views, all live. |
| Saves | `platform/web/fsa_save.js` | The card's files, a JSON backup and its restore. |
| Version | `tools/version.cmake` -> `fsa_version()` | The commit, branch and date, refreshed at every build. |

### Why a port-drawn entry beside the game's menus, not a row inside them

The game's menus are J2D screens loaded from BLO files on the disc
(`gamemode.blo`, `collect.blo`, `pause.blo`). Their rows are pictures (BTI
textures with the lettering painted in, e.g. `kk_pCselect_01.bti`), not text
panes, and their cursor logic is decompiled game code with fixed row counts
(`fn_803DEC44`: entries 0, 1, 3 with wrap-around; `fn_8044F680` /
`fn_80453B14`: rows 0-2, no wrap). A fourth row inside them would need a new
pane and texture in the screen (built at run time, since the BLOs come from the
player's disc), and a change to the decompiled cursor code; the pane colours
the cursor sets are game memory, which netplay hashes and snapshots, so any
port-side write there would have to be deterministic across browsers.

Instead the page draws the entry over the picture, in the game's style, at
the place the game's screen leaves free, and `platform/settings.cpp` gives the
pad a way to it **through inputs those menu states do not read** (read from
the decomp):

| Screen | Game object (state, cursor) | Inputs the state reads | The way to SETTINGS |
|---|---|---|---|
| Main menu (Hyrulean Adventure, Shadow Battle, Options) | `GameMode_804B0688` (`mState` 1 with `field_0x68` 2; `field_0x9e`) | A / Start, B, Up, Down (`fn_803DEC44`) | cursor on Options, **Left**: the entry left of Options is selected; Right / Up / Down / B give the focus back; A / Start open SETTINGS |
| Adventure pause (Status: Continue, Choose an Area, Choose a Game) | `CollectScreen_804B1D58` (`field_0xfa` 5; `field_0xf8`), when `gGameRoot_8053AAF8->field_0x7f` is set (Hyrulean Adventure) | A / Start, B, Up, Down; Down on the last row does nothing (`fn_8044F680`) | cursor on the last row, **Down or Left**: the entry left of that row; Up / Right / B back; A / Start open |
| Shadow Battle pause | `PauseScreen_804B1DA8` (`field_0x1e` 5; `field_0x1c`), `field_0x7f` clear | the same (`fn_80453B14`) | the same (read, not run: the entry's place on that screen is a guess) |
| All three | | none of them reads Z | **Z** opens SETTINGS at once |

While the entry has the focus the game gets neutral pads (otherwise A would
also choose the game's own row) and the page shades the game's lit row, so
only one thing looks selected. Every press the port takes is swallowed until
all buttons and sticks are let go: the game treats a button seen down after
an up as a new press, so letting the rest of a press through would have made
it one (found by the test: B taken by the port, then seen by the game at the
next read, went back to the title).

![the Status (pause) screen with the entry selected; the game's row shaded](settings/pause-entry.jpg)

Nothing in `platform/settings.cpp` runs when a harness script or replay
supplies the pads (`platform_harness_drives()`), and nothing changes any
input unless the player selects the entry or presses Z on those screens.

### The pause

While the menu is open the page stops delivering VI retraces and OS alarms
(`fsaClock.pause(true)`): every game thread ends up blocked where it waits for
the next retrace, and nothing in the game runs until the menu closes, when
the clock is re-armed from the current time. The sound is suspended at once
(`AudioContext.suspend`) and resumed after; the audio DMA is paced by the
queue's lead, so no burst of catch-up blocks follows. In lockstep (harness)
runs time is the retrace count, so the game's own clock does not move either.
In live play `OSGetTime` is the wall clock, as before.

**Online rooms** cannot wait for one player: there the menu does not pause.
The game keeps running and this browser's devices drive nobody while it is
open (the banner in the menu says so). katam-port went further (each player's
pause is a private fork of the game, its 509addf); not done here.

## Opening it

- The **Menu** button (top right; the page's other buttons, Picture, Pad,
  fullscreen, Log, Forget disc, moved into the menu).
- **Escape** or **F1**, anywhere (title, menus, play, the disc picker).
- The **SETTINGS entry** beside the main menu and the pause menus: the pad
  (above), the keyboard through the pad keys (A = left, S = down, Space = A),
  or a tap / click on it.
- **Z** on those screens.

In the menu: d-pad or left stick / arrows or WASD move, Left / Right change a
value (or tap the arrows), A / Enter / Space choose, B / Escape / Backspace go
back (B at the top closes), Start / F1 close. A gamepad is read by position
here (bottom button chooses, right button goes back; with GameCube face
positions the left one), never through the remapping, so a bad mapping cannot
lock anyone out. The presses that open and close it never reach the game.

![the top level](settings/menu-top.jpg)

## Sections

Every setting is kept per browser in `localStorage` (`fsaport.settings`, or
the key the setting always had); a URL parameter still wins for that visit
(and the row says so), without being stored. `fsaSettings.params()` gives the
page's parameters with the stored settings under them; `fsa_coop.js` reads its
options through it.

### PLAYERS

| Row | Values | Kept in | URL |
|---|---|---|---|
| P1-P4 | each player's device; choose P2-P4 (twice) to remove them | | |
| Add a player with the touch pad | (a gamepad joins with Start / Guide, `;` held the arrows player) | | |
| Most players | 1-4: joins stop there | `maxplayers` | `?maxplayers=` |
| Player list on screen | Auto (a few seconds after a change), Always, Never | `roster` | `?roster=` |
| GBA screens: in houses and caves | GameCube-drawn, Native, Off | `coopview` | `?coopview=gc\|native\|0` |
| GBA screens: where | Beside the picture (else corners), Corners | `coopviewpos` | `?coopviewpos=corners` |
| Online rooms > | in a room: its code, your seat, the players and their ping, Leave the room; else: Relay server (text), Seats in a new room (2-4), Create a room, Join a room (code) | `relay`, `seats` | `?relay=`, `?seats=` |

Creating or joining a room restarts the page into it (`?room=new&seats=N` /
`?room=CODE`, docs/NETPLAY.md); it asks for a second press first. Without a
relay (the static site) the rows say what is needed.

![PLAYERS](settings/menu-players.jpg)
![Online rooms](settings/menu-online.jpg)

### CONTROLS

| Row | Values | Kept in | URL |
|---|---|---|---|
| Remap buttons > | Keyboard (WASD), Keyboard (arrow keys), each kind of gamepad seen (Xbox / XInput, PlayStation, Switch Pro, Joy-Con, 8BitDo, others) | `fsaport.remap` | |
| Face buttons | By label, GameCube positions | `padface` | `?padface=` |
| Stick dead zone | 5-40 % | `deadzone` | `?deadzone=` |
| Rumble | On, Off; Test rumble | `rumble` (and `fsaRumble`) | `?rumble=0` |
| On-screen controller | Auto (touch screens), On, Off | `touch` (touch.js: `fsaport.touch`) | `?touch=` |
| Size | 80-130 % | `touchsize` | `?touchsize=` |
| Controller test | the `?padtest=1` view, over the menu (B closes it) | | |

**Remapping.** Each GameCube button (A B X Y Z L R START and the d-pad on a
gamepad; the directions of both sticks instead of the d-pad on a keyboard set) is a
row; choose it, then press the key or the controller button. Keyboard: the key
replaces every default key of that button and leaves whatever it did before.
Gamepads: per kind of controller (all Xbox pads share one mapping), any
control including the triggers (L / R stay analog when bound to a trigger);
`FsaPads.toGC` takes the map as `opts.map`. Reset to default per device. The
mapping applies while local co-op routes the devices (the default; not with
`?coop=0`, where Aurora reads them).

![CONTROLS](settings/menu-controls.jpg)
![Keyboard (WASD)](settings/menu-remap-kbA.jpg)
![CONTROLS from the pause menu](settings/pause-menu-controls.jpg)
![the controller test over the menu](settings/pad-test.jpg)

### DISPLAY

| Row | Values | Kept in | URL |
|---|---|---|---|
| Aspect ratio | 4:3, 16:10, 16:9, 21:9, Fill window | `fsaport.view` (view.js) | `?aspect=` |
| Zoom | 0.75x-2x | `fsaport.view` | `?zoom=` |
| At the edge of an area | Stay inside, Show beyond | `fsaport.view` | `?edge=` |
| Fullscreen | (a tap, click or key: browsers do not take it from a gamepad) | | |
| Scaling | Smooth, Sharp (`image-rendering: pixelated`) | `scaling` | `?scaling=sharp` |
| Whole-number scaling | the picture a whole multiple of its 480 lines | `intscale` | `?intscale=1` |

The picture rows drive `window.fsaView` (docs/VIEW.md); the game applies a
new aspect at its next frame, i.e. when the menu closes.

![DISPLAY](settings/menu-display.jpg)

### AUDIO

Volume (0-100 %, applied squared) and Mute, on the page's output gain
(`volume`, `mute`; `?volume=`, `?mute=1`). Music and effects come from the
game already mixed; separate volumes would mean changing JAudio's state in
game memory (below).

![AUDIO](settings/menu-audio.jpg)

### DISC & SAVES

The disc image (kept in this browser, from the server, or chosen for this
visit) and **Forget the disc**; the memory card's files with size and date;
**Back up the saves** (one `.json` with every file under `/save`) and **Restore
saves from a backup** (writes them, keeps them in IndexedDB, restarts the
page, since the game reads a card when it mounts it). With `?nosave=1` nothing
is kept and the row says so.

![DISC & SAVES](settings/menu-saves.jpg)

### ACCESSIBILITY

Menu text (Normal, Large), Menu contrast (Normal, High), Motion (Full,
Reduced: the menu and the entry do not move). The game's own screen shake and
flashes are not changed (below).

![ACCESSIBILITY](settings/menu-access.jpg)

### ABOUT

The version (`fsa_version()`: commit, branch, date), the browser's WebGPU and
JSPI, Licences (`THIRD_PARTY_LICENSES.txt` on the site, else the repository's
LICENSE), Read me, and the page's log (the old Log button).

![ABOUT](settings/menu-about.jpg)

On a phone (touch, landscape) the menu fills the screen and drops its button
hints:

![a phone: play with the Menu button](settings/phone-play.jpg)
![a phone: the menu](settings/phone-menu.jpg)
![a phone: DISPLAY](settings/phone-display.jpg)

## Verified

Build of this branch; `tools/serve.py --diag` on the main checkout's
`logs/diag-menu/`; own Xvfb and Chromium (CDP).

- **Nobody opens it = unchanged.** `stage_1_0.json` (`fast=1`, `nosave=1`) on
  deluxe 92efb5a (built from `git archive` in a scratch directory) and on this
  branch: sync 922 / 922, state 918 / 918 identical over 28,718 reads
  (`20261126-190920-3um3x9h0` vs `-191214-p8lodwdx`).
- **Opening and closing returns the exact game.** The same script with the
  menu opened three times during the run (Escape; `fsaSettings.open`; the
  pad's path `Module.fsaSettingsOpen`), settings changed while open (volume,
  scaling), each open 3-5 s: the read count stood still while open (5175 /
  10217 / 15239 before and after), and sync 922 / 922, state 918 / 918
  identical to both runs above (`-191500-hvrxu9k2`).
- **`tools/web_settings_test.mjs`** (fake Gamepad API pads over CDP, keyboard
  and touch as CDP input; 88 / 88 checks: `logs/settings/test/result.json` and its
  screenshots in the main checkout):
  - main menu: the pad reaches the entry (Up to Options, Left), A opens it,
    the game is paused (no pad read, no retrace for 1.5 s), the pad moves,
    enters a section, backs out, Start closes, the game runs again, the
    entry still has the focus, B gives it back to Options without the game
    going back; Escape opens, the keyboard navigates and closes; the keyboard
    reaches the entry (A key, Space); a tap on the entry, on a row, on the
    close button;
  - pause (Status) screen of stage 1-0: Down from the last row selects the
    entry, A opens, paused, the reads, the menu state word and the Status
    screen's state are the same before opening, while open (with settings
    changed) and after closing; Start closes back onto the entry, Up gives the
    focus back to the last row; Z (RB) opens; Escape; a tap;
  - every section has its rows; each setting changed through its row takes
    effect (the view, the canvas, the gain, the pad options, rumble, the
    touch pad and its size, most players, the roster, the GBA views, the menu's
    accessibility, a key binding captured from a key press, a pad binding from
    a pad press), is stored, and is back after a reload; `?deadzone`,
    `?volume`, `?aspect` win for a visit without replacing what is stored.
- `node tools/pads_test.mjs` 264 / 264 (the remap path added beside the old
  one) and `tools/web_pads_test.mjs` 35 / 35 on this build.
- Save backup and restore: a file written to the card, exported, deleted,
  restored byte for byte; a file that is not a backup is refused.

Not verified: a physical controller (none here), Firefox and Safari, the
Shadow Battle pause screen (needs a multiplayer battle), online rooms from the
menu (the rows only build the same `?room=` URLs the page took), fullscreen.

## Not done, and for the owner

- **Port-drawn entry vs a row inside the game's BLO menus** (above). The
  entry looks like the screen's own rows and is reached with the pad, but it
  is beside them, not in their cursor cycle. A real fourth row is possible
  (new pane, a texture rendered at run time from the game's font, the cursor
  functions changed under `FSA_PORT`), at the cost of game-code changes that
  netplay and the decomp diffs would see.
- **Escape / F1 open the menu anywhere, also mid-play**, and pause there. Is
  that wanted, or only from the game's menus?
- **Online rooms do not pause** (above). A per-player pause needs katam's
  fork approach.
- **Music / effects volumes and in-game accessibility** (screen shake,
  flashes): they live in the game (JAudio's volumes, the camera's shake, the
  effects' flashes) and would change game memory; skipped as risky. The game's
  own Options screen keeps its settings.
- **The roster** was always on screen; it now shows for a few seconds after a
  change (Auto). Always / Never are in PLAYERS.
- **Remapping is per kind of controller**, not per physical pad, and
  keyboards have no d-pad rows.
- **The touch pad's Auto** is this menu's: touch.js still stores its own
  on / off at every load.
- **Text rows** (relay address, room code) need a keyboard (on-screen or
  physical); a gamepad cannot type them.
- katam's **MAIN MENU** on the pause page is not added: the Status screen has
  Choose a Game already.
