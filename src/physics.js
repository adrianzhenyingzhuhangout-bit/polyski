// The skier simulation. Deterministic, fixed step, no rendering or DOM.
// The skier is a point at the skis plus an orientation. Skis point where you steer,
// momentum keeps going where it was, and edge grip pulls the two together.
import { Vector3, Quaternion, Matrix4 } from '../vendor/three.module.min.js';
import { PARTS, RIDER, V, clamp, lerp, nearest, newJoints, ride, stance } from './body.js';
import { Course, LINE, WALL_H, WALL_W, EDGE, BOARD } from './course.js';

export const DT = 1 / 120;
const RAD = Math.PI / 180;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const approach = (v, to, step) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

// Every number worth tuning lives here.
export const TUNE = {
  gravity: 20, // well above real: it is what makes slopes fast and jumps short
  // Steering
  brakeDelay: 0.5, // seconds of holding a direction before the slide begins
  brakeRamp: 1.5, // seconds from the start of the slide to fully sideways
  carveSlip: 9 * RAD, // how far the skis lead the momentum in a carve
  slideSlip: 84 * RAD, // and in a full slide
  carveTurn: 1.7, // rad/s
  slideTurn: 2.4,
  counterTurn: 2.2, // multiplier when steering out of a slide
  settleTurn: 2.4, // skis swing back in line when nothing is held
  grip: 25, // m/s^2 sideways at normal load
  iceGrip: 0.1, // skis barely bite: you go where you were already going
  soilGrip: 0.5, // skis cut in, but it crumbles
  // Going forward
  pushSpeed: 11, // the up arrow pushes below this speed, and tucks above it
  push: 9,
  walkSpeed: 15 / 3.6, // below this the skier walks
  walkPush: 13, // on top of the push, so a standing start or a stall on a climb is quick to leave
  drag: 0.0037,
  tuckDrag: 0.0013, // leaning right forward
  backDrag: 0.0055,
  poleBrake: 3.4, // m/s^2 from digging both poles in ahead, leaning right back
  roughCost: 0.6, // share lost in the worst landing that can still be skied away from
  topple: 9, // rad/s^2, tipping over the edge
  looseGrip: 0.3, // share of the grip lost with one ski out over the edge
  softCost: 0.05, // and in a clean but heavy one, sinking into the snow
  cling: 14, // m/s^2: soft snow holds the skis down over small crests
  friction: 0.28,
  // Bare ground drags at the skis, and more and more the longer they are in it, until they are stuck
  soilFriction: 4.5, // m/s^2 to begin with
  mireFriction: 26, // and when stuck, which no slope can beat
  mireTime: 3.5, // seconds on soil until then
  mireFree: 0.8, // and off it again to shake that off
  soilShake: 0.14, // how much its bumps rattle the skis at speed
  wade: 2.8, // m/s, 10 km/h: as fast as anyone gets out of there on foot
  climb: 1.3, // extra speed lost going uphill, as a share of gravity
  coneCost: 0.1, // share of speed lost for each cone knocked over
  // Air: enough to line up a landing, and to flip only on the biggest jumps
  airPitch: 4.4, // rad/s^2
  airRoll: 4.9,
  airYaw: 0.87,
  airReady: 0.1, // seconds off the ground before all of that is there, so small hops do not tip you over
  airDamp: 1.9,
  rampRoll: 1.5, // a tilted lip throws you into a roll this many times as fast as it turned you
  airStill: 2.2, // with nothing held
  airFollow: 1.5, // body slowly follows the flight path
  // Crashes
  rockHit: 12.5, // m/s, 45 km/h, straight into a rock before it knocks you down
  rockCost: 0.6, // share of what speed is left after slower knocks
  speedHurt: 0.12, // share of forward speed into the snow that counts when landing. What hurts is the drop
  crashImpact: 21,
  wipeImpact: 33,
  crashTilt: 100 * RAD, // past lying on your side. Anything short of that costs speed, not a fall
  // After a wipeout the body stops almost where it lands
  tumbleDrag: 22.5, // m/s^2, sliding along after a fall you get up from
  sprawl: 270, // m/s^2
  sprawlDrag: 10.5,
  // Down but not out: hitting anything else before getting up ends the run
  againHit: 4, // m/s into a rock, tree, wall or ramp
  againDrop: 10, // and onto the snow
  // The snowmobile, for admins
  sledPush: 28, // m/s^2, 0 to 100 km/h in about a second
  sledTop: 62, // m/s, 220 km/h
  sledBrake: 48,
  sledBack: 7, // m/s in reverse
  sledGrip: 34, // m/s^2 sideways, a good third more than skis
  sledSlide: 14 * RAD, // about how far it slews when thrown into a bend
  sledTurn: 2.4, // rad/s
  sledRoll: 3.5, // m/s^2 lost with nothing held
  sledDrag: 0.0008,
  boostPush: 38, // m/s2, the way it faces
  boostTop: 78, // m/s
  boostBuild: 1.5, // seconds until it pushes with all of that
  boostClimb: 0.38, // how far its nose comes up by itself to take off
  mowCost: { rock: 0.04, tree: 0.03, sign: 0.01, cone: 0.005 }, // share of speed lost by going through one
  shyAhead: 2.2, // seconds before it gets there that bears start to move
  shySpeed: 7, // m/s, as they do
};

export function skiQuat(f, n, out) {
  const r = new Vector3().crossVectors(f, n).normalize();
  const b = f.clone().negate();
  return out.setFromRotationMatrix(new Matrix4().makeBasis(r, n, b));
}

// How hard skis hold in a bend, in m/s^2. `on` says whether it is ice or soil, and `bank` is the sine of its banking.
export const cornerHold = (on, bank) => TUNE.grip * bite(on) * 0.78 + Math.abs(bank) * 16;

// How well edges hold on a kind of ground, as a share of what they do on snow.
const bite = (on) => (on.ice ? TUNE.iceGrip : on.soil ? TUNE.soilGrip : 1);

// The most speed a bend can be carved at from here on, going by how tight and banked it is, and what is on it.
export function cornerSpeed(samples, i) {
  const a = samples[i], b = samples[i + 8];
  if (!b || a.run !== b.run || a.guide || b.guide) return Infinity;
  const turn = Math.abs(Math.atan2(a.t.x * b.t.z - a.t.z * b.t.x, a.t.x * b.t.x + a.t.z * b.t.z)) / 8;
  if (turn < 0.004) return Infinity;
  return Math.sqrt(cornerHold(a, a.r.y) / turn);
}

// The least speed, in m/s, to have where a jump piece begins to reach the other side of its gap, gliding with
// nothing held. Null if no speed will do.
export function jumpSpeed(course, piece) {
  const mine = course.samples.filter((s) => s.piece === piece);
  const lead = mine.filter((s) => s.run === mine[0].run), lip = lead.at(-1), far = mine.find((s) => s.run !== lip.run);
  if (!far) return null;
  const dt = 1 / 60;
  const to = A.copy(far.p).sub(lip.p);
  const wide = Math.hypot(to.x, to.z), high = to.y;
  const flat = Math.hypot(lip.t.x, lip.t.z);
  const clears = (start) => {
    let e = start * start; // of speed, over the snow to the lip
    for (const s of lead.slice(1)) {
      const rub = s.soil ? TUNE.soilFriction : TUNE.friction * (s.ice ? 0.15 : 1);
      e -= 2 * (TUNE.gravity * (s.t.y + Math.max(0, s.guide ? 0 : s.t.y) * TUNE.climb) + rub + TUNE.drag * e);
      if (e <= 1) return false;
    }
    let vx = Math.sqrt(e) * flat, vy = Math.sqrt(e) * lip.t.y, x = 0, y = 0;
    while (x < wide) {
      const slow = TUNE.drag * Math.hypot(vx, vy) * dt;
      vx -= vx * slow;
      vy -= vy * slow + TUNE.gravity * dt;
      const part = Math.min(1, (wide - x) / (vx * dt || 1e-9));
      x += vx * dt * part;
      y += vy * dt * part;
      if (y < high - 60 || vx < 0.1) return false;
      if (part < 1) break;
    }
    return y >= high;
  };
  let low = 0, top = 90;
  if (!clears(top)) return null;
  while (top - low > 0.1) { const mid = (low + top) / 2; if (clears(mid)) top = mid; else low = mid; }
  return top;
}

// What has changed about how skiing works. 1: each ski is held up by itself at the edges of the run.
// 2: every part of the body hits things by itself, and the finish has to be touched.
export const LATEST = 2;

export class SkierSim {
  constructor(course, ground = null) {
    this.course = course;
    this.ground = ground; // optional (x, z) => height of the mountain below the track
    this.sled = false; // on the snowmobile. No run on that is ever kept, so replays know nothing of it
    this.rules = LATEST; // runs recorded under older ones are played back by those
    this.p = new Vector3();
    this.v = new Vector3();
    this.q = new Quaternion();
    this.w = new Vector3(); // spin, world space
    this.hit = Course.hit();
    this.under = Course.hit();
    this.near = Course.hit();
    this.prev = new Vector3();
    this.reset(course.spawnAt(4));
  }

