// What the skier wears. Chosen on the Skier screen and saved in this browser.
export const COLOURS = {
  jacket: ['Jacket', '#e5332a'], trim: ['Trim', '#ffffff'], pants: ['Trousers', '#1b2f4b'], hat: ['Headgear', '#ffc21a'], goggles: ['Goggles', '#7fd4ff'],
  gloves: ['Gloves', '#1a2233'], boots: ['Boots', '#2a3346'], skis: ['Skis', '#1d6fd1'], scarf: ['Scarf', '#ffb800'], pack: ['Backpack', '#3b4a63'], skin: ['Skin', '#e8b48f'],
};
export const CHOICES = {
  head: ['Headgear', { helmet: 'Helmet', mohawk: 'Helmet with crest', beanie: 'Beanie', bobble: 'Bobble hat' }],
  pattern: ['Jacket style', { plain: 'Plain', stripes: 'Stripes', halves: 'Two halves', shoulders: 'Shoulders' }],
};
export const EXTRAS = { scarfOn: ['Scarf', false], packOn: ['Backpack', false] };

// Accepts anything and returns a full look.
export function cleanLook(raw) {
  const from = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [k, [, def]] of Object.entries(COLOURS)) out[k] = /^#[\da-f]{6}$/i.test(from[k]) ? from[k].toLowerCase() : def;
  for (const [k, [, all]] of Object.entries(CHOICES)) out[k] = Object.hasOwn(all, from[k]) ? from[k] : Object.keys(all)[0];
  for (const [k, [, def]] of Object.entries(EXTRAS)) out[k] = typeof from[k] === 'boolean' ? from[k] : def;
  out.number = /^\d{1,2}$/.test(from.number) ? String(from.number) : '';
  return out;
}

export function randomLook() {
  const hue = Math.random() * 360;
  const hex = (h, s, l) => {
    const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
    return '#' + f(0) + f(8) + f(4);
  };
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  const bright = (turn) => hex((hue + turn) % 360, 0.55 + Math.random() * 0.4, 0.42 + Math.random() * 0.2);
  const other = any([120, 180, 210]);
  return cleanLook({
    jacket: bright(0), trim: any(['#ffffff', bright(other), '#12263d']), pants: any([hex(hue, 0.35, 0.2), '#1b2f4b', '#e6eaf2', bright(other)]), hat: bright(other),
    goggles: any(['#7fd4ff', '#ffb43d', '#ff6f91', '#8bffb0']), gloves: any(['#1a2233', bright(other)]), boots: any(['#2a3346', '#f1f4f9', bright(0)]), skis: bright(any([0, other])),
    scarf: bright(other), pack: any(['#3b4a63', bright(30)]), skin: any(['#f3cfb3', '#e8b48f', '#c98d62', '#93603d', '#5f3b26']),
    head: any(Object.keys(CHOICES.head[1])), pattern: any(Object.keys(CHOICES.pattern[1])), scarfOn: Math.random() < 0.4, packOn: Math.random() < 0.4, number: String(1 + Math.floor(Math.random() * 99)),
  });
}
