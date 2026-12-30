"""Replacements that make the decomp's sources compile with clang against the port's libraries.

tools/behaviour_diff.py applies them to the decomp trees it prepares; the port has its own version
of each. (file under game/, old text, new text). None changes behaviour. An entry whose old text is
gone is reported and skipped; it needs an update if the unit then fails to build.
"""

FIXUPS = [
    # const operands
    ('libs/sdk/include/JSystem/JGeometry/Vec.h',
     'TVec3 operator-(const TVec3 &operand)\n', 'TVec3 operator-(const TVec3 &operand) const\n'),
    # case labels that jump over a local with a constructor: give the local a block
    ('src/game/act_door.cpp',
     '        JGeometry::TVec3f right(16.0f + field_0x258.x, field_0x258.y, field_0x258.z);\n',
     '        { JGeometry::TVec3f right(16.0f + field_0x258.x, field_0x258.y, field_0x258.z);\n'),
    ('src/game/act_door.cpp',
     '        field_0x230 = 0xE;\n        break;\n    case 0xE:', '        field_0x230 = 0xE; }\n        break;\n    case 0xE:'),
    ('src/game/act_thwomp_launch_npc.cpp',
     '        JGeometry::TVec3f diff;\n        f32 dist;\n', '        { JGeometry::TVec3f diff;\n        f32 dist;\n'),
    ('src/game/act_thwomp_launch_npc.cpp',
     '            field_0x248 = 3;\n        }\n        break;\n    case 3:', '            field_0x248 = 3;\n        } }\n        break;\n    case 3:'),
    # the port's libraries define these already
    ('src/game/act_ganon.cpp',
     'template <> template <> JGeometry::TVec3f::TVec3(f32 x, f32 y, f32 z) {\n    set(x, y, z);\n}\n', ''),
    ('src/game/tu_80021840.cpp', 'createJASInstance(', '// createJASInstance('),
    # signatures the port widened
    ('src/game/card_mgr_803B9940.cpp', 'CARDInit();', 'CARDInit("G4SE", "01");'),
    ('src/game/tile_map_802F5040.cpp',
     'mHeightGrid_0x100[mHeightGridIndex_0x2388], sizeof(JGeometry::TVec3f));',
     'mHeightGrid_0x100[mHeightGridIndex_0x2388], 65 * 65 * sizeof(JGeometry::TVec3f), sizeof(JGeometry::TVec3f), true);'),
    ('src/game/tile_map_802F5040.cpp',
     'mHeightGridColors_0x108[mHeightGridIndex_0x2388], sizeof(JUtility::TColor));',
     'mHeightGridColors_0x108[mHeightGridIndex_0x2388], 65 * 65 * sizeof(JUtility::TColor), sizeof(JUtility::TColor), true);'),
    ('src/game/tile_map_802F5040.cpp',
     'mTileTexCoords_0x110, sizeof(JGeometry::TVec2f));',
     'mTileTexCoords_0x110, 0x1000 * sizeof(JGeometry::TVec2f), sizeof(JGeometry::TVec2f), true);'),
    # BE<u32> against an int
    ('src/game/tu_801CB270.cpp', '!= 0 ? timg->mImageDataOffset : 0x20', '!= 0 ? (u32)timg->mImageDataOffset : 0x20'),
    # game data, which neither repository has
    ('src/game/tu_80400DC4.cpp',
     'static const u8 lbl_80479CA0[0x260] = {\n#include "assets/game/tu_80400DC4/msg_data.inc"\n};',
     'extern const u8 lbl_80479CA0[0x260];'),
    ('src/game/tu_80400DC4.cpp',
     'static const u8 lbl_80479F00[0x12260] = {\n#include "assets/game/tu_80400DC4/font_data.inc"\n};',
     'extern const u8 lbl_80479F00[0x12260];'),
]
