// The four keys that ski, as arrows or as WASD. Those go by where they are on the keyboard, so they
// are in the same place on every layout, and with Shift or Caps Lock on.
const DIRS = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down',
};
const LETTERS = { a: 'left', d: 'right', w: 'up', s: 'down' }; // for keyboards on screen, which only tell the letter

// 'left', 'right', 'up', 'down' or undefined.
export const dirOf = (e) => DIRS[e.key] || DIRS[e.code] || (e.code ? undefined : LETTERS[e.key?.toLowerCase()]);