  reset(spawn, speed = 0) {
    this.p.copy(spawn.p);
    this.prev.copy(spawn.p);
    this.v.copy(spawn.f).multiplyScalar(speed);
    skiQuat(spawn.f, spawn.n, this.q);
    this.w.set(0, 0, 0);
    this.hit = Course.hit(); // nothing carries over from the run before
    this.mode = 'ski'; // ski, tumble, rise, wiped
    this.timer = 0;
    this.lying = 0; // how long since the fall
    this.tame = null; // bears that were already here, until they are clear of the skier
    this.mauled = false;
    this.mown = new Set(); // rocks, trees and signs the snowmobile has taken down
    this.slain = new Set(); // bears its laser has hit
    this.shy = null; // bears getting out of its way
    this.grounded = true;
    this.air = 0;
    this.hold = 0;
    this.holdDir = 0;
    this.brake = 0;
    this.steer = 0;
    this.leanF = 0;
    this.sinking = 0; // how fast it was already going down when it left the snow
    this.leanS = 0;
    this.slip = 0;
    this.load = TUNE.gravity;
    this.compress = 0;
    this.wobble = 0;
    this.pushing = 0;
    this.poling = 0; // how hard the poles are dug in, 0 to 1
    this.mire = 0; // how stuck in soil, 0 to 1
    this.walking = false;
    this.gas = this.braking = 0; // of the snowmobile
    this.boosted = false; // right now
    this.power = 0; // how far that has built up, from 0 to 1
    this.flying = false; // from then until it is back on the ground
    this.nose = this.bank = null; // how far up it points then, and leans over
    this.lifting = this.skims = false; // taking off, brushing over the mountains
    this.sample = 0;
    this.scrape = 0;
    this.loose = 0; // how much of a ski sticks out over the edge: -1 for all of the left one, 1 for the right
    this.onTop = true; // of the run, whether on the snow or somewhere above it
    this.within = true; // between the walls, where there are any, and not outside them
    this.low = true; // touching the snow, or as good as
    this.passed = false; // the finish, without having touched it so far
    this.events = [];
    this.time = 0;
    this.lastN = spawn.n.clone();
    this.lastF = spawn.f.clone();
    this.groundPitch = 0;
    this.groundRoll = 0;
    this.lastU = spawn.n.clone();
    this.wasGrounded = false;
    return this;
  }

  // Starts the clock. Gates before the first one given do not need to be passed.
  startRun(gate = 0) {
    this.time = 0;
    this.nextGate = gate;
    this.finished = false;
    this.splits = [];
    this.speeds = []; // at each of those moments
    this.down = new Set(); // cones already knocked over
  }

  // The same moment of the same run, to try something out from.
  clone() {
    const out = Object.create(SkierSim.prototype);
    for (const [k, v] of Object.entries(this)) out[k] = k === 'course' || k === 'ground' ? v : twin(v);
    return out;
  }

  get thrust() { return 0.15 + 0.85 * this.power * this.power * (3 - 2 * this.power); }
  get speed() { return this.v.length(); }
  fwd(out) { return out.set(0, 0, -1).applyQuaternion(this.q); }
  up(out) { return out.set(0, 1, 0).applyQuaternion(this.q); }

  step(input) {
    const dt = DT;
    if (!this.finished) this.time += dt; // even after a wipeout: the body can still slide over the line
    this.prev.copy(this.p);
    const active = this.mode === 'ski';
    this.walking = false;
    this.poling = 0;
    this.readInput(active ? input : NONE, dt);
    const muddy = this.grounded && this.hit.soil && !this.sled;
    if (muddy && active) this.wobble = Math.max(this.wobble, TUNE.soilShake * smoothstep(3, 14, this.v.length()));
    this.mire = clamp(this.mire + (muddy ? dt / TUNE.mireTime : -dt / TUNE.mireFree), 0, 1);

    // Slightly lighter inside loops, so an honest run-up is enough to get round.
    this.v.y -= TUNE.gravity * (this.grounded && this.hit.guide ? 0.5 : 1) * dt;
    if (this.mode === 'wiped') this.sprawl(dt);
    else if (this.mode === 'tumble' || this.mode === 'rise') this.tumble(dt);
    else if (this.boosted && !(this.grounded && this.hit.guide)) this.hover(dt);
    else if (this.grounded && this.sled) {
      this.drive(input, dt);
      if (this.boosted) this.v.addScaledVector(this.fwd(A), TUNE.boostPush * this.thrust * Math.max(0, 1 - this.speed / TUNE.boostTop) * dt); // round a loop
      this.nose = this.bank = null;
    }
    else if (this.grounded) this.ski(input, dt);
    else this.fly(dt);

    const k = this.sled ? TUNE.sledDrag : this.leanF > 0 ? lerp(TUNE.drag, TUNE.tuckDrag, this.leanF) : lerp(TUNE.drag, TUNE.backDrag, -this.leanF);
    this.v.multiplyScalar(1 - Math.min(0.5, k * this.v.length() * dt));
    this.p.addScaledVector(this.v, dt);

    this.collide(dt);
    this.checkGates();
  }

  readInput(input, dt) {
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (dir !== 0 && dir === this.holdDir) this.hold += dt;
    else this.hold = 0;
    this.holdDir = dir;
    const target = this.grounded ? clamp((this.hold - TUNE.brakeDelay) / TUNE.brakeRamp, 0, 1) : 0;
    this.brake = target > this.brake ? target : approach(this.brake, target, 3.5 * dt);
    this.steer = approach(this.steer, dir, 9 * dt);
    const lean = (input.up ? 1 : 0) - (input.down ? 1 : 0);
    this.leanF += (lean - this.leanF) * Math.min(1, 7 * dt);
    this.leanS += (dir - this.leanS) * Math.min(1, 8 * dt);
    this.compress = Math.max(0, this.compress - this.compress * 3.2 * dt);
    this.wobble = Math.max(0, this.wobble - dt * 1.1);
    if (!this.sled) return;
    this.gas = input.up && !input.down && !this.finished ? 1 : 0;
    this.braking = input.down && !this.finished ? 1 : 0;
    this.hold = this.brake = 0; // it does not slide
    this.boosted = !!input.boost && !this.finished;
    this.power = approach(this.power, this.boosted ? 1 : 0, this.boosted ? dt / TUNE.boostBuild : 2 * dt);
    if (this.boosted) this.flying = true;
    else if (this.grounded) this.flying = false;
    if (!this.boosted) { this.nose = this.bank = null; this.lifting = false; }
  }

  // On or off the snowmobile. Whatever it was doing in the air ends with it.
  mount(on) {
    this.sled = on;
    this.gas = this.braking = this.power = 0;
    if (this.flying) this.air = Math.min(this.air, 1);
    this.boosted = this.flying = this.lifting = this.skims = false;
    this.nose = this.bank = null;
  }

