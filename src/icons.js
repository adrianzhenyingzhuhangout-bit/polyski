// Small line drawings: piece types, and the outline of a whole run seen from above.
const svg = (body) => `<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export function pieceIcon(p) {
  const flip = p.dir === -1 ? ' transform="translate(32 0) scale(-1 1)"' : '';
  switch (p.type) {
    case 'straight': return svg('<path d="M16 27V5"/>');
    case 'turn': return svg(`<path${flip} d="M9 27V20a10 10 0 0 1 10-10h7"/>`);
    case 'jump': return svg('<path d="M3 21c5 0 7-2 10-7"/><path d="M20 22l9 4"/><path stroke-dasharray="1 5" d="M14 11c4-3 7 2 8 8"/>');
    case 'bumps': return svg('<path d="M3 20c3-9 6-9 8.700 0s5.700 9 8.700 0 5.500-8 8.600 0"/>');
    case 'loop': return svg('<path d="M3 26h16a9.500 9.500 0 1 0-6 0h16"/>');
    case 'checkpoint': return svg('<path d="M6 28V7h20v21M6 13h20"/>');
    default: return '';
  }
}

export function runOutline(course) {
  const pts = course.samples.filter((_, i) => i % 6 === 0).map((s) => [s.p.x, s.p.z]);
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), z0 = Math.min(...zs);
  const size = Math.max(Math.max(...xs) - x0, Math.max(...zs) - z0, 1);
  const ox = (size - (Math.max(...xs) - x0)) / 2, oz = (size - (Math.max(...zs) - z0)) / 2;
  const d = pts.map(([x, z], i) => `${i ? 'L' : 'M'}${(((x - x0 + ox) / size) * 40 + 4).toFixed(1)} ${(((z - z0 + oz) / size) * 40 + 4).toFixed(1)}`).join('');
  return `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
}

// Difficulty signs: green circle, blue square, black diamond, two black diamonds. Levels without one get a dot.
export function gradeIcon(grade) {
  const [w, shape, fill] = {
    green: [24, '<circle cx="12" cy="12" r="9"/>', '#1f9d55'], blue: [24, '<path d="M4 4h16v16H4z"/>', '#1d6fd1'],
    single: [24, '<path d="M12 2l10 10-10 10L2 12z"/>', '#0b1522'], double: [36, '<path d="M10 3.500l8.500 8.500-8.500 8.500L1.500 12zM26 3.500l8.500 8.500-8.500 8.500-8.500-8.500z"/>', '#0b1522'],
  }[grade] || [24, '<circle cx="12" cy="12" r="6"/>', '#8a9bb0'];
  return `<svg class="grade" viewBox="0 0 ${w} 24" style="width:${w}px" aria-hidden="true" fill="${fill}" stroke="#fff" stroke-width="2.500" stroke-linejoin="round">${shape}</svg>`;
}
