// How a skier stands, and what each part of the body takes up. The skier you see is posed by this, and the
// simulation goes by the same pose to tell what hits what, so it only does plain sums in here.
import { Quaternion, Vector3 } from '../vendor/three.module.min.js';

export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const JOINTS = ['pelvis', 'chest', 'head', 'shL', 'shR', 'elL', 'elR', 'haL', 'haR', 'hipL', 'hipR', 'knL', 'knR', 'foL', 'foR', 'tipL', 'tipR', 'talL', 'talR'];
export const newJoints = () => Object.fromEntries(JOINTS.map((n) => [n, V()]));
export const LEG = 0.46;
export const ARM = 0.29;
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// The hitboxes: each is a rounded rod from one joint to another. `limb` is what it belongs to, and `kind`
// how much a knock there matters.
export const PARTS = [
  { a: 'pelvis', b: 'chest', r: 0.2, limb: 'body', kind: 'core' },
  { a: 'chest', b: 'head', r: 0.16, limb: 'head', kind: 'core' },
  ...['L', 'R'].flatMap((s) => [
    { a: 'tal' + s, b: 'tip' + s, r: 0.05, limb: 'leg' + s, kind: 'ski' },
    { a: 'fo' + s, b: 'kn' + s, r: 0.09, limb: 'leg' + s, kind: 'core' },
    { a: 'kn' + s, b: 'hip' + s, r: 0.11, limb: 'leg' + s, kind: 'core' },
    { a: 'sh' + s, b: 'el' + s, r: 0.08, limb: 'arm' + s, kind: 'arm' },
    { a: 'el' + s, b: 'ha' + s, r: 0.07, limb: 'arm' + s, kind: 'arm' },
  ]),
];

// On the snowmobile the machine takes the place of the legs and skis.
export const RIDER = [
  ...PARTS.filter((p) => p.limb === 'body' || p.limb === 'head' || p.kind === 'arm'),
  ...['L', 'R'].map((s) => ({ a: 'nose' + s, b: 'rear' + s, r: 0.2, limb: 'sled', kind: 'core' })),
];

// The closest two line segments, a to b and c to d, get to each other. Puts the spot on each in `p` and `q`.
export function nearest(a, b, c, d, p, q) {
  U.subVectors(b, a); W.subVectors(d, c); O.subVectors(a, c);
  const uu = U.lengthSq(), ww = W.lengthSq(), uw = U.dot(W), uo = U.dot(O), wo = W.dot(O);
  const den = uu * ww - uw * uw;
  let s = den > 1e-9 ? clamp((uw * wo - ww * uo) / den, 0, 1) : 0;
  const t = clamp((uw * s + wo) / (ww || 1e-9), 0, 1);
  s = clamp((uw * t - uo) / (uu || 1e-9), 0, 1);
  p.copy(a).addScaledVector(U, s);
  q.copy(c).addScaledVector(W, t);
  return p.distanceTo(q);
}
const U = V(), W = V(), O = V();

function ik(a, c, l, pole, out) {
  const d = V().subVectors(c, a);
  const len = clamp(d.length(), 0.05, l * 1.995);
  d.normalize();
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  out.copy(a).addScaledVector(d, len / 2).addScaledVector(p, Math.sqrt(Math.max(0, l * l - (len * len) / 4)));
}

