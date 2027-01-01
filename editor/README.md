# The level editor

https://sh1ftmaker.github.io/fsaport/editor/ edits the stage files of *The
Legend of Zelda: Four Swords Adventures* (`GC4Sword_usa/Boss/boss*.arc`) in the
browser: the map of each stage, its rooms, their tiles and their actors. It
reads the stages and the game's pictures from your own disc image (the one kept
by the port's page, or one you choose), uploads nothing, and saves the edited
stage as a file.

## Whose work it is

The stage format, the drawing and every name and description are
[FSALib and FSALib.Rendering](https://github.com/Venomalia/EFSAdvent) by
Venomalia (MIT license), the libraries behind **EFSAdvent**, the level editor
for Windows. Jaytheham made the first EFSAdvent and did most of the original
research. Here the two libraries are compiled to WebAssembly behind a new page;
no code of the Windows editor itself is used (it has no license), and none of
the game files in its repository.

EFSAdvent can do more: Tiled import and export, stamps, and a sprite converter.

## Parts

| File | What it is |
|---|---|
| `Api.cs`, `Editor.csproj` | the calls the page makes into the libraries |
| `fsalib.patch` | changes to the libraries, each with its reason |
| `web/` | the page |
| `tools/build_editor.sh` | fetches the libraries at a fixed commit, patches, builds the folder for the site |
| `tools/check_editor_data.py` | proves that nothing from the disc is in it |

```sh
FSA_CHECK_DISC=path/to/G4SE01.iso tools/build_editor.sh build/site-editor
python3 -m http.server -d build/site-editor     # http://localhost:8000/
FSA_PAGES_PATH=editor tools/publish_pages.sh build/site-editor
```

## GBA rooms

A room has the TV screen and up to seven GBA screens (caves, houses, the Shadow
World). The strip under the room shows those in use; the Map tab lists all of
the stage's, with how players get in. Green marks lead to another screen,
orange rings are where players arrive: click a mark to see the other end, drag
a ring to move it. "New GBA room" makes one, plain or copied from another in
the stage, with its way in and out. `web/links.js` holds how the game stores
these ways (the actors `WARP`, `CIRC`, `MJGR` and `FALL`).

## Playing an edited stage

**Play** runs the open room in the port's page, over the editor: the page gets
the disc image and the stage as it stands (`?edited=1`, `fsaDiscReplace` in
`platform/web/fsa_disc.js`), and the memory card stays out of it (`?nosave=1`).
From a GBA room, the copy that is played has a hole under the players that
leads there. A stage the game's own list does not have is played as number 090.
The Shadow Battle maps (`boss500`) start at the title screen. It needs the
whole disc image, and `../deluxe/` beside the editor.

In Dolphin: extract your disc, replace the stage in
`files/GC4Sword_usa/Boss/`, and open the extracted `sys/main.dol`.

## Saved files

Opening and saving each of the 77 stages on the disc gives back every room file
and every picture unchanged, byte for byte. What differs: 32 map tables get a
tenth value, 0, that the game does not read; five rooms of `boss202` that have
actors but no tile files get empty ones; three leftovers under names the game
never asks for (such as `d_oldmap042_06_2`) are dropped; and the actors of a
room you changed are sorted by place.
`boss991.arc` is not offered: it bundles 17 maps that are also on the disc one
by one.
