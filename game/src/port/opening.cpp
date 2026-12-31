// Deluxe: skipping the opening (docs/MULTIPLAYER.md "Skipping and fast-forward").
// Port code only; no game unit is changed.
//
// A new file starts the game's opening, stage 8 level 3 (AdvEntryScreen's
// pool_80543680): the prologue, Zelda and the maidens, Vaati, some five minutes
// that the game itself offers no way past until the file has seen them. Here
// holding START for a second skips it: exactly what the opening's own last
// step does (VaatiCutscene_8049D940::fn_80115F9C, case 11): the file has seen
// it, the area map comes next, the first area is chosen.
//
// It is read from the four pads after the harness and the netplay timeline
// (platform/input.cpp), so in an online room every browser skips at the same
// read, and a recorded session replays it.
#include "game/GameGlobals.h"
#include "game/GameState.h"
#include "game/save_data_803B8C74.h"
#include <dolphin/pad.h>

extern "C" void fsa_diag(const char* name, const char* json);

namespace {
const s32 kHoldReads = 60;
s32 sHeld = 0;        // reads START has been held
bool sMute = false;   // skipped: START stays hidden from the game until let go
bool sFast = false;   // R held on some pad (the page fast-forwards)

// The opening is running: its stage, built, with no change of mode under way.
bool opening() {
    GameRoot_8049EF20* r = gGameRoot_8053AAF8;
    return r != NULL && gPlayerManager_8053AC90 != NULL && r->field_0x4c == 7 && r->field_0x58 == 0 &&
           r->field_0xfd == 0 && r->field_0x7f != 0 && lbl_80529DEC.mStage_0x118 == 8 &&
           lbl_80529DEC.mLevel_0x11c == 3;
}

void skip() {
    lbl_8050EC80.getCurrentFile().field_0x65 |= 1;
    lbl_80529DEC.field_0x237 = 6;
    lbl_80529DEC.mStage_0x118 = 0;
    lbl_80529DEC.mLevel_0x11c = 0;
    gGameRoot_8053AAF8->fn_80136798(6, 0);
    fsa_diag("opening", "{\"opening\":\"skipped\"}");
    OSReport("[opening] skipped\n");
}
}  // namespace

extern "C" {

void fsa_opening_pads(PADStatus* status) {
    bool start = false;
    sFast = false;
    bool on = opening();
    if (!on && !sMute) {
        sHeld = 0;
        return;
    }
    for (s32 i = 0; i < PAD_CHANMAX; i++) {
        if (status[i].err != PAD_ERR_NONE) {
            continue;
        }
        start = start || (status[i].button & PAD_BUTTON_START);
        sFast = sFast || (on && ((status[i].button & PAD_TRIGGER_R) || status[i].triggerRight > 150));
        status[i].button &= ~PAD_BUTTON_START; // the opening does not read it; the map after it would
    }
    if (sMute) {
        sMute = start;
        return;
    }
    sHeld = start ? sHeld + 1 : 0;
    if (sHeld >= kHoldReads) {
        sHeld = 0;
        sMute = true;
        skip();
    }
}

// For the page (platform/web/fsa_skip.js): bit 0 the opening is running, bit 1
// R is held, bits 8-15 how far START has been held (0-255 = skipped).
__attribute__((used, visibility("default"))) u32 fsa_opening_state() {
    if (!opening()) {
        return 0;
    }
    return 1u | (sFast ? 2u : 0) | (u32)(sHeld * 255 / kHoldReads) << 8;
}

}  // extern "C"
