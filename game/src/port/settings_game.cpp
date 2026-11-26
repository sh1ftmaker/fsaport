// Deluxe: the port's SETTINGS menu (docs/SETTINGS.md), the part that looks at
// the game. Read only: nothing here writes game state.
//
// The page offers its SETTINGS entry beside two of the game's own menus, and
// only while that menu is waiting for input:
//
//   1  the main menu (GameMode_804B0688, "gamemode.blo": Hyrulean Adventure,
//      Shadow Battle, Options) in its entry state (mState 1) while it is the
//      screen in charge (field_0x68 2). Its cursor is field_0x9e (0 Hyrulean
//      Adventure, 1 Shadow Battle, 3 Options; 2 is skipped, Navi Trackers).
//      That state reads A / Start, B, Up and Down only (fn_803DEC44), so Left
//      and Right are free for the port's entry.
//   2  the pause menu in its input state. Which object it is depends on
//      gGameRoot_8053AAF8->field_0x7f (cls_804AE9B0, tu_8037ACC4.cpp): set,
//      CollectScreen_804B1D58 ("collect.blo": the adventure's Status screen,
//      the sword, the Force Gems, Continue / Choose an Area / Choose a Game;
//      state field_0xfa 5, cursor field_0xf8); clear, PauseScreen_804B1DA8
//      ("pause.blo"; state field_0x1e 5, cursor field_0x1c). Both have rows
//      0-2 and in that state read Up, Down (no wrap: Down on the last row does
//      nothing), A / Start and B (fn_8044F680, fn_80453B14); not Left / Right.
//
// Neither state reads Z, which opens SETTINGS directly.
#include "game/GameGlobals.h"
#include "game/cls_804B1D58.h"
#include "game/cls_804B1DA8.h"
#include "game/game_mode_803DAC3C.h"

// 0: neither menu; 1: the main menu; 2: the pause menu. *cursor: the game's
// cursor there.
extern "C" int fsa_settings_game_where(int* cursor) {
    CollectScreen_804B1D58* status = lbl_8053AF40;
    if (status != NULL && status->field_0xfa == 5) {
        *cursor = status->field_0xf8;
        return 2;
    }
    PauseScreen_804B1DA8* pause = lbl_8053AF48;
    if (pause != NULL && pause->field_0x1e == 5) {
        *cursor = pause->field_0x1c;
        return 2;
    }
    GameMode_804B0688* menu = lbl_8053ADD0;
    if (menu != NULL && menu->mState == 1 && menu->field_0x68 == 2) {
        *cursor = menu->field_0x9e;
        return 1;
    }
    *cursor = -1;
    return 0;
}

// Tests and diagnostics: the pause menus' states (0: pause.blo, 2: collect.blo;
// -1: none) and the main menu's (mState * 16 + field_0x68; -1: none).
extern "C" int fsa_settings_game_debug(int which) {
    if (which == 2)
        return lbl_8053AF40 != NULL ? lbl_8053AF40->field_0xfa : -1;
    if (which == 0)
        return lbl_8053AF48 != NULL ? lbl_8053AF48->field_0x1e : -1;
    return lbl_8053ADD0 != NULL ? lbl_8053ADD0->mState * 16 + lbl_8053ADD0->field_0x68 : -1;
}
