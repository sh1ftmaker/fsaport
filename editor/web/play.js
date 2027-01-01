// Plays the open stage in the browser game (../deluxe/, platform/web), in a
// window over the editor. The game page takes the disc image and the stage from
// window.fsaEditedStage (?edited=1); the disc image itself is not changed, and
// nothing is saved to the player's memory card (?nosave=1).

// The stages the game can jump to, as it numbers them: four to a world
// (game_root_80134C04.cpp).
const SLOTS = [[10, 11, 200, 13], [20, 21, 201, 23], [30, 31, 202, 33], [40, 41, 203, 43], [50, 51, 204, 53], [60, 61, 205, 63],
  [70, 71, 206, 73], [80, 207, 81, 83], [2, 1, 0, 990], [4, 5, 6, 991], [7, 8, 9, 992], [90, 91, 92, 93], [94, 95, 96, 97]];
// A stage without a number of its own there is played in place of this one.
const SPARE = 90;

/** {index, jump}: the number to play stage `index` as, and the page's ?stage=. */
export function slotOf(index) {
  const find = (n) => { for (const [w, row] of SLOTS.entries()) if (row.includes(n)) return `${w}-${row.indexOf(n)}`; return null; };
  return find(index) ? { index, jump: find(index) } : { index: SPARE, jump: find(SPARE) };
}

export function showGame({ disc, path, bytes, jump }) {
  window.fsaEditedStage = { disc, path, bytes };
  closeGame();
  const frame = document.createElement('iframe');
  frame.title = 'The game';
  frame.allow = 'autoplay; fullscreen; gamepad';
  frame.src = `../deluxe/?edited=1&nosave=1&keyhelp=0${jump ? `&stage=${jump}` : ''}`;
  frame.onload = () => frame.contentWindow.focus();
  document.getElementById('playframe').append(frame);
}
export const closeGame = () => document.getElementById('playframe').replaceChildren();
