// Small line drawings: piece types, and the outline of a whole run seen from above.
const svg = (body) => `<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export function pieceIcon(p) {
  const flip = p.dir === -1 ? ' transform="translate(32 0) scale(-1 1)"' : '';
  switch (p.type) {
    case 'straight': return svg('<path d="M16 27V5"/>');
    case 'turn': return svg(`<path${flip} d="M9 27V20a10 10 0 0 1 10-10h7"/>`);
    case 'jump': return svg('<path d="M3 21c5 0 7-2 10-7"/><path d="M20 22l9 4"/><path stroke-dasharray="1 5" d="M14 11c4-3 7 2 8 8"/>');
    case 'bumps': return svg('<path d="M3 20c3-9 6-9 8.700 0s5.700 9 8.700 0 5.500-8 8.600 0"/>');
    case 'slalom': return svg('<path d="M6 27h20M10 27l6-21 6 21M12.500 18h7"/>');
    case 'rocks': return svg('<path d="M3 26l4-11 7-3 6 6 1 8zM17 15l4-5 6 4 2 12h-8"/>');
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