  ski(input, dt) {
    const n = this.lastN;
    const f = this.fwd(A).addScaledVector(n, -A.dot(n)).normalize();
    const vt = B.copy(this.v).addScaledVector(n, -this.v.dot(n));
    const speed = vt.length();

    // Angle from momentum to skis, positive when the skis point right of it.
    let slip = 0;
    if (speed > 0.5) {
      const vd = C.copy(vt).divideScalar(speed);
      const vr = D.crossVectors(vd, n);
      slip = Math.atan2(f.dot(vr), f.dot(vd));
    }

    let turn = 0;
    const fast = smoothstep(3, 7, speed);
    if (Math.abs(this.steer) > 0.05) {
      const dir = Math.sign(this.steer);
      const limit = lerp(TUNE.carveSlip, TUNE.slideSlip, Math.pow(this.brake, 0.85));
      let rate = lerp(TUNE.carveTurn, TUNE.slideTurn, this.brake) * Math.abs(this.steer);
      if (slip * dir < 0) rate *= TUNE.counterTurn;
      const room = Math.max(0, limit - slip * dir);
      turn = dir * lerp(rate, Math.min(rate, room / dt), fast);
    } else if (speed > 2) {
      turn = -clamp(slip * 4, -1, 1) * TUNE.settleTurn * smoothstep(2, 5, speed);
    }
    turn += this.wobble * Math.sin(this.time * 17) * 0.9;
    f.applyAxisAngle(n, -turn * dt);
    this.slip = speed > 1 ? slip : 0;

    // Edge grip. Skis at a small angle turn you; skis across your path stop you.
    const side = D.crossVectors(f, n);
    const vs = vt.dot(side);
    const load = clamp(this.load / TUNE.gravity, 0.3, 1.8);
    const posture = 1 - 0.1 * Math.abs(this.leanF);
    const skid = 1 - 0.22 * smoothstep(20 * RAD, 70 * RAD, Math.abs(slip));
    const grip = TUNE.grip * bite(this.hit) * load * posture * skid * (1 - TUNE.looseGrip * Math.abs(this.loose));
    const pull = Math.min(grip * dt, Math.abs(vs) * Math.min(1, 6.5 * dt));
    const hold = speed < 3 ? Math.min(grip * dt, Math.abs(vs)) : pull;
    this.v.addScaledVector(side, -Math.sign(vs) * hold);
    // A clean carve gives most of that speed back.
    const after = E.copy(this.v).addScaledVector(n, -this.v.dot(n)).length();
    if (after > 1 && after < speed) {
      const keep = 0.8 * (1 - smoothstep(12 * RAD, 34 * RAD, Math.abs(slip)));
      this.v.addScaledVector(E, ((speed - after) * keep) / after);
    }

    // Loops shift sideways as they go round, so the track helps you follow them.
    if (this.hit.guide && speed > 3) {
      const off = E.crossVectors(this.v, this.hit.t).dot(n) / speed;
      f.applyAxisAngle(n, off * 5 * dt);
      this.v.applyAxisAngle(n, off * 5 * dt);
    }

    const along = this.v.dot(f);
    this.pushing = 0;
    if (input.up && along < TUNE.pushSpeed) {
      this.pushing = 1 - clamp(along / TUNE.pushSpeed, 0, 1) ** 2;
      this.v.addScaledVector(f, TUNE.push * this.pushing * dt);
    }
    // Fades out just under the walking speed, so a steep climb settles into a steady walk.
    const walk = 1 - smoothstep(TUNE.walkSpeed * 0.7, TUNE.walkSpeed, speed);
    this.walking = !this.finished && speed < TUNE.walkSpeed && !!(input.up || input.left || input.right);
    if (input.up) this.v.addScaledVector(f, TUNE.walkPush * walk * dt);
    // Leaning back digs both poles into the snow ahead.
    this.poling = !this.finished && speed > 0.4 ? Math.max(0, -this.leanF) : 0;
    if (this.poling) this.v.addScaledVector(vt, -Math.min(TUNE.poleBrake * this.poling * (this.hit.ice ? 0.4 : 1) * dt, speed) / speed);
    const fr = Math.min((this.hit.soil ? this.soilDrag(input, speed) : TUNE.friction * (this.hit.ice ? 0.15 : 1)) * dt, speed);
    if (speed > 0.01) this.v.addScaledVector(vt, -fr / speed);

    // Climbing costs more than gravity alone, so rises really bite. Ramps are for jumping, so not there.
    if (this.v.y > 0 && speed > 0.5 && !this.hit.guide && !this.hit.ramp) {
      const rise = this.v.y / speed;
      const climb = TUNE.climb * (input.up ? 1 - walk : 1); // feet do not slide back
      this.v.addScaledVector(vt, -Math.min(TUNE.gravity * climb * rise * dt, speed) / speed);
    }

    if (this.finished) this.pullUp(f, n, speed, dt);

    skiQuat(f, n, Q);
    this.q.copy(Q);
  }

  // The snowmobile: goes where it points, pulls hard up any slope, stops dead, and stays put when left alone.
  drive(input, dt) {
    const n = this.lastN;
    const f = this.fwd(A).addScaledVector(n, -A.dot(n)).normalize();
    const hold = this.hit.ice ? 0.55 : this.hit.soil ? 0.85 : 1;
    const speed = B.copy(this.v).addScaledVector(n, -this.v.dot(n)).length();
    const ahead = B.dot(f);
    const { sledTop, sledPush, sledBrake, sledBack, sledGrip, sledTurn, sledRoll } = TUNE;
    const slow = (rate) => this.v.addScaledVector(f, -Math.sign(ahead) * Math.min(Math.abs(ahead), rate * dt));
    if (this.finished) this.pullUp(f, n, speed, dt);
    else if (this.gas) { if (ahead < 0) slow(sledBrake * hold); this.v.addScaledVector(f, sledPush * hold * Math.max(0, 1 - (Math.max(0, ahead) / sledTop) ** 2) * dt); }
    else if (this.braking) { if (ahead > 0.3) slow(sledBrake * hold); else if (ahead > -sledBack) this.v.addScaledVector(f, -sledPush * 0.5 * hold * dt); }
    else slow(Math.abs(ahead) < 1.5 ? 40 : sledRoll);

    // At speed the nose turns in quicker than the grip can bring the rest round, so it slews a little. Pulling or
    // braking hard leaves less of that grip for the bend.
    const grip = sledGrip * hold * (1 - 0.15 * Math.max(this.gas, this.braking));
    const side = D.crossVectors(f, n);
    const slewed = speed > 3 && ahead > 0 ? Math.atan2(-this.v.dot(side), ahead) : 0;
    const more = 1.35 - 0.7 * clamp((slewed * Math.sign(this.steer)) / TUNE.sledSlide, 0, 1);
    const rate = Math.min(sledTurn, (grip * more) / Math.max(1, Math.abs(ahead))) * smoothstep(0, 2.5, Math.abs(ahead));
    f.applyAxisAngle(n, -this.steer * rate * Math.sign(ahead) * dt);
    side.crossVectors(f, n);
    const across = this.v.dot(side);
    const was = this.v.length();
    this.v.addScaledVector(side, -Math.sign(across) * Math.min(Math.abs(across) * Math.min(1, 12 * dt), grip * dt));
    // Turning costs little. Coming down sideways costs more.
    const now = this.v.length();
    if (now > 1 && now < was) this.v.multiplyScalar(1 + ((was - now) / now) * 0.85 * Math.min(1, Math.abs(ahead) / (speed || 1)));
    if (this.hit.guide && speed > 3) {
      const off = E.crossVectors(this.v, this.hit.t).dot(n) / speed;
      f.applyAxisAngle(n, off * 5 * dt);
      this.v.applyAxisAngle(n, off * 5 * dt);
    }
    this.slip = speed > 3 ? slewed : 0;
    this.pushing = 0;
    skiQuat(f, n, Q);
    this.q.copy(Q);
  }

  // Boosted, it is pushed the way it faces, and flies there. Left and right bank it, and it stays banked and keeps
  // turning until it is brought level again. Back brings the nose up and
  // forward puts it down, as in any jump. Off the snow it lifts its nose by itself, unless leaning forward.
  hover(dt) {
    const { boostPush, boostTop, boostClimb } = TUNE;
    const low = this.grounded || this.skims;
    const turn = low || this.bank === null ? this.steer * 1.9 : this.steer * 0.4 + 1.9 * Math.sin(this.bank);
    this.q.premultiply(Q.setFromAxisAngle(UPWARD, -turn * dt));
    const f = this.fwd(A);
    this.nose ??= Math.asin(clamp(f.y, -1, 1));
    f.setY(0);
    if (f.lengthSq() < 0.01) f.copy(this.v).setY(0);
    if (f.lengthSq() < 0.01) f.copy(this.hit.t).setY(0);
    f.normalize();
    if (low) this.lifting = true;
    if (this.gas || this.braking) this.lifting = false;
    if (this.lifting) { this.nose = Math.max(this.nose, approach(this.nose, boostClimb, 1.6 * dt)); this.lifting = this.nose < boostClimb; }
    this.nose = clamp(this.nose + (this.braking - this.gas) * 1.5 * dt, -1.3, 1.3);
    // Not into the ground
    const n = this.lastN;
    if (this.grounded && n.y > 0.3) this.nose = Math.max(this.nose, Math.atan2(-f.dot(n), n.y));
    if (this.skims) this.nose = Math.max(this.nose, 0.1);
    const side = D.crossVectors(f, UPWARD);
    f.applyAxisAngle(side, this.nose);
    const u = E.copy(UPWARD).applyAxisAngle(side, this.nose);
    if (this.bank === null) { const is = this.up(C); this.bank = Math.atan2(is.dot(side), is.dot(u)); } // as it was in the air before
    if (low) this.bank = approach(this.bank, this.steer * 0.3, 4 * dt);
    else if (this.holdDir) this.bank += this.holdDir * 2.3 * dt; // stops where the key is let go
    else if (Math.abs(this.bank) < 0.1) this.bank = approach(this.bank, 0, 0.5 * dt); // as good as level
    this.bank = clamp(this.bank, -1.15, 1.15);
    u.applyAxisAngle(f, this.bank);
    skiQuat(f, u, Q);
    this.q.slerp(Q, 1 - Math.exp(-16 * dt));

    this.fwd(f);
    this.v.y += TUNE.gravity * (this.grounded && this.hit.guide ? 0.5 : 1) * dt;
    const ahead = this.v.dot(f);
    const across = B.copy(this.v).addScaledVector(f, -ahead);
    this.v.addScaledVector(across, -Math.min(1, 3.2 * dt)).addScaledVector(f, boostPush * this.thrust * Math.max(0, 1 - (Math.max(0, ahead) / boostTop) ** 2) * dt);
    if (this.grounded && this.gas) this.v.addScaledVector(f, TUNE.sledPush * Math.max(0, 1 - (Math.max(0, ahead) / TUNE.sledTop) ** 2) * dt); // the belt still pulls
    this.w.set(0, 0, 0);
    this.groundPitch = this.groundRoll = 0;
    this.sinking = this.v.y;
    this.slip = this.pushing = 0;
    this.air = Math.min(this.air, 1);
  }

