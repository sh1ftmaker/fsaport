// Deluxe: the port's SETTINGS menu (docs/SETTINGS.md), the part in the pad
// read. The menu itself is the page's (platform/web/settings.js); while it is
// open the page stops the game's clock (fsaClock.pause), so the game is frozen
// between two frames and nothing in it changes.
//
// This file gives the pad a way in from two of the game's own menus
// (game/src/port/settings_game.cpp says which, and why these inputs are free
// there):
//
//   main menu   the cursor on Options, then Left: the port's SETTINGS entry
//               (drawn by the page left of Options) is selected. Right, Up,
//               Down or B go back to Options; A or Start opens SETTINGS.
//   pause menu  the cursor on the last row, then Down or Left: the SETTINGS
//               entry left of that row is selected. Up, Right or B go back;
//               A or Start opens it.
//   both        Z opens SETTINGS at once.
//
// While the port's entry is selected the game gets neutral pads (it would
// otherwise take A as a choice of its own row). After the menu closes, the
// pads stay neutral until every button and stick is released
// (fsa_settings_mute), so the press that closed it does not reach the game.
//
// Nothing here runs when a harness script or replay drives the pads (their
// input replaces the live pads after this), and nothing changes any input
// unless the player selects the port's entry or presses Z on those two
// screens, so a game where nobody opens the menu is unchanged.
#include "platform.h"
#include "fsa_version.h"  // generated: tools/version.cmake

#include <dolphin/pad.h>
#include <emscripten.h>

#include <cstdlib>
#include <cstring>

extern "C" int fsa_settings_game_where(int* cursor);  // game/src/port/settings_game.cpp

namespace {
bool g_lit = false;    // the port's entry is selected
bool g_mute = false;   // neutral pads until everything is released
int g_where = 0, g_cursor = -1;
u16 g_prev[PAD_CHANMAX];  // buttons at the previous read, sticks as d-pad bits

constexpr u16 kDirs = PAD_BUTTON_UP | PAD_BUTTON_DOWN | PAD_BUTTON_LEFT | PAD_BUTTON_RIGHT;

// Buttons plus the main stick as d-pad bits (half way), so either moves.
u16 held(const PADStatus& p) {
  if (p.err != PAD_ERR_NONE)
    return 0;
  u16 b = p.button & (PAD_BUTTON_A | PAD_BUTTON_B | PAD_BUTTON_START | PAD_TRIGGER_Z | kDirs);
  if (p.stickX <= -50) b |= PAD_BUTTON_LEFT;
  if (p.stickX >= 50) b |= PAD_BUTTON_RIGHT;
  if (p.stickY >= 50) b |= PAD_BUTTON_UP;
  if (p.stickY <= -50) b |= PAD_BUTTON_DOWN;
  return b;
}

bool neutral(const PADStatus& p) {
  return p.err != PAD_ERR_NONE ||
         ((p.button & 0x1F7F) == 0 && std::abs(p.stickX) < 30 && std::abs(p.stickY) < 30 &&
          std::abs(p.substickX) < 30 && std::abs(p.substickY) < 30 && p.triggerLeft < 40 && p.triggerRight < 40);
}

void zero(PADStatus* status) {
  for (int i = 0; i < PAD_CHANMAX; i++) {
    PADStatus& p = status[i];
    if (p.err != PAD_ERR_NONE)
      continue;
    s8 err = p.err;
    memset(&p, 0, sizeof(p));
    p.err = err;
  }
}

// A press the port took: neutral pads from here until everything is let go,
// so the game never sees the rest of it as a press of its own (the game takes
// a button down after an up as a new press).
void swallow(PADStatus* status) {
  zero(status);
  g_mute = true;
}

void open(const char* how) {
  EM_ASM({ if (Module.fsaSettingsOpen) Module.fsaSettingsOpen(UTF8ToString($0), $1); }, how, g_where);
}
}  // namespace

extern "C" {

// fsa_pad_after_read, after the page's pads and before the harness / netplay.
void platform_settings_pads(PADStatus* status) {
  if (platform_harness_drives())
    return;
  u16 now[PAD_CHANMAX], pressed = 0;
  for (int i = 0; i < PAD_CHANMAX; i++) {
    now[i] = held(status[i]);
    pressed |= now[i] & ~g_prev[i];
    g_prev[i] = now[i];
  }
  if (g_mute) {
    bool all = true;
    for (int i = 0; i < PAD_CHANMAX; i++)
      all = all && neutral(status[i]);
    if (all)
      g_mute = false;
    else {
      zero(status);
      return;
    }
  }
  g_where = fsa_settings_game_where(&g_cursor);
  if (!g_where) {
    g_lit = false;
    return;
  }
  if (!g_lit) {
    if (pressed & PAD_TRIGGER_Z) {
      swallow(status);
      open("z");
      return;
    }
    if ((g_where == 1 && g_cursor == 3 && (pressed & PAD_BUTTON_LEFT)) ||
        (g_where == 2 && g_cursor == 2 && (pressed & (PAD_BUTTON_DOWN | PAD_BUTTON_LEFT)))) {
      g_lit = true;
      swallow(status);
    }
    return;
  }
  // The port's entry is selected: the game sees nothing.
  zero(status);
  if (pressed & (PAD_BUTTON_A | PAD_BUTTON_START | PAD_TRIGGER_Z)) {
    swallow(status);
    open("pad");
  } else if (pressed & (PAD_BUTTON_B | PAD_BUTTON_UP | PAD_BUTTON_RIGHT | (g_where == 1 ? PAD_BUTTON_DOWN : 0))) {
    g_lit = false;
    swallow(status);
  }
}

// For the page, each animation frame: bits 0-3 where (0 none, 1 the main menu,
// 2 the pause menu), 4-11 the game's cursor there, bit 12 the port's entry is
// selected, bit 13 the pads are held neutral until released.
EMSCRIPTEN_KEEPALIVE u32 fsa_settings_state() {
  g_where = fsa_settings_game_where(&g_cursor);
  if (!g_where)
    g_lit = false;
  return (u32)g_where | ((u32)(g_cursor & 0xFF) << 4) | (g_lit ? 1u << 12 : 0) | (g_mute ? 1u << 13 : 0);
}

extern "C" int fsa_settings_game_debug(int which);
EMSCRIPTEN_KEEPALIVE int fsa_settings_debug(int which) { return fsa_settings_game_debug(which); }

// The page: select / deselect the port's entry (a pointer over it).
EMSCRIPTEN_KEEPALIVE void fsa_settings_select(int on) { g_lit = on != 0 && g_where != 0; }

// The page, when the menu closes: neutral pads until everything is released.
EMSCRIPTEN_KEEPALIVE void fsa_settings_mute() {
  if (!platform_harness_drives())
    g_mute = true;
}

// SETTINGS > ABOUT: "commit branch date" of this build.
EMSCRIPTEN_KEEPALIVE const char* fsa_version() {
  return FSA_VERSION_COMMIT " " FSA_VERSION_BRANCH " " FSA_VERSION_DATE;
}

}  // extern "C"