// Puts the joints, `j`, where they are with the skis at 0 and pointing along -z.
export function stance(s, j) {
  const { roll, leanF, leanS, slip, air, walk = 0, step = 0, loose = 0 } = s;
  const push = s.push * (1 - walk);
  // Leaning back on the snow, both poles are held out ahead and dug in.
  const brace = Math.max(0, -leanF) * (1 - air) * (1 - walk) * clamp(s.speed / 2, 0, 1) * clamp(1.5 - Math.abs(slip) * 1.6, 0, 1);
  const c = lerp(lerp(s.crouch, 0.16, walk), 0.95, brace);
  const beat = Math.sin(s.phase);
  const swing = push * beat;
  // The body sways after a hit, but not when looking through its eyes.
  const wob = (s.first ? 0 : s.shake || 0) * Math.sin(s.phase * 2.3) * 0.25;
  const height = lerp(0.96, 0.52, c) - push * 0.05 * (1 + beat) + walk * 0.03 * Math.cos(step * 2);
  // With a ski out over the edge, the weight shifts to the other one.
  const phi = roll + wob - loose * 0.2 + walk * 0.07 * Math.sin(step);
  j.pelvis.set(Math.sin(phi) * height, 0.1 + Math.cos(phi) * height,
    c * 0.26 - leanF * 0.14 * (1 + air) + (leanF < 0 ? -leanF * 0.16 : 0));

  const pitch = 0.42 * (1 - walk * 0.45) + Math.max(0, leanF) * (1 - walk * 0.6) * lerp(0.35, 0.72, clamp(s.speed / 14, 0, 1)) + Math.min(0, leanF) * lerp(0.75, 0.45, brace) + push * 0.35 * (1 - beat) * 0.6;
  const qt = new Quaternion().setFromAxisAngle(V(0, 0, 1), -phi * 0.55)
    .multiply(new Quaternion().setFromAxisAngle(V(0, 1, 0), slip * 0.62))
    .multiply(new Quaternion().setFromAxisAngle(V(1, 0, 0), -pitch));
  const up = V(0, 1, 0).applyQuaternion(qt), right = V(1, 0, 0).applyQuaternion(qt), front = V(0, 0, -1).applyQuaternion(qt);
  j.chest.copy(j.pelvis).addScaledVector(up, 0.5);
  j.head.copy(j.chest).addScaledVector(up, 0.24).addScaledVector(front, 0.05 + c * 0.05);
  const face = V(0, 0, -1).applyAxisAngle(V(0, 1, 0), slip * 0.85);

  const wide = 0.15 + Math.abs(slip) * 0.07 + air * 0.03;
  for (const [side, k] of [['L', -1], ['R', 1]]) {
    const sh = j['sh' + side].copy(j.chest).addScaledVector(right, 0.21 * k).addScaledVector(up, -0.04);
    const hip = j['hip' + side].copy(j.pelvis).addScaledVector(V(1, 0, 0), 0.1 * k);
    const lead = -k * leanS * 0.1 + push * beat * k * 0.22;
    const foot = j['fo' + side].set(wide * k, 0.1 + push * Math.max(0, beat * k) * 0.08, lead);
    // Walking: each foot swings forward while lifted, then stays planted as the body passes over it.
    const swingUp = Math.max(0, Math.sin(step) * k) * walk;
    const hang = Math.max(0, loose * k);
    foot.y += swingUp * 0.26 - hang * 0.1;
    foot.x += hang * 0.05 * k;
    foot.z += Math.cos(step) * k * 0.31 * walk;
    ik(hip, foot, LEG, V(k * 0.12, 0.1, -1), j['kn' + side]);
    const splay = (push * 0.25 + walk * 0.16) * k;
    const ski = V(Math.sin(splay), air * leanF * -0.12 + swingUp * 0.1 - hang * 0.1, -Math.cos(splay)).normalize();
    j['tip' + side].copy(foot).addScaledVector(ski, 0.95).add(V(0, -0.085, 0));
    j['tal' + side].copy(foot).addScaledVector(ski, -0.75).add(V(0, -0.085, 0));

    const tuck = Math.max(0, leanF) * clamp((s.speed - 6) / 6, 0, 1);
    const spread = air * 0.24 + Math.abs(slip) * 0.16 + Math.max(0, -leanF) * 0.12;
    const hand = j['ha' + side].copy(sh)
      .addScaledVector(right, k * (lerp(0.14, -0.1, tuck) + spread))
      .addScaledVector(face, lerp(0.36, 0.42, tuck) + swing * 0.12 - push * 0.1)
      .add(V(0, lerp(-0.26, -0.02, tuck) + air * 0.2 - k * leanS * lerp(0.2, 0.05, tuck) + push * beat * 0.16, 0))
      .addScaledVector(face, -Math.cos(step) * k * 0.24 * walk); // arms swing against the legs
    if (brace) hand.lerp(sh.clone().addScaledVector(right, k * 0.02).addScaledVector(face, 0.44).add(V(0, -0.38, 0)), brace);
    if (s.first) hand.addScaledVector(face, 0.16).add(V(k * 0.1, 0.12, 0));
    const d = V().subVectors(hand, sh);
    if (d.length() > ARM * 1.9) hand.copy(sh).addScaledVector(d.normalize(), ARM * 1.9);
    ik(sh, hand, ARM, V(k * 0.7, -0.8, 0.5), j['el' + side]);
  }
  return { phi, right, face, brace };
}

// The handlebar: how high and how far ahead it is, how far out the hands are, and how far it turns.
export const BAR = { y: 1.0, z: -0.26, wide: 0.33, turn: 0.28 };

// The same as stance(), for someone sitting on the snowmobile. It stands on the snow at 0.
export function ride(s, j) {
  const { leanF = 0, leanS = 0, steer = 0 } = s;
  const phi = leanS * 0.26;
  const qt = new Quaternion().setFromAxisAngle(V(0, 0, 1), -phi).multiply(new Quaternion().setFromAxisAngle(V(1, 0, 0), -0.32 - leanF * 0.2));
  const up = V(0, 1, 0).applyQuaternion(qt), right = V(1, 0, 0).applyQuaternion(qt), front = V(0, 0, -1).applyQuaternion(qt);
  j.pelvis.set(leanS * 0.12, 0.8, 0.24);
  j.chest.copy(j.pelvis).addScaledVector(up, 0.5);
  j.head.copy(j.chest).addScaledVector(up, 0.24).addScaledVector(front, 0.05);
  const face = V(0, 0, -1).applyAxisAngle(V(0, 1, 0), -steer * 0.25);
  const turn = steer * BAR.turn;
  for (const [side, k] of [['L', -1], ['R', 1]]) {
    const sh = j['sh' + side].copy(j.chest).addScaledVector(right, 0.21 * k).addScaledVector(up, -0.04);
    const hip = j['hip' + side].copy(j.pelvis).addScaledVector(right, 0.1 * k);
    const foot = j['fo' + side].set(0.36 * k, 0.42, -0.12);
    ik(hip, foot, LEG, V(k * 0.5, 0.5, -1), j['kn' + side]);
    j['tip' + side].copy(foot).add(V(0, -0.085, -0.95));
    j['tal' + side].copy(foot).add(V(0, -0.085, 0.75));
    const hand = j['ha' + side].set(k * BAR.wide * Math.cos(turn), BAR.y + 0.02, BAR.z + k * BAR.wide * Math.sin(turn));
    const d = V().subVectors(hand, sh);
    if (d.length() > ARM * 1.98) hand.copy(sh).addScaledVector(d.normalize(), ARM * 1.98);
    ik(sh, hand, ARM, V(k * 0.8, -0.5, 0.4), j['el' + side]);
    j['nose' + side]?.set(0.36 * k, 0.32, -1.25);
    j['rear' + side]?.set(0.2 * k, 0.36, 1.25);
  }
  return { phi, right, face, brace: 0 };
}