  // Feet can still be lifted out of soil that has hold of the skis.
  soilDrag(input, speed) {
    const onFoot = input.up ? 1 - smoothstep(TUNE.wade * 0.6, TUNE.wade, speed) : 0;
    return lerp(TUNE.soilFriction, TUNE.mireFriction, this.mire) * (1 - 0.8 * onFoot);
  }

  // Past the line: ski straight, drift to the middle, and stop before the run-out ends.
  pullUp(f, n, speed, dt) {
    if (speed < 0.8) { this.v.set(0, 0, 0); return; }
    const { t, r, x } = this.hit;
    const to = E.copy(t).addScaledVector(r, -clamp(x * 0.03, -0.15, 0.15)).normalize();
    const turn = (v, len) => D.crossVectors(v, to).dot(n) / len;
    this.v.applyAxisAngle(n, clamp(turn(this.v, speed) * 4, -2, 2) * dt);
    f.applyAxisAngle(n, clamp(turn(f, 1) * 4, -2, 2) * dt);
    const room = Math.max(4, this.course.samples.length - 14 - this.sample);
    this.v.multiplyScalar(Math.max(0, 1 - (Math.max(5, (speed * speed) / (2 * room)) * dt) / speed));
  }

  fly(dt) {
    const f = this.fwd(A);
    const r = B.set(1, 0, 0).applyQuaternion(this.q);
    const u = this.up(C);
    const speed = this.v.length();
    const a = D.set(0, 0, 0);
    const ready = smoothstep(0.05, TUNE.airReady, this.air);
    a.addScaledVector(r, -this.leanF * TUNE.airPitch * ready);
    a.addScaledVector(f, this.leanS * TUNE.airRoll * ready);
    a.addScaledVector(u, -this.leanS * TUNE.airYaw * ready);
    const held = Math.min(1, Math.abs(this.leanF) + Math.abs(this.leanS));
    if (speed > 4) {
      const off = E.crossVectors(f, this.v).divideScalar(speed);
      a.addScaledVector(r, off.dot(r) * TUNE.airFollow);
    }
    a.addScaledVector(f, r.y * TUNE.airFollow * 0.8); // slowly level out
    this.w.addScaledVector(a, dt).multiplyScalar(1 - lerp(TUNE.airStill, TUNE.airDamp, held) * dt);
    spin(this.q, this.w, dt);
  }

  tumble(dt) {
    this.timer -= dt;
    this.lying += dt;
    const s = this.v.length();
    if (this.grounded && this.mode === 'tumble' && s > 0.1) this.v.multiplyScalar(Math.max(0, 1 - (TUNE.tumbleDrag * dt) / s));
    if (this.timer > 0 || !this.grounded) return;
    if (this.mode === 'tumble') {
      this.mode = 'rise';
      this.timer = 0.55;
      // Get up facing the way you were sliding, or down the run if you stopped.
      const n = this.lastN;
      const f = A.copy(s > 3 ? this.v : this.hit.t);
      f.addScaledVector(n, -f.dot(n)).normalize();
      skiQuat(f, n, this.q);
      this.events.push({ type: 'rise' });
    } else {
      this.mode = 'ski';
      this.air = 0;
    }
  }

  // After a wipeout: a body sliding, bouncing and rolling along until something stops it.
  sprawl(dt) {
    const s = this.v.length();
    if (s > 0.01) this.v.multiplyScalar(Math.max(0, 1 - ((this.grounded || this.fallen ? TUNE.sprawl * (this.hit.ice ? 0.2 : 1) / s : 0) + (this.grounded ? TUNE.sprawlDrag : 0)) * dt));
    this.w.multiplyScalar(1 - (this.grounded || this.fallen ? 3 : 0.3) * dt);
    spin(this.q, this.w, dt);
  }

  // Hitting something. Bigger impacts move up from a stumble, to a fall, to the end of the run.
  // `limb` is what took the knock, if it was one in particular.
  crash(impact, cause, limb = null) {
    if (this.sled) return; // nothing knocks anyone off the snowmobile
    if ((this.finished && cause !== 'gate') || this.mode === 'wiped') return; // already won, or already down for good
    if (this.mode === 'tumble') {
      // What knocked you down may touch you twice, so that does not count as another hit.
      if (impact > TUNE.wipeImpact || this.lying > 0.12) this.wipe(cause, impact, true, limb);
      return;
    }
    if (impact > TUNE.wipeImpact) return this.wipe(cause, impact, false, limb);
    this.events.push({ type: 'crash', cause, impact, limb, v: this.v.clone() });
    this.v.multiplyScalar(0.5);
    this.mode = 'tumble';
    this.lying = 0;
    this.timer = lerp(1.0, 1.7, smoothstep(6, TUNE.wipeImpact, impact));
    this.hold = 0;
  }

  // How hard a knock has to be to matter, which is less when already down.
  over(into, limit) { return into > (this.mode === 'tumble' ? Math.min(limit, TUNE.againHit) : limit); }

  wipe(cause, impact, again = false, limb = null) {
    if (this.sled && cause !== 'off') return;
    if (this.mode === 'wiped' || (this.finished && cause !== 'off' && cause !== 'gate')) return;
    this.mode = 'wiped';
    this.fallen = false; // off the run, on the mountain below
    this.w.set(this.v.z, 0, -this.v.x).multiplyScalar(0.3).clampLength(0, 8);
    this.events.push({ type: 'wipe', cause, impact, again, limb, v: this.v.clone() });
  }

  // How hard this landing is: the speed gained by falling since leaving the snow counts in full, and
  // the speed you already had only where it carries you away from the surface.
  drop(n) {
    const fell = Math.max(0, this.sinking - this.v.y);
    const into = -this.v.dot(n) - fell * n.y;
    return Math.max(0, fell * n.y + into * (into > 0 ? TUNE.speedHurt : 1));
  }

  land(n, impact) {
    const u = this.up(A);
    const tilt = Math.acos(clamp(u.dot(n), -1, 1));
    const f = this.fwd(B);
    const vt = C.copy(this.v).addScaledVector(n, -this.v.dot(n));
    const speed = vt.length();
    const across = speed > 6 ? Math.acos(clamp(f.dot(vt) / speed, -1, 1)) : 0;
    // Landing on your side or head is far worse than the same drop on your skis.
    const force = impact * (1 + smoothstep(60 * RAD, TUNE.crashTilt, tilt));
    if (force > TUNE.wipeImpact) return this.wipe('landing', force);
    if (force > TUNE.crashImpact || tilt > TUNE.crashTilt) return this.crash(Math.max(force, 7), 'landing');
    const rough = clamp(smoothstep(12 * RAD, TUNE.crashTilt, tilt) + 0.3 * Math.sin(across) + smoothstep(13, TUNE.crashImpact, impact) * 0.6, 0, 1);
    const soft = this.hit.ice ? 0 : TUNE.softCost * clamp(impact / TUNE.crashImpact, 0, 1);
    this.v.multiplyScalar(1 - TUNE.roughCost * rough - soft);
    this.wobble = rough * 1.1;
    this.compress = clamp(impact / 13, 0.15, 1);
    this.events.push({ type: 'land', impact, rough, air: this.air });
  }

  collide(dt) {
    const hit = this.hit;
    const { course } = this;
    const on = !this.backs() && course.query(this.p, hit, EDGE, -1, 3);
    this.within = on && (hit.wall ? this.within || Course.inside(hit) : hit.h > -STEP);
    const floor = on && (this.within || hit.lift > WALL_H || !hit.wall);
    let contact = false;
    if (on) {
      this.sample = hit.i;
      let vn = this.v.dot(hit.n);
      const held = hit.h > 0 && hit.h < 0.1 && this.air === 0 && this.mode === 'ski' && !hit.ice && !hit.guide && !this.boosted && vn < TUNE.cling * dt;
      if (held && vn > 0) { this.v.addScaledVector(hit.n, -vn); vn = 0; }
      if (floor && (held || (hit.h <= 0.02 && vn < 2))) {
        // Clipping the edge of a landing from below
        if (hit.h < -0.55 && this.air > 0.2) {
          const speed = this.speed;
          this.v.multiplyScalar(0.3);
          this.p.addScaledVector(hit.n, -hit.h);
          this.crash(speed * 0.45, 'edge');
        } else {
          this.p.addScaledVector(hit.n, -hit.h);
        }
        contact = true;
        const drop = this.drop(hit.n);
        if (vn < 0) this.v.addScaledVector(hit.n, -vn * (this.mode === 'wiped' && vn < -3 ? 1.3 : 1));
        this.load = lerp(this.load, Math.max(0, -vn / dt), 0.08);
        this.lastN.copy(hit.n);
        if (this.air > 0.14) {
          if (this.mode === 'ski') this.land(hit.n, drop);
          else if (drop > (this.mode === 'tumble' ? TUNE.againDrop : TUNE.crashImpact)) this.crash(drop * 1.3, 'landing');
          else if (this.air > 0.3) this.events.push({ type: 'thud', impact: -vn });
        }
        if (this.mode === 'ski' && this.air > 0.02) this.settle(hit.n);
        this.air = 0;
        this.sinking = Math.min(0, this.v.y);
      }
      if (hit.block) this.bump(hit);
      this.walls(hit, dt);
      this.back(hit);
    }
    this.low = floor && hit.h < (this.mode === 'ski' ? TOUCH : 0.45); // someone lying down takes up more room
    if (this.rules >= 2 && !contact && this.mode === 'ski' && this.air > 0.1 && !this.sled) this.headFirst(); // the snowmobile rolls back onto its belt
    this.onTop = contact || (floor && hit.h > -STEP);
    if (!contact) {
      this.air += dt;
      this.load = lerp(this.load, 0, 0.05);
    }
    this.loose = this.rules >= 1 && contact && this.mode === 'ski' ? this.hanging(hit) : 0;
    if (this.rules >= 1 && !contact && this.mode === 'ski' && this.brink()) this.air = Math.max(this.air, 0.05); // skis do not steer there
    const was = this.grounded;
    this.grounded = contact || this.air < 0.05;
    if (was && !this.grounded) this.takeoff();
    if (this.grounded && !contact) this.lastN.copy(on ? hit.n : this.lastN);

    this.trackTurn(dt);
    this.obstacles();
    if (this.rules >= 2) this.gatePosts();
    this.bears();
    if (!on || hit.h < -0.5) this.faces();

    this.fallen = this.skims = false;
    if (this.ground) {
      const y = this.ground(this.p.x, this.p.z);
      if (this.p.y < y && this.mode === 'wiped') {
        this.p.y = y;
        this.v.y = Math.max(0, this.v.y);
        this.fallen = true;
      } else if (this.p.y < y && this.boosted) { // brushes over the mountains
        this.p.y = y;
        this.v.y = Math.max(0, this.v.y);
        this.skims = true;
      } else if (this.p.y < y) {
        this.p.y = y;
        this.wipe('off', Math.max(-this.v.y, 0));
        this.events.at(-1).soft = -this.v.y < TUNE.crashImpact;
      }
    }
    if (this.air > (this.flying ? 60 : 12)) this.wipe('off', 0);
  }

  // Rotate upright onto the surface without changing where the skis point.
  settle(n) {
    const f = this.fwd(A);
    f.addScaledVector(n, -f.dot(n));
    if (f.lengthSq() < 1e-4) f.copy(this.v);
    skiQuat(f.normalize(), n, this.q);
  }

  // Remember how fast the ground was tipping you, for the moment you leave it.
  trackTurn(dt) {
    const f = this.fwd(A);
    if (this.grounded && this.wasGrounded) {
      const r = B.set(1, 0, 0).applyQuaternion(this.q);
      const rate = clamp(C.crossVectors(this.lastF, f).dot(r) / dt, -2, 2);
      this.groundPitch = lerp(this.groundPitch, rate, 0.12);
      // Only tilted ramps throw you into a roll. Bends in the run do not.
      const u = this.up(D);
      const roll = this.hit.ramp ? clamp(C.crossVectors(this.lastU, u).dot(f) / dt, -4, 4) : 0;
      this.groundRoll = lerp(this.groundRoll, roll, 0.12);
    }
    this.up(this.lastU);
    this.wasGrounded = this.grounded;
    this.lastF.copy(f);
  }

  takeoff() {
    if (this.mode !== 'ski') return;
    this.w.set(1, 0, 0).applyQuaternion(this.q).multiplyScalar(this.groundPitch * 0.4).addScaledVector(this.fwd(A), this.groundRoll * TUNE.rampRoll);
    this.brake = 0;
    this.events.push({ type: 'takeoff' });
  }

  // Into the side or the back of a ramp.
  bump(hit) {
    const into = -this.v.dot(hit.block);
    this.p.addScaledVector(hit.block, hit.depth + 0.05);
    if (into <= 0) return;
    this.v.addScaledVector(hit.block, into * 1.15);
    if (into > 1.5) this.events.push({ type: 'wall', impact: into, of: 'ramp' });
    if (this.over(into, 7)) this.crash(into * 0.95, 'ramp');
  }

  walls(hit, dt) {
    this.scrape = Math.max(0, this.scrape - dt * 5);
    if (!hit.wall) return;
    if ((this.course.curved ? hit.over : hit.h + (hit.lift || 0)) > WALL_H) { this.within = Course.inside(hit); return; }
    // Either face can be hit: the inner one, or the outer one by someone who is beside the run
    const edge = this.within ? hit.w / 2 - WALL_W - (this.sled ? Math.min(0.55, hit.w / 6) : BESIDE) : hit.w / 2 + EDGE;
    const way = this.within ? 1 : -1;
    const side = Math.sign(hit.x) * way;
    const deep = (Math.abs(hit.x) - edge) * way;
    if (deep < 0) return;
    // Out through the wall. Where the run gets wider or narrower, its walls do not go straight ahead.
    const { samples } = this.course;
    const slant = (samples[hit.i + 1].w - samples[hit.i].w) / 2;
    const face = C.copy(hit.r).multiplyScalar(side).addScaledVector(hit.t, -slant * way).normalize();
    const out = this.v.dot(face);
    const hard = this.v.dot(hit.r) * side; // being funnelled in does not hurt
    const knock = Math.min(out, hard);
    // At once as far as this step went into it. Someone who comes down on it slides off.
    const back = Math.min(deep, Math.max(0, out) * DT + 0.08);
    this.p.addScaledVector(hit.r, -side * back);
    hit.x -= side * back;
    if (out <= 0) return;
    this.v.addScaledVector(face, -out * 1.2);
    this.v.multiplyScalar(1 - Math.min(0.3, out * 0.018));
    const s = this.v.length();
    if (s > 0.1) this.v.multiplyScalar(Math.max(0, 1 - (3 * dt) / s));
    this.scrape = 1;
    if (knock > 1.5) this.events.push({ type: 'wall', impact: knock, of: 'wall' });
    if (this.over(knock, 11)) this.crash(knock * 1.15, 'wall');
  }

  // The wall behind the start, which stops ski tips as well as whoever is on them.
  back(hit) {
    const deep = Course.atBack(hit, this.mode === 'ski' ? TIPS : BESIDE);
    if (deep <= 0 || !this.within) return;
    const into = -this.v.dot(hit.t);
    this.p.addScaledVector(hit.t, Math.min(deep, Math.max(0, into) * DT + 0.08));
    if (into <= 0) return;
    this.v.addScaledVector(hit.t, into * 1.2);
    if (into > 1.5) this.events.push({ type: 'wall', impact: into, of: 'wall' });
    if (this.over(into, 11)) this.crash(into * 1.15, 'wall');
  }

  get parts() { return this.sled ? RIDER : PARTS; }

  // The joints of the skier where they are right now, as close as can be told to how they are drawn.
  posed() {
    if (this.sled) {
      ride(this, RIDEJ);
      for (const n in RIDEJ) RIDEJ[n].applyQuaternion(this.q).add(this.p);
      return RIDEJ;
    }
    const speed = this.v.length(), air = this.grounded ? 0 : 1;
    const { leanF, leanS, slip, compress, pushing, loose } = this;
    const crouch = clamp(0.3 + Math.max(0, leanF) * clamp((speed - 6) / 6, 0, 1) * 0.62 + Math.max(0, -leanF) * 0.3 + Math.abs(slip) * 0.25 - air * 0.12 + compress * 0.55, 0, 1);
    const roll = air ? leanS * 0.3 : leanS * lerp(0.2, 0.62, clamp(speed / 24, 0, 1)) + Math.sin(clamp(slip, -1.4, 1.4)) * 0.32;
    stance({ crouch, roll, leanF, leanS, slip: clamp(slip, -1.5, 1.5), air, speed, push: pushing, phase: 0, loose }, BODYJ);
    for (const n in BODYJ) BODYJ[n].applyQuaternion(this.q).add(this.p);
    return BODYJ;
  }

  // Something that is hit by one part of the body. An arm is knocked aside, and turns the skier as it goes. A ski
  // that catches does so too, but it takes the rest with it like the legs, the body and the head do.
  knock(part, at, n, deep, limits, type, cause, o = null) {
    const arm = part.kind === 'arm';
    const into = -this.v.dot(n);
    this.p.addScaledVector(n, deep * (arm ? 0.3 : 1));
    if (into <= 0) return;
    this.v.addScaledVector(n, into * (arm ? 0.2 : 1.3));
    if (into > (arm ? 3 : 1)) this.events.push({ type, impact: arm ? into * 0.5 : into, at: o, of: cause, limb: part.limb });
    if (part.kind !== 'core') {
      const side = Math.sign(C.copy(at).sub(this.p).dot(B.set(1, 0, 0).applyQuaternion(this.q))) || 1;
      if (this.grounded) spin(this.q, C.copy(this.lastN), -side * Math.min(0.3, into * 0.02));
      else this.w.addScaledVector(this.up(C), -side * Math.min(4, into * 0.25));
      this.wobble = Math.min(0.6, this.wobble + into * 0.03);
    }
    if (this.over(into, limits[part.kind])) this.crash(into * 0.85, cause, part.limb);
    else if (type === 'rock' && !arm) {
      this.v.multiplyScalar(1 - TUNE.rockCost * Math.min(1, into / Math.max(this.v.length(), into)));
      this.wobble = Math.min(0.6, this.wobble + into * 0.05);
    }
  }

  // Rocks, trees and signs against each part of the body.
  limbs() {
    for (const [i, o] of this.course.solids.entries()) {
      if (this.mown.has(i)) continue;
      const d = A.copy(this.p).sub(o.p);
      const h = d.dot(o.up);
      if (h < -REACH || h > o.h + REACH || d.addScaledVector(o.up, -h).lengthSq() > (o.r + REACH) ** 2) continue;
      const rock = o.kind === 'rock';
      const wide = rock ? o.size * 0.93 : o.r + (this.sled && o.kind === 'tree' ? 0.45 * o.size : 0); // it catches the branches as well
      const low = LOW.copy(o.p).addScaledVector(o.up, rock ? o.size * 0.3 : 0), high = HIGH.copy(low).addScaledVector(o.up, rock ? 0 : o.h);
      const j = this.posed();
      const limits = rock ? ROCKS : TREES;
      let worst = null, most = -Infinity, deep = 0;
      for (const part of this.parts) {
        const far = nearest(j[part.a], j[part.b], low, high, SA, SB);
        const over = part.r + wide - far;
        if (over <= 0) continue;
        const n = NB.copy(SA).sub(SB).normalize();
        // Sideways out of it, except from on top
        const up = n.dot(o.up);
        if (up < 0.7) n.addScaledVector(o.up, -up);
        if (n.lengthSq() < 1e-4) n.copy(d);
        n.normalize();
        const bad = -this.v.dot(n) / limits[part.kind] + over * 0.01;
        if (bad > most) { most = bad; worst = part; deep = over; AT.copy(SA); NA.copy(n); }
      }
      if (worst && this.sled) this.mow(i, o);
      else if (worst) this.knock(worst, AT, NA, deep, limits, o.kind, o.kind, o);
    }
  }

  // The snowmobile goes straight through, and hardly notices.
  mow(i, o) {
    this.mown.add(i);
    const v = this.v.clone();
    if (v.lengthSq() < 36) v.copy(this.fwd(A)).multiplyScalar(6 * (Math.sign(this.v.dot(A)) || 1));
    this.v.multiplyScalar(1 - TUNE.mowCost[o.kind]);
    this.events.push({ type: 'mow', index: i, kind: o.kind, at: o, v });
  }

  // The finish gate, which is as solid as it looks. Whatever hits it has finished, however it goes on from there.
  gatePosts() {
    if (!this.course.barred) return;
    const { bars } = this.course;
    const { s } = bars[0];
    const d = A.copy(this.p).sub(s.p);
    if (Math.abs(d.dot(s.t)) > 4 || Math.abs(d.dot(s.r)) > s.w / 2 + 4 || Math.abs(d.dot(s.n)) > 12) return;
    let j = null, parts = LUMP;
    if (this.mode === 'ski') { j = this.posed(); parts = this.parts; } else BODYJ.pelvis.copy(this.p).addScaledVector(this.lastN, 0.3);
    j ??= BODYJ;
    // In short stretches of the way it came in this step, so that nothing is too fast for it
    const steps = Math.ceil((this.v.length() * DT) / 0.12) || 1;
    for (let k = steps - 1; k >= 0; k--) {
      const back = AT.copy(this.v).multiplyScalar((-DT * k) / steps);
      for (const part of parts) {
        for (let i = 0; i <= 3; i++) {
          SA.copy(j[part.a]).lerp(j[part.b], i / 3).add(back);
          for (const bar of bars) {
            const o = SB.copy(SA).sub(bar.p);
            const at = [o.dot(s.r), o.dot(s.n), o.dot(s.t)], out = at.map((v, a) => v - clamp(v, -bar.half[a], bar.half[a]));
            const far = Math.hypot(...out);
            if (far >= part.r) continue;
            const n = NA.set(0, 0, 0);
            if (far > 1e-4) n.addScaledVector(s.r, out[0]).addScaledVector(s.n, out[1]).addScaledVector(s.t, out[2]).divideScalar(far);
            else n.copy(this.v).negate().normalize();
            this.p.add(back);
            if (this.course.gates[this.nextGate]?.type === 'finish') this.finish(this.time, 'gate');
            this.knock(part, SA, n, part.r - far, BARS, 'wall', 'gate');
            return;
          }
        }
      }
    }
  }

  // Coming down on the head or the shoulders, which get there long before the skis do.
  headFirst() {
    if (this.up(A).dot(this.lastN) > HEADLONG && this.up(A).y > HEADLONG) return;
    const { under } = this;
    const j = this.posed();
    for (const [name, r, limb] of [['head', 0.17, 'head'], ['shL', 0.1, 'armL'], ['shR', 0.1, 'armR']]) {
      if (!this.course.query(j[name], under, EDGE, -1, 2) || under.block || (under.wall && !Course.inside(under))) continue;
      const { n } = under;
      if (under.h >= r || this.v.dot(n) >= 0 || this.up(A).dot(n) > HEADLONG) continue;
      this.p.addScaledVector(n, r - under.h);
      const drop = this.drop(n);
      this.v.addScaledVector(n, -this.v.dot(n));
      this.lastN.copy(n);
      return this.crash(Math.max(drop * 2, 7), 'landing', limb); // twice as bad as on the skis
    }
  }

  obstacles() {
    const limbs = this.rules >= 2 && this.mode === 'ski';
    if (limbs) this.limbs();
    else for (const [i, o] of this.course.solids.entries()) {
      if (this.mown.has(i)) continue;
      const d = A.copy(this.p).sub(o.p);
      const h = d.dot(o.up);
      if (h < -0.5 || h > o.h) continue;
      d.addScaledVector(o.up, -h);
      const dist = d.length();
      const min = o.r + 0.3;
      if (dist >= min) continue;
      d.divideScalar(dist || 1);
      const into = -this.v.dot(d);
      this.p.addScaledVector(d, min - dist);
      if (into <= 0) continue;
      this.v.addScaledVector(d, into * 1.3);
      if (into > (this.mode === 'wiped' ? 2 : 1)) this.events.push({ type: o.kind, impact: into, at: o });
      if (this.over(into, o.kind === 'rock' ? TUNE.rockHit : 6)) this.crash(into * 0.85, o.kind);
      else if (o.kind === 'rock' && this.mode === 'ski') {
        // Only a bump. It still takes most of the speed when hit squarely, and little in passing.
        this.v.multiplyScalar(1 - TUNE.rockCost * Math.min(1, into / Math.max(this.v.length(), into)));
        this.wobble = Math.min(0.6, this.wobble + into * 0.05);
      }
    }
    if (!this.down) return;
    this.course.cones.forEach((o, i) => {
      if (this.down.has(i)) return;
      const d = A.copy(this.p).sub(o.p);
      if (d.lengthSq() > 4) return;
      const h = d.dot(o.n);
      if (limbs && this.mode === 'ski') {
        const j = this.posed();
        HIGH.copy(o.p).addScaledVector(o.n, 0.75);
        if (!this.parts.some((part) => nearest(j[part.a], j[part.b], o.p, HIGH, SA, SB) < part.r + 0.16)) return;
      } else if (h < -0.5 || h > 0.95 || d.addScaledVector(o.n, -h).length() > (this.mode === 'wiped' ? 0.85 : 0.62)) return;
      this.down.add(i);
      this.events.push({ type: 'cone', index: i, v: this.v.clone(), away: d.dot(o.right) < 0 ? 1 : -1 });
      this.v.multiplyScalar(1 - (this.sled ? TUNE.mowCost.cone : TUNE.coneCost));
      if (this.mode === 'ski') this.wobble = Math.min(0.5, this.wobble + 0.18);
    });
  }

  // Touching a bear, at any speed, is the end of the run. High enough in the air is safe.
  bears() {
    this.shoo();
    if (this.finished || this.mauled || this.sled) return;
    const first = !this.tame;
    if (first) this.tame = new Set();
    for (const [i, o] of this.course.bears.entries()) {
      if (this.slain.has(i) || this.p.distanceToSquared(o.p) > 14400) continue;
      const { p, n, f } = this.bearNow(o, i);
      const d = A.copy(this.p).sub(p);
      const h = d.dot(n);
      d.addScaledVector(n, -h);
      d.addScaledVector(f, -clamp(d.dot(f), -0.75 * o.size, 0.85 * o.size)); // from the line down its back
      const gap = d.length();
      if (this.rules >= 2 && this.mode === 'ski' ? !this.touches(o, p, n, f) : h < -1 || h > 1.45 * o.size || gap > 0.5 * o.size + 0.35) { this.tame.delete(i); continue; }
      if (first) this.tame.add(i);
      if (this.tame.has(i)) continue;
      this.mauled = true;
      // Swatted off its feet
      if (gap > 0.01) d.divideScalar(gap); else d.copy(f);
      const into = Math.max(0, f.multiplyScalar(o.speed).sub(this.v).dot(d));
      this.v.addScaledVector(d, into).multiplyScalar(0.3).addScaledVector(d, 2.5).addScaledVector(n, 5);
      this.wipe('bear', 12 + into);
      this.events.push({ type: 'bear', index: i });
      return;
    }
  }

  bearNow(o, i) {
    const g = this.shy?.[i];
    return this.course.bearAt(o, this.time - (g ? g.late : 0), SPOT, g);
  }

  // Bears run from the snowmobile: sideways out of its way, over the edge if there is no room on the run, and
  // back to their path once it is well past. They walk that later from then on.
  shoo() {
    const { bears, samples } = this.course;
    if (!bears.length || (!this.sled && !this.shy)) return;
    this.shy ??= bears.map(() => null);
    const { hit } = this;
    const gone = this.v.dot(hit.t);
    bears.forEach((o, i) => {
      if (!this.shy[i] && (!this.sled || this.p.distanceToSquared(o.p) > 40000)) return;
      const g = (this.shy[i] ??= { x: 0, up: 0, v: 0, way: 0, late: 0, fell: 0 });
      if (g.fell < 0) return;
      const spot = this.bearNow(o, i);
      const ahead = (spot.s - this.sample - hit.u) * (gone < 0 ? -1 : 1);
      const apart = spot.x - hit.x, need = o.size + 0.9;
      const near = this.sled && this.onTop && ahead > -2.5 - o.size && ahead < Math.max(9, Math.abs(gone) * TUNE.shyAhead);
      const { w, wall } = samples[Math.max(0, Math.min(samples.length - 1, Math.round(spot.s)))];
      const flee = near && (g.fell || Math.abs(apart) < need);
      if (flee) {
        if (!g.way || g.v < 0.4) { // whichever way is shorter, if there is room to stand there
          g.way = Math.sign(apart) || 1;
          const fits = (k) => Math.abs(hit.x + k * need) < w / 2 - 0.45 * o.size;
          if (!fits(g.way) && (fits(-g.way) || hit.x * g.way > 0.3)) g.way *= -1;
        }
        // Nobody waits for one that is too slow
        const push = Math.abs(ahead) < 3 + 0.8 * o.size && Math.abs(apart) < 0.7 * need;
        g.v = push ? 22 : Math.min(TUNE.shySpeed, Math.max(2, g.v) + 30 * DT);
        g.x += g.way * g.v * DT;
      } else if (g.x && !g.fell && !near && Math.abs(ahead) > 12) {
        g.way = -Math.sign(g.x);
        g.v = Math.min(1.8, Math.abs(g.x) / DT);
        g.x += g.way * g.v * DT;
        if (Math.abs(g.x) < 0.02) g.x = g.v = 0;
      } else g.v = Math.max(0, g.v - 25 * DT);
      if (g.x || near) g.late += DT;
      // Up over a wall, and down the other side
      const past = Math.abs(spot.x) - w / 2;
      if (!g.fell) g.up = wall ? (WALL_H + 0.15) * smoothstep(1.3, 0.2, Math.abs(past)) : 0;
      if (past > EDGE + 0.45 * o.size || g.fell) {
        g.fell += 20 * DT;
        g.up -= g.fell * DT;
        g.x += g.way * 3 * DT;
        const low = this.ground ? this.ground(spot.p.x, spot.p.z) : -Infinity;
        if (spot.p.y <= low || g.up < -80) { g.up += Math.max(0, low - spot.p.y); g.v = 0; g.fell = -1; } // stays down there
      }
    });
  }

  // How much of the outer ski is out over the edge, when there is no wall.
  hanging(hit) {
    if (hit.wall || hit.guide || this.sled) return 0;
    const out = Math.abs(hit.x) + STANCE - hit.w / 2 - EDGE;
    return out <= 0 ? 0 : Math.sign(hit.x) * Math.sign(this.fwd(A).dot(hit.t) || 1) * Math.min(1, out / 0.12);
  }

  // Over the edge, with a ski or part of the body still on the run or against its side. What is still on it
  // is held up, and the rest is not, so the skier tips outwards and slides off instead of sinking through.
  // True if anything touches.
  brink() {
    const { near, p, v, w, course } = this;
    if (!course.nearest(p, near, 1.4, -BOARD - BODY[2], BODY[2]) || near.wall) return false;
    const edge = near.w / 2 + EDGE;
    if (Math.abs(near.x) <= edge) return false;
    const side = Math.sign(near.x);
    const n = near.flat.n, out = A.copy(near.flat.r).multiplyScalar(side), t = near.flat.t;
    const slant = (course.samples[near.i + 1].w - course.samples[near.i].w) / 2;
    const far = Math.abs(near.x) - edge; // how far the middle of the skier is past the edge
    const { curve } = course.samples[near.i], x = Math.abs(near.x);
    // Where a spot on the skier is: past the edge, and above the top of the board
    const past = (a) => far + a.dot(out) - slant * a.dot(t);
    const above = (a) => near.h + KERB + a.dot(n) - curve * ((x + a.dot(out)) ** 2 - x * x);
    const push = (a, dir, deep) => {
      const arm = D.crossVectors(a, dir);
      const heavy = 1 + arm.lengthSq() / SPREAD;
      const back = Math.min(deep, 0.15) / heavy;
      p.addScaledVector(dir, back);
      spin(this.q, E.copy(arm).multiplyScalar(back / SPREAD), 1);
      arm.crossVectors(a, dir);
      const into = -(v.dot(dir) + w.dot(arm));
      if (into > 0) {
        v.addScaledVector(dir, into / heavy);
        w.addScaledVector(arm, into / heavy / SPREAD);
      }
      return Math.max(0, into);
    };
    let touching = false;
    const r = new Vector3(), f = new Vector3(), u = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3(), dir = new Vector3();
    for (let round = 0; round < 3; round++) {
      r.set(1, 0, 0).applyQuaternion(this.q);
      this.fwd(f);
      this.up(u);
      for (const k of [-STANCE, STANCE]) {
        a.copy(r).multiplyScalar(k).addScaledVector(f, FRONT);
        b.copy(r).multiplyScalar(k).addScaledVector(f, -TAIL);
        const pa = past(a), pb = past(b);
        if (pa >= 0 && pb >= 0) continue;
        // The part of this ski that is over the board: it rests on the edge, or on whichever end is deepest
        const inner = pa < pb ? a : b;
        const at = Math.max(pa, pb) > 0 ? c.lerpVectors(a, b, pa / (pa - pb)) : c.lerpVectors(a, b, 0.5);
        const spot = above(at) < above(inner) ? at : inner;
        const deep = -above(spot);
        if (deep <= 0 || deep > BOARD) continue;
        const flat = u.dot(n);
        // Up again if it has only just come down on it. Otherwise it came in from the side, and goes back there.
        if (flat > 0.25 && deep < 0.1 + Math.max(0, -v.dot(n)) * DT * 1.5) {
          dir.copy(u);
          push(spot, dir, deep / flat);
        } else {
          dir.copy(out);
          push(inner, dir, -past(inner));
        }
        touching = true;
      }
      // Legs, hips and shoulders against the side of the board
      for (const [high, wide] of FLANKS) {
        a.copy(u).multiplyScalar(high);
        const d = wide - past(a), h = above(a);
        if (d <= 0 || h >= 0 || h < -BOARD) continue;
        dir.copy(out);
        const into = push(a, dir, d);
        if (into > 1.5) this.events.push({ type: 'wall', impact: into, of: 'edge' });
        touching = true;
      }
    }
    // The body is above the skis, so its weight goes over the edge first
    if (touching) w.addScaledVector(C.crossVectors(n, out), TUNE.topple * DT);
    return touching;
  }

  // Whether any part of the body is against a bear: its trunk, or its legs below that.
  touches(o, p, n, f) {
    if (this.p.distanceToSquared(p) > (o.size * 1.8 + REACH) ** 2) return false;
    const j = this.posed();
    return [0.35, 0.95].some((high) => {
      LOW.copy(p).addScaledVector(n, high * o.size).addScaledVector(f, -0.75 * o.size);
      HIGH.copy(LOW).addScaledVector(f, 1.6 * o.size);
      return this.parts.some((part) => nearest(j[part.a], j[part.b], LOW, HIGH, SA, SB) < part.r + 0.46 * o.size);
    });
  }

  // Hitting the side of the board from beside the run. True if that happened.
  flank({ x, w, over: h, flat: { r, n } }) {
    const side = Math.sign(x);
    const into = -this.v.dot(r) * side;
    const edge = w / 2 + EDGE;
    const was = h - this.v.dot(n) * DT;
    if (into <= 0 || Math.abs(x) + into * DT < edge || h > -STEP || h < -BOARD || was > -0.05 || was < -BOARD) return false;
    this.p.addScaledVector(r, side * edge - x);
    this.v.addScaledVector(r, side * into * 1.2);
    if (into > 1.5) this.events.push({ type: 'wall', impact: into, of: 'edge' });
    if (this.over(into, 7)) this.crash(into * 0.95, 'edge');
    return true;
  }

  // Hitting the run from behind or below, such as the outside of a loop. True if that happened.
  backs() {
    const { under, v } = this;
    const u = this.up(A);
    const tall = this.mode === 'ski' ? BODY : BODY.slice(0, 1); // someone who is down is as good as flat
    for (const at of tall) {
      if (!this.course.nearest(B.copy(this.p).addScaledVector(u, at), under, EDGE, -BOARD - 0.45, 0)) continue;
      const { n } = under;
      if (this.flank(under)) return true;
      const into = v.dot(n);
      if (into <= 0) continue;
      // How far the foremost part of the body is from the snow on the other side. All of it has to
      // have been behind that until now, or this is someone landing on it.
      const front = Math.max(...tall.map((h) => C.copy(this.p).addScaledVector(u, h).sub(under.c).dot(n)));
      const deep = front + BOARD;
      if (deep <= 0 || front - into * DT > -0.1) continue;
      this.p.addScaledVector(n, -deep);
      v.addScaledVector(n, -into * 1.3);
      if (into > 1.5) this.events.push({ type: 'wall', impact: into, of: 'under' });
      if (this.over(into, 6)) this.crash(into * 0.85, 'under');
      return true;
    }
    return false;
  }

  // Flying into the front of a landing.
  faces() {
    for (const run of this.course.runs) {
      const s = this.course.samples[run.first];
      if (this.course.gone?.has(run.first)) continue;
      const now = A.copy(this.p).sub(s.p);
      if (now.lengthSq() > 200) continue;
      const before = B.copy(this.prev).sub(s.p);
      if (before.dot(s.t) >= 0 || now.dot(s.t) < 0) continue;
      const h = now.dot(s.n) - s.curve * now.dot(s.r) ** 2;
      if (h > -STEP || h < -BOARD - BODY[2] || Math.abs(now.dot(s.r)) > s.w / 2 + EDGE) continue;
      const speed = this.v.dot(s.t);
      this.p.addScaledVector(s.t, -now.dot(s.t) - 0.4);
      this.v.addScaledVector(s.t, -speed * 1.2);
      this.crash(speed * 1.4, 'edge');
      return;
    }
  }

  checkGates() {
    if (this.finished) return;
    if (this.rules >= 2) this.line();
    const gate = this.course.gates[this.nextGate];
    if (!gate || this.finished || (this.rules >= 2 && gate.type === 'finish')) return;
    const { s } = gate;
    const a = A.copy(this.prev).sub(s.p).dot(s.t);
    const d = B.copy(this.p).sub(s.p);
    const b = d.dot(s.t);
    if (a >= 0 || b < 0) return;
    if (Math.abs(d.dot(s.r)) > s.w / 2 + 2 || d.dot(s.n) < -2 || d.dot(s.n) > 14) return;
    // Time at the line itself, not at the end of the step.
    const t = this.time - DT * (b / (b - a));
    if (gate.type === 'finish') return this.finish(t);
    this.pass(t);
    this.events.push({ type: 'checkpoint', index: this.nextGate - 1, time: t });
  }

  pass(time) {
    this.nextGate++;
    this.splits.push(time);
    this.speeds.push(this.speed);
  }

  // `by` is what was touched: the line or the gate.
  finish(time, by = 'line') {
    this.pass(time);
    this.finished = true;
    this.time = time;
    this.events.push({ type: 'finish', time, by });
  }

  // The finish line: it only counts for someone who is on the snow there, coming from either side. Says so if
  // they went over it, or left out a checkpoint.
  line() {
    const { gates, finish: { s } } = this.course;
    const a = A.copy(this.prev).sub(s.p).dot(s.t);
    const d = B.copy(this.p).sub(s.p);
    const b = d.dot(s.t), x = Math.abs(d.dot(s.r)), h = d.dot(s.n);
    if (b < -1 || x > s.w / 2 + 2 || h < -2 || h > 60) { this.passed = false; return; }
    const ready = gates[this.nextGate]?.type === 'finish';
    if (a < 0 && b >= 0) {
      this.passed = ready;
      if (!ready) this.events.push({ type: 'missed', index: this.nextGate });
    }
    // The tails of the skis are still on it after the feet have left it.
    if (ready && this.low && b >= 0 && b <= LINE && x <= s.w / 2 + EDGE && Math.abs(h) < 1) this.finish(a < 0 ? this.time - DT * (b / (b - a)) : this.time);
    else if (this.passed && b > LINE + 1) { this.passed = false; this.events.push({ type: 'missed', index: null }); }
  }
}

function spin(q, w, dt) {
  const len = w.length();
  if (len < 1e-6) return;
  Q.setFromAxisAngle(E.copy(w).divideScalar(len), len * dt);
  q.premultiply(Q).normalize();
}

// A copy that shares nothing with the original.
function twin(v) {
  if (typeof v !== 'object' || v === null) return v;
  if (v.clone) return v.clone();
  if (v instanceof Set) return new Set(v);
  if (Array.isArray(v)) return v.map(twin);
  return Object.fromEntries(Object.entries(v).map(([k, o]) => [k, twin(o)]));
}

const NONE = {};
const SPOT = { p: new Vector3(), n: new Vector3(), f: new Vector3() };
const TOUCH = 0.12; // this close to the snow is on it
const REACH = 2.2; // no part of the body is further from the skis than this
const HEADLONG = -0.17; // upside down, more or less
// m/s into something before it knocks the skier down, for each kind of part
const TREES = { core: 6, ski: 8, arm: 16 };
const ROCKS = { core: TUNE.rockHit, ski: TUNE.rockHit, arm: 18 };
const BARS = { core: 7, ski: 9, arm: Infinity }; // an arm can reach a post from between the walls
const LUMP = [{ a: 'pelvis', b: 'pelvis', r: 0.35, limb: 'body', kind: 'core' }]; // someone who is down
const UPWARD = V(0, 1, 0);
const BODYJ = newJoints();
const RIDEJ = { ...newJoints(), noseL: V(), noseR: V(), rearL: V(), rearR: V() };
const LOW = new Vector3(), HIGH = new Vector3(), SA = new Vector3(), SB = new Vector3(), NA = new Vector3(), NB = new Vector3(), AT = new Vector3();
const BESIDE = 0.3; // from the middle of the body to its side
const TIPS = 0.9; // and to the end of the skis
const STANCE = 0.16, FRONT = 0.9, TAIL = 0.75; // from the middle of the skier to each ski, its tip and its tail
const KERB = 0.04; // how far the top of the border is below the snow
const SPREAD = 0.3; // m^2, how hard it is to turn a skier over
const FLANKS = [[0.1, 0.24], [0.5, 0.22], [0.95, 0.25], [1.4, 0.27]]; // heights up the body, and how wide it is there
const STEP = 0.25; // skis ride up over an edge no higher than this
const BODY = [0, 0.9, 1.7]; // feet, middle and head, in metres up from the skis
const A = new Vector3();
const B = new Vector3();
const C = new Vector3();
const D = new Vector3();
const E = new Vector3();
const Q = new Quaternion();
