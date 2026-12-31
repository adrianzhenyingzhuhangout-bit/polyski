// One attempt at a course: steps the simulation, draws the skier, moves the camera,
// and records the run so a best time can be raced as a ghost.
import * as T from '../vendor/three.module.min.js';
import { SkierSim, DT, LATEST } from './physics.js';
import { BOARD, Course, CAP, WALL_W, clods } from './course.js';
import { Skier, Ragdoll, newJoints, JOINTS } from './skier.js';
import { Trails, Spray, Powder } from './effects.js';
import { Cones } from './cones.js';
import { Bears } from './bears.js';
import { Matter } from './matter.js';
import { Snowmobile } from './snowmobile.js';
import { Wreckage } from './wreckage.js';
import { Boost } from './boost.js';
import { Laser } from './laser.js';
import { Missiles } from './missiles.js';
import { Pilot } from './pilot.js';
import { dispose } from './course-mesh.js';
import { Tape, WAIT, BACK } from './replay.js';

const UP = new T.Vector3(0, 1, 0);
const GHOST_EVERY = 8;

const GHOST_SOLID = 20; // metres

const EQ = new T.Quaternion(), ER = new T.Quaternion(), ER_AXIS = new T.Vector3(), EM = new T.Matrix4();
function facing(look, up, out) {
  const right = new T.Vector3().crossVectors(look, up).normalize();
  return out.setFromRotationMatrix(EM.makeBasis(right, new T.Vector3().crossVectors(right, look), look.clone().negate()));
}

// Milliseconds to spend on planning in a frame: about a third of the time.
export const slice = (dt) => Math.min(30, Math.max(5, dt * 300));

export class Race {
  constructor(stage, { bot = false, startPiece = null, startSpeed = 18, ghost = null, tape = null, look = null, admin = false, onEvent = () => {} } = {}) {
    this.stage = stage;
    this.onEvent = onEvent;
    this.ghostData = ghost;
    this.startPiece = startPiece;
    this.startSpeed = startSpeed; // m/s, from a piece other than the start
    this.sim = new SkierSim(stage.course, stage.mountain.height);
    this.isBot = bot;
    this.replay = tape; // a recorded run to play back instead of reading the keys
    this.group = new T.Group();
    this.skier = new Skier({ look });
    this.trails = new Trails(stage.look, admin ? 5000 : undefined); // the snowmobile leaves far more behind
    this.spray = new Spray(stage.look);
    this.powder = new Powder(stage.look);
    this.matter = new Matter(stage.look);
    this.fine = stage.high === false ? 0.4 : 1; // less powder on low detail
    this.cones = new Cones(stage.course, stage.look, stage.mountain.height);
    // The skier on the menu follows a plan made without the cones that knock each other over.
    this.cones.fallen = (i) => { if (!bot) this.sim.down.add(i); };
    this.bears = new Bears(stage.course, stage.mountain.height);
    this.group.add(this.skier.group, this.bears.group, this.trails.mesh, this.spray.mesh, this.powder.mesh, this.cones.mesh);
    if (ghost) {
      this.ghost = new Skier({ ghost: true });
      this.group.add(this.ghost.group);
    }
    stage.scene.add(this.group);
    this.prevQ = new T.Quaternion();
    this.q = new T.Quaternion();
    this.askew = new T.Quaternion(); // how far the skis were from flat on the snow when they came down
    this.righting = 0; // seconds until they are drawn flat
    this.p = new T.Vector3();
    this.camDir = new T.Vector3(0, 0, -1);
    this.camUp = new T.Vector3(0, 1, 0);
    this.focus = new T.Vector3();
    this.from = newJoints();
    this.zoom = 0;
    this.jolt = 0; // metres the skier is lifted by rough ground right now
    this.first = false;
    this.restart();
  }

  remove() {
    this.missiles?.dispose();
    this.laser?.reset();
    this.wrecks?.reset();
    this.stage.scene.remove(this.group);
    dispose(this.group);
  }

  restart() {
    this.missiles?.clear();
    this.laser?.reset();
    const { course } = this.stage;
    const { sim } = this;
    let at = 4;
    let speed = 0;
    if (this.startPiece !== null) {
      at = Math.max(4, course.samples.findIndex((s) => s.piece === this.startPiece));
      if (at > 4) speed = this.startSpeed;
    }
    sim.reset(course.spawnAt(at), speed);
    sim.rules = this.replay?.rules ?? LATEST;
    sim.startRun(course.gates.filter((g) => g.i < at).length);
    this.practice = at > 4;
    if (this.isBot) {
      this.pilot ??= new Pilot(sim, { known: course.track.run });
      this.patience = 2.5; // seconds to stand there planning, at most
      this.plan = null;
    }
    this.waiting = !this.isBot && !this.replay;
    this.wrecks?.reset();
    if (this.boost) this.boost.on = 0;
    this.rode = false; // used the snowmobile, so this run does not count
    this.sled?.reset();
    this.tape = new Tape();
    this.replay?.rewind();
    this.held = false; // waiting at a checkpoint, with the clock running
    this.cones.reset();
    this.bears.reset();
    this.bears.slain = sim.slain;
    this.saved = null;
    this.frames = [];
    this.steps = 0;
    this.acc = 0;
    this.ragdoll = null;
    this.over = 0;
    this.extra = 0; // seconds since the clock stopped at the finish
    this.trails.clear();
    this.prevQ.copy(sim.q);
    this.righting = 0;
    this.hurt = 0; // from 1 down to 0 after every blow from a bear
    this.snapCamera();
  }

  // On or off the snowmobile. Not in the middle of a fall. True if that worked.
  mount(on = !this.sim.sled) {
    const { sim } = this;
    if (this.isBot || this.replay || sim.mode !== 'ski' || sim.finished) return false;
    if (!this.sled) {
      const { course, courseGroup, look, mountain } = this.stage;
      this.sled = new Snowmobile();
      this.wrecks = new Wreckage(course, courseGroup?.userData.things, look, mountain.height);
      this.boost = new Boost();
      this.laser = new Laser(this);
      this.missiles = new Missiles(this, this.laser);
      this.group.add(this.sled.group, this.wrecks.group, this.boost.group, this.laser.group, this.missiles.group);
    }
    this.sled.reset();
    this.sled.group.visible = on;
    sim.mount(on);
    if (!on) {
      this.laser.arm(false);
      this.boost.on = 0;
      this.boost.group.visible = false;
    }
    this.skier.setRide(on);
    this.trails.lift();
    return true;
  }

  // The laser gun on or off, which only the snowmobile has. The first shot starts the run. True if that worked.
  arm(on = !this.laser?.on) {
    const { sim } = this;
    if (!this.laser || !sim.sled || sim.mode !== 'ski') return false;
    this.laser.arm(on);
    if (on) this.go();
    return true;
  }

  // A missile, also from the snowmobile only. True if there was anything left to send it at.
  launch() {
    const { sim } = this;
    if (!this.missiles || !sim.sled || sim.mode !== 'ski' || !this.missiles.launch()) return false;
    this.rode = true;
    this.go();
    return true;
  }

  go() {
    if (!this.waiting) return;
    this.waiting = this.held = false;
    this.onEvent({ type: 'go' });
  }

  // Back to the last checkpoint, at a standstill, waiting for a key while the clock runs. There is no key for this
  // any more. It is here for best runs from when there was, so that they can still be watched.
  toCheckpoint() {
    const { sim, saved } = this;
    if (!saved || sim.finished || (sim.mode === 'wiped' && !this.soft)) return false;
    const { time, nextGate, splits } = sim;
    sim.reset({ p: saved.p, f: saved.f, n: saved.n });
    Object.assign(sim, { time, nextGate, splits, finished: false });
    if (!this.replay) this.tape.add(BACK);
    sim.down.clear();
    this.cones.reset();
    this.bears.reset();
    this.waiting = this.held = true;
    this.acc = 0;
    this.ragdoll = null;
    this.trails.lift();
    this.prevQ.copy(sim.q);
    this.righting = 0;
    this.hurt = 0; // from 1 down to 0 after every blow from a bear
    this.snapCamera();
    return true;
  }

  update(dt, keys) {
    const { sim } = this;
    if (this.isBot) this.pilot.work(slice(dt));
    if (this.waiting && !this.replay) {
      if (keys.up || keys.left || keys.right || keys.down || (keys.boost && sim.sled)) {
        this.waiting = this.held = false;
        this.onEvent({ type: 'go' });
      }
    }
    if (!this.waiting || this.held || this.replay) {
      this.acc = Math.min(this.acc + dt, 0.1);
      while (this.acc >= DT) {
        this.acc -= DT;
        if (this.isBot) this.followPlan();
        else if (this.replay) this.playTape();
        else if (this.held) this.wait();
        else this.tick(keys);
      }
    }
    const a = this.acc / DT;
    this.p.copy(sim.prev).lerp(sim.p, this.waiting ? 1 : a);
    this.q.copy(this.prevQ).slerp(sim.q, this.waiting ? 1 : a);
    if (this.righting > 0) {
      this.righting -= dt;
      this.q.premultiply(LEFT.identity().slerp(this.askew, T.MathUtils.smoothstep(this.righting / RIGHTING, 0, 1)));
    }

    this.skier.animate(sim, dt);
    if (this.skier.stepped && !this.waiting && this.onSoil) this.powder.burst(this.p, ZERO, 5 * this.fine, 1.2, this.powder.dust); // a puff under each boot
    if (this.skier.stepped && !this.waiting) this.onEvent({ type: 'step', ice: sim.hit.ice, soil: sim.hit.soil });
    this.jolt += ((this.onSoil ? this.clods() - this.sim.mire * 0.14 : 0) - this.jolt) * Math.min(1, 35 * dt);
    this.drawSkier(dt);
    this.hurt = Math.max(0, this.hurt - dt * 1.8);
    this.bears.draw(sim.time + this.extra, dt, -1, sim.shy);
    this.marks(dt);
    this.boost?.update(sim, this.p, this.q, dt, this.powder, this.spray, this.fine);
    this.spray.update(dt);
    this.powder.update(dt);
    this.playGhost();
    this.moveCamera(dt);
    this.laser?.update(dt);
    this.missiles?.update(dt);
  }

  get onSoil() { return this.sim.grounded && this.sim.hit.soil && this.sim.mode === 'ski'; }

  // How far the clods under the skis lift them. Skis are long, so they even out the worst of it.
  clods() {
    const { i, u, x } = this.sim.hit;
    return (clods(i + u - 0.5, x) + clods(i + u + 0.5, x)) / 2;
  }

  // How much the ground gives way under the skis: not at all where any of them is on the hard border.
  give() {
    const { sim } = this;
    const { hit } = sim;
    if (!sim.grounded || hit.wall) return 1;
    const wide = 0.2 + 0.9 * Math.abs(sim.fwd(new T.Vector3()).dot(hit.r));
    return T.MathUtils.clamp((hit.w / 2 - 0.4 - Math.abs(hit.x) - wide) / 0.3, 0, 1);
  }

  drawSkier(dt = 0) {
    const { sim } = this;
    const deep = this.skier.s.first && !sim.sled ? 0 : this.skier.s.sink;
    const at = this.p.clone().addScaledVector(sim.lastN, (this.jolt - deep) * this.give());
    if (sim.sled && (sim.mode === 'ski' || sim.mode === 'rise')) this.sled.place(at, this.q, sim, dt);
    if (sim.mode === 'wiped' || sim.mode === 'tumble') {
      this.ragdoll?.copyTo(this.skier.joints);
      this.skier.draw(true, this.ragdoll?.cut);
    } else {
      this.skier.pose(at, this.q);
      if (sim.mode === 'rise') {
        const t = T.MathUtils.smoothstep(1 - sim.timer / 0.55, 0, 1);
        for (const n of JOINTS) this.skier.joints[n].lerpVectors(this.from[n], this.skier.joints[n], t);
        this.skier.draw(t < 0.5);
      }
    }
  }

  // Changes over to the first or third person at once, for when nothing else moves.
  view(first) {
    this.first = first;
    this.skier.setFirst(first && !this.isBot);
    this.drawSkier();
    this.fov = null;
    this.moveCamera(0);
  }

  // One step of the plan. If a better one has turned up, changes over to it unless it is too late for that.
  followPlan() {
    const { pilot, steps } = this;
    if (!steps && !pilot.done && ((this.patience -= DT) > 0 || !pilot.version)) return;
    if (this.version !== pilot.version || !this.plan) {
      this.version = pilot.version;
      const { codes } = pilot;
      if (!this.plan || (codes.length > steps && this.plan.every((c, i) => i >= steps || c === codes[i]))) this.plan = codes;
    }
    this.tick(Tape.keys(this.plan[steps] || 0));
  }

  // The plan ran out short of the finish.
  get stranded() { return this.isBot && !!this.plan && this.steps >= this.plan.length && !this.sim.finished; }

  // One step of a recorded run.
  playTape() {
    let code = this.replay.next();
    if (code === BACK) {
      this.toCheckpoint();
      code = this.replay.next();
    }
    if (code === WAIT) return this.wait();
    this.waiting = this.held = false;
    this.tick(Tape.keys(code || 0));
  }

  wait() {
    if (!this.replay) this.tape.add(WAIT);
    this.sim.time += DT;
    this.steps++;
    if (!this.practice && this.steps % GHOST_EVERY === 0) this.record();
  }

  tick(keys) {
    const { sim } = this;
    this.prevQ.copy(sim.q);
    if (!this.isBot && !this.replay && !this.practice && !sim.finished) this.tape.add(Tape.code(keys));
    this.rode ||= sim.sled;
    sim.step(sim.finished ? COAST : keys);
    if (sim.mode !== 'ski') this.righting = 0;
    else if (sim.events.some((e) => e.type === 'land')) {
      // The snow puts the skis flat at once. The skier takes a moment to follow.
      this.askew.copy(this.prevQ).multiply(LEFT.copy(sim.q).invert());
      this.prevQ.copy(sim.q);
      this.righting = RIGHTING;
    }
    this.steps++;
    this.wrecks?.step(DT);
    this.laser?.step();
    this.sled?.slide(DT, this.stage.course, this.stage.mountain.height);
    this.cones.step(sim);
    if (sim.finished) this.extra += DT;
    this.maul();
    if (this.ragdoll) {
      this.ragdoll.dead = sim.mode === 'wiped';
      this.ragdoll.step(DT, !this.bears.attacker && (sim.mode === 'tumble' || sim.mode === 'wiped') ? this.ragTether().copy(sim.p).addScaledVector(sim.lastN, 0.3) : null, !this.bears.attacker && sim.onTop, this.bears.attacker ? null : sim.within);
      // Not again and again from a body that is only trembling
      if (this.ragdoll.impact > 6 && this.ragdoll.centre.distanceTo(this.ragdoll.burst) > 0.4) {
        this.ragdoll.burst.copy(this.ragdoll.centre);
        const { kind, i, on } = this.ragdoll.struck;
        this.debris(this.ragdoll.centre, ZERO, 10, 4, 5, 2.5, this.stuff(kind, i, on, this.ragdoll.centre));
        this.onEvent({ type: 'bounce', impact: this.ragdoll.impact });
      }
    }
    if (sim.mode === 'wiped') this.over += DT;
    if (!this.practice && !sim.finished && this.steps % GHOST_EVERY === 0) this.record();
    for (const e of sim.events) this.handle(e);
    sim.events.length = 0;
  }

  // The bear that got you, at work.
  maul() {
    const did = this.bears.tick();
    if (!did) return;
    const at = this.ragdoll.centre;
    this.hurt = 0.85;
    this.onEvent({ type: 'maul', what: did });
    if (did === 'throw') return;
    this.debris(at, ZERO, 60, 7, 26, 4, this.stuff('ground'));
  }

  ragTether() { return (this.tether ??= new T.Vector3()); }

  handle(e) {
    const { sim } = this;
    if (e.type === 'crash' || e.type === 'wipe') {
      this.soft = !!e.soft;
      const v = e.v.clone();
      const speed = v.length();
      if (!this.ragdoll) {
        this.skier.pose(sim.p, sim.q);
        this.ragdoll = new Ragdoll(this.skier.joints, v, this.stage.course, this.stage.mountain.height, { loseSkis: sim.sled || e.type === 'wipe' });
        this.ragdoll.mown = sim.mown;
        if (sim.sled) this.sled.leave(v);
      } else if (e.type === 'wipe') this.ragdoll.sticks = this.ragdoll.sticks.filter((s) => !isSki(this.ragdoll, s));
      if (e.type === 'wipe') this.ragdoll.shatter(e.impact, e.limb, e.again);
      this.debris(sim.p, v.multiplyScalar(0.35), e.type === 'wipe' ? 130 : 70, 5 + speed * 0.12, 36, 4 + speed * 0.08, this.stuff(e.cause === 'off' ? 'mountain' : e.cause));
      this.over = 0;
    } else if (e.type === 'bear') {
      this.hurt = 1;
      if (this.ragdoll) this.bears.attack(e.index, this.ragdoll);
    } else if (e.type === 'cone') {
      this.cones.knock(e.index, e.v, e.away);
      this.debris(this.stage.course.cones[e.index].p, e.v.clone().multiplyScalar(0.35), 11, 3.5, 4, 2, this.stuff('cone'));
    } else if (e.type === 'mow') {
      this.wrecks?.fell(e.index, e.v);
      const at = e.at.p.clone().addScaledVector(e.at.up, e.kind === 'rock' ? e.at.size * 0.6 : 1), big = Math.min(2, e.at.size);
      this.debris(at, e.v.clone().multiplyScalar(0.55), (e.kind === 'sign' ? 14 : 34) * big, 7, (e.kind === 'sign' ? 6 : 24) * big, 4, this.stuff(e.kind));
      if (e.kind === 'tree') this.debris(at.addScaledVector(e.at.up, 3 * e.at.size), e.v.clone().multiplyScalar(0.3), 40 * big, 4, 26 * big, 4, this.stuff('tree'));
    } else if (e.type === 'tree') {
      // Snow and needles shaken out of the branches
      const top = e.at.p.clone();
      top.y += e.at.size * 3;
      const load = Math.min(1, e.impact / 12);
      this.debris(top, ZERO, 40 * load, 3, 26 * load, 3, this.stuff('tree'));
    } else if (e.type === 'rock' || e.type === 'sign' || e.type === 'wall') {
      // A knock that may be nothing worse
      const hard = Math.min(1, e.impact / 12);
      this.debris(sim.p, sim.v.clone().multiplyScalar(0.3), 6 + 24 * hard, 3 + 2 * hard, 10 * hard, 2.5, this.stuff(e.of || e.type));
    } else if (e.type === 'rise') {
      this.ragdoll?.copyTo(this.from);
      this.ragdoll = null;
    } else if (e.type === 'land' && e.air > 0.25) {
      if (!sim.hit.ice) {
        const v = sim.v.clone().multiplyScalar(0.45);
        this.debris(sim.p, v, Math.round(14 + e.impact * 2.6), 4 + e.impact * 0.12, 8 + e.impact * 1.5, 3 + e.impact * 0.15, this.stuff('ground'));
      }
      this.trails.lift();
    } else if (e.type === 'takeoff') this.trails.lift();
    else if (e.type === 'checkpoint') {
      // Standing on the line, where they crossed it, facing down the run.
      const { s } = this.stage.course.gates[e.index];
      const x = T.MathUtils.clamp(sim.p.clone().sub(s.p).dot(s.r), 1 - s.w / 2, s.w / 2 - 1);
      this.saved = { p: this.stage.course.stand(s, x), f: s.t.clone(), n: s.n.clone() };
      if (s.curve) this.saved.f = this.stage.course.spot(s.s, x, this.saved).t.clone(); // on the slope there
    } else if (e.type === 'finish') e.frames = this.frames;
    this.onEvent(e);
  }

  // Lumps and dust at once, in the colours of what they come off.
  debris(p, v, lumps, power, dust, spread, colours) {
    if (colours === this.matter.of.soil) { lumps *= 1.5; dust *= 2; } // crumbles, and is dry
    this.spray.burst(p, v, lumps, power, this.ground(), colours);
    this.powder.burst(p, v, dust * this.fine, spread, colours === this.matter.of.soil ? this.powder.dust : colours);
  }

  // The colours of something hit, here or at a sample of the course.
  stuff(kind, i = this.sim.hit.i, on = this.sim.hit, at = this.sim.p) {
    if (kind === 'mountain') kind = this.stage.mountain.rocky?.(at.x, at.z) ? 'rock' : 'snow';
    return this.matter.find(kind, this.stage.course.samples[i], on);
  }

  // The surface underfoot, for lumps of snow to land on.
  ground() { return { p: this.sim.p, n: this.sim.lastN }; }

  // Tracks in the snow, and spray off the outside edge.
  marks(dt) {
    const { sim } = this;
    if (!sim.grounded || sim.mode !== 'ski' || sim.speed < 0.6) return;
    if (sim.sled) return this.waiting ? undefined : this.tracks(dt);
    const travel = sim.v.clone().normalize();
    const n = sim.lastN;
    const side = new T.Vector3().crossVectors(sim.fwd(new T.Vector3()), n);
    const spots = [-0.16, 0.16].map((x) => this.p.clone().addScaledVector(side, x));
    if (this.waiting) return;
    // Nothing marks the border, so tracks stop where the snow does.
    const { hit } = sim;
    const end = hit.w / 2 - (hit.ice ? 0.2 : 0.4), turned = new T.Vector3().crossVectors(travel, n).dot(hit.r);
    const bare = Math.abs(hit.x) > end;
    if (hit.ice) spots.forEach((s, k) => (Math.abs(hit.x + side.dot(hit.r) * (k ? 0.16 : -0.16)) > end ? this.trails.lift(k) : this.trails.scratch(s, k, travel, n, sim.slip)));
    else if (bare && Math.abs(turned) < 0.2) this.trails.lift();
    else {
      const room = Math.abs(turned) < 0.2 ? [-Infinity, Infinity] : [(-end - hit.x) / turned, (end - hit.x) / turned].sort((a, b) => a - b);
      if (hit.soil) this.trails.till(this.p.clone().addScaledVector(n, this.clods() + 0.01), travel, n, sim.slip, sim.compress, room);
      else this.trails.plough(this.p, travel, n, sim.slip, sim.compress, room);
    }
    const bite = Math.abs(Math.sin(sim.slip)) * Math.min(1, sim.speed / 14) * (hit.ice ? 0.15 : 1) * (bare ? 0.25 : 1);
    const { ice, soil } = sim.hit;
    const loose = soil ? this.matter.of.soil : undefined; // snow unless told otherwise
    const chips = this.matter.of.ice;
    const ground = this.ground();
    // Ice gives off a little fine dust when scraped, and nothing at all in a glide.
    // Soil crumbles all the time, and the crumbs stay strewn along the track.
    const due = (this.spray.due += dt * (soil ? sim.speed * 10 + bite * 360 : ice ? (bite > 0.04 ? bite * 700 : 0) : bite > 0.1 ? 20 + bite * 330 : sim.speed * 0.9));
    const out = side.multiplyScalar(Math.sign(sim.v.dot(side)) || 1);
    for (let i = 0; i < Math.min(14, Math.floor(due)); i++) {
      const s = spots[i % 2].clone().addScaledVector(sim.fwd(new T.Vector3()), Math.random() * 1.6 - 0.8);
      const v = sim.v.clone().multiplyScalar(0.55).addScaledVector(out, bite * sim.speed * 0.3).addScaledVector(n, 0.6 + bite * 3.6);
      if (ice) this.spray.emit(s, v.addScaledVector(n, 0.5), 1.4, 0.03, 0.3, null, chips);
      else if (soil) {
        // Off both skis, and some of it from the tips, fast enough to be seen before it is left behind
        const clod = Math.random() < 0.3, fan = (i % 2 ? 1 : -1) * Math.sign(sim.v.dot(side) || 1) * (1 - bite);
        s.addScaledVector(travel, Math.random() * 1.2 * (1 - bite));
        v.copy(sim.v).multiplyScalar(0.55 + Math.random() * 0.4 * (1 - bite * 0.6)).addScaledVector(out, bite * sim.speed * 0.3 + fan * sim.speed * Math.random() * 0.09).addScaledVector(n, 0.8 + bite * 3 + Math.random() * (1 + sim.speed * 0.07));
        this.spray.emit(s, v, 1.8 + bite * 2.4, clod ? 0.09 + bite * 0.055 : 0.045 + bite * 0.025, clod ? 2.6 : 1.4, ground, loose);
      } else if (Math.random() < 0.18) this.spray.emit(s, v, 1.6 + bite * 2, 0.08 + bite * 0.09, 1.8, ground, loose); // a clod
      else this.spray.emit(s, v, 1.2 + bite * 2.4, 0.05 + bite * 0.085, 0.45 + bite * 0.5, ground, loose);
    }
    this.spray.due -= Math.floor(due);
    // Two plumes where the poles drag, and little chips on ice.
    this.digs = (this.digs || 0) + dt * sim.poling * Math.min(1, sim.speed / 9) * 130;
    for (; this.digs >= 1; this.digs--) {
      const k = Math.floor(this.digs) % 2 ? 'L' : 'R';
      const tip = this.skier.joints['ha' + k].clone().addScaledVector(this.skier.poleDir[k], 0.98);
      const v = sim.v.clone().multiplyScalar(0.75).addScaledVector(n, 0.8 + Math.random() * 1.6);
      if (ice) this.spray.emit(tip, v, 1.1, 0.03, 0.3, null, chips);
      else this.spray.emit(tip, v, 1.3, 0.05 + Math.random() * 0.05, 0.6, ground, loose);
    }
    if (ice) return;
    if (soil) return this.dust(dt, bite, out);
    // A veil of powder: a wisp behind the tails at speed, a cloud off the edges in a slide.
    this.powder.due += dt * this.fine * (Math.max(0, sim.speed - 7) * 1.1 + bite * 170);
    for (; this.powder.due >= 1; this.powder.due--) {
      const s = this.p.clone().addScaledVector(sim.fwd(new T.Vector3()), -Math.random() * (0.9 - bite * 0.4)).addScaledVector(n, 0.1);
      const v = sim.v.clone().multiplyScalar(0.35 + bite * 0.15).addScaledVector(out, bite * sim.speed * 0.16).addScaledVector(n, 0.5 + bite * 1.8);
      this.powder.emit(s, v, 0.8 + bite * 1.6, 0.5 + bite * 1.3, 0.16 + bite * 0.14, 0.7 + bite * 0.7);
    }
  }

  // What the snowmobile leaves behind: its tracks, what the belt throws up at the back, and what the skis
  // plough aside when it brakes.
  tracks(dt) {
    const { sim } = this;
    const n = sim.lastN, f = sim.fwd(new T.Vector3()), side = new T.Vector3().crossVectors(f, n);
    const place = (x, z) => this.p.clone().addScaledVector(side, x).addScaledVector(f, z).addScaledVector(n, 0.1);
    const print = (x, z) => {
      const c = place(x, z), hit = (this.treadHit ??= Course.hit());
      if (!this.stage.course.query(c, hit, 0, -0.6, 0.8) || hit.block) return null;
      const end = hit.w / 2 - 0.4, turned = side.dot(hit.r);
      if (Math.abs(hit.x) > end) return null; // on the border
      const room = Math.abs(turned) < 0.2 ? [-Infinity, Infinity] : [(-end - hit.x) / turned, (end - hit.x) / turned].sort((a, b) => a - b);
      return { c: c.addScaledVector(hit.n, (hit.soil ? clods(hit.i + hit.u, hit.x) + 0.025 : 0) - hit.h), n: hit.n.clone(), side: side.clone(), room, on: hit.ice ? 'ice' : hit.soil ? 'soil' : 'snow' };
    };
    this.trails.tread([print(-0.5, 0.95), print(0.5, 0.95), print(0, -0.5)]);

    const { ice, soil } = sim.hit;
    const of = ice ? this.matter.of.ice : soil ? this.matter.of.soil : undefined;
    const ground = this.ground();
    const spin = sim.gas * (1 - 0.55 * Math.min(1, sim.speed / 62)), fast = Math.min(1, sim.speed / 30);
    this.spray.due += dt * (ice ? 0.35 : 1) * (spin * 150 + fast * 35 + sim.braking * fast * 150);
    for (let i = Math.min(14, Math.floor(this.spray.due)); i > 0; i--) {
      if (Math.random() * (spin * 150 + fast * 35 + 1) < spin * 150 + fast * 35 && !(sim.braking && i % 2)) {
        const v = sim.v.clone().multiplyScalar(0.45).addScaledVector(f, -spin * (2 + Math.random() * 5)).addScaledVector(n, 1.2 + (spin * 3.6 + fast) * Math.random());
        this.spray.emit(place((Math.random() - 0.5) * 0.4, -1.35), v, 1.3 + spin, ice ? 0.03 : 0.05 + Math.random() * 0.08, ice ? 0.3 : 0.9, ice ? null : ground, of);
      } else {
        const k = i % 4 < 2 ? -1 : 1;
        this.spray.emit(place(k * 0.5, 1.3), sim.v.clone().multiplyScalar(0.8).addScaledVector(side, k * (1 + Math.random() * 3)).addScaledVector(n, 1 + Math.random() * 2.4), 1.2, ice ? 0.03 : 0.08, 0.6, ice ? null : ground, of);
      }
    }
    this.spray.due -= Math.floor(this.spray.due);
    if (ice) return;
    this.powder.due += dt * this.fine * (spin * 95 + fast * 40 + sim.braking * fast * 60);
    for (; this.powder.due >= 1; this.powder.due--) {
      const v = sim.v.clone().multiplyScalar(0.35).addScaledVector(f, -spin * 3).addScaledVector(n, 0.7 + spin * 2.2 * Math.random());
      const at = place((Math.random() - 0.5) * 0.5, -1.3 - Math.random() * 0.4);
      if (soil) this.powder.emit(at, v, 1.4, 1.0 + spin * 0.6, 0.5, 1.4, this.powder.dust, 0.3);
      else this.powder.emit(at, v, 1.2 + spin, 0.6 + spin * 0.8, 0.2 + spin * 0.1, 0.9 + spin * 0.4);
    }
  }

  // Dirt off soil. Half of it is grit, dark and heavy, thrown up behind in an arc that rains back down. The
  // rest is a low brown haze that rolls out to both sides, or off the edges in a slide, and hangs there.
  dust(dt, bite, out) {
    const { sim, powder } = this;
    const n = sim.lastN, fwd = sim.fwd(new T.Vector3()), side = new T.Vector3().crossVectors(fwd, n);
    powder.due += dt * this.fine * (Math.min(260, sim.speed * 13) + bite * 90);
    for (; powder.due >= 1; powder.due--) {
      const k = Math.random() < 0.5 ? -1 : 1; // which ski
      const s = this.p.clone().addScaledVector(fwd, (0.9 - Math.random() * 2.1) * (1 - bite) - bite * (0.3 + Math.random() * 0.6)).addScaledVector(side, k * 0.18 * (1 - bite)).addScaledVector(n, 0.1);
      const v = sim.v.clone().multiplyScalar((0.45 + Math.random() * 0.5) * (1 - bite * 0.45)).addScaledVector(out, bite * sim.speed * 0.2).addScaledVector(side, k * Math.random() * (1 - bite) * sim.speed * 0.17).addScaledVector(n, 0.6 + bite * 1.4 + Math.random() * 0.9);
      if (Math.random() < 0.5) {
        v.addScaledVector(n, 1.4 + Math.min(2.6, sim.speed * 0.13) + Math.random() * 1.4);
        powder.emit(s, v, 1.6 + bite * 2, 0.5 + Math.random() * 0.35 + bite * 0.3, 0.95, 0.75, powder.grit, 7.5);
      } else powder.emit(s, v, 1.1 + bite * 1.6, 1.0 + bite * 0.7, 0.5, 1.5 + bite * 0.6, powder.dust, 0.3);
    }
  }

  record() {
    const { sim } = this;
    const { s } = this.skier;
    const r = (v, k = 1000) => Math.round(v * k) / k;
    this.frames.push([r(sim.p.x, 100), r(sim.p.y, 100), r(sim.p.z, 100), r(sim.q.x), r(sim.q.y), r(sim.q.z), r(sim.q.w),
      r(s.crouch, 100), r(s.leanF, 100), r(s.leanS, 100), r(s.slip, 100), r(s.roll, 100), r(s.air, 10), r(s.speed, 1)]);
  }

  playGhost() {
    if (!this.ghost) return;
    const f = this.ghostData;
    const at = (this.sim.time / DT) / GHOST_EVERY - 1;
    const i = Math.floor(at);
    this.ghost.group.visible = !this.waiting && i >= 0 && i < f.length - 1;
    if (!this.ghost.group.visible) return;
    const a = f[i], b = f[i + 1], t = at - i;
    GP.set(a[0], a[1], a[2]).lerp(GB.set(b[0], b[1], b[2]), t);
    GQ.set(a[3], a[4], a[5], a[6]).slerp(GR.set(b[3], b[4], b[5], b[6]), t).normalize();
    const m = (k) => a[k] + (b[k] - a[k]) * t;
    this.ghost.pose(GP, GQ, { crouch: m(7), leanF: m(8), leanS: m(9), slip: m(10), roll: m(11), air: m(12), speed: m(13), push: 0, phase: 0 });
    this.ghostAt = GP;
    // Gone when it is inside the player, solid from 20 m away.
    this.ghost.material.opacity = Math.min(1, Math.max(0, (GP.distanceTo(this.p) - 0.6) / (GHOST_SOLID - 0.6)));
  }

  aim() {
    const { sim } = this;
    const dir = sim.fwd(new T.Vector3());
    if (this.laser?.live) return dir.setY(T.MathUtils.clamp(dir.y, -0.9, 0.9)).normalize(); // where the gun points
    if (sim.flying && sim.mode === 'ski') { // up and down with it, but never quite straight
      const up = Math.max(-0.7, Math.min(0.7, sim.boosted ? dir.y * 0.85 : sim.v.y / 45));
      return dir.setY(0).normalize().multiplyScalar(Math.sqrt(1 - up * up)).setY(up);
    }
    if (sim.speed > 2.5) dir.multiplyScalar(0.3).add(sim.v.clone().divideScalar(sim.speed)).normalize();
    if (sim.mode === 'wiped') dir.copy(this.camDir);
    else if (sim.finished && sim.speed < 2.5) dir.copy(this.camDir);
    // Do not stare straight down in free fall.
    else if (!sim.grounded && dir.y < -0.75) dir.setY(-0.75).normalize();
    return dir;
  }

  snapCamera() {
    this.p.copy(this.sim.p);
    this.camDir.copy(this.aim());
    this.camUp.copy(UP);
    this.focus.copy(this.sim.p);
    this.fov = 64;
    this.moveCamera(0, true);
  }

  moveCamera(dt, snap = false) {
    if (!this.first) this.wasFirst = false;
    const { sim } = this;
    const { camera } = this.stage;
    const k = (rate) => (snap ? 1 : 1 - Math.exp(-rate * dt));
    const loop = sim.grounded && sim.hit.guide && sim.mode === 'ski', gun = !!this.laser?.live;
    this.camDir.lerp(this.aim(), k(loop || gun ? 13 : 5.5)).normalize();
    this.sights = (this.sights || 0) + ((gun ? 1 : 0) - (this.sights || 0)) * k(9);
    const n = sim.lastN;
    this.wantUp = (this.wantUp || new T.Vector3()).copy(UP);
    if (loop) this.wantUp.copy(n);
    else if (sim.grounded) this.wantUp.lerp(n, 0.3).normalize();
    this.camUp.lerp(this.wantUp, k(loop ? 12 : 4)).normalize();
    const rag = this.ragdoll && sim.mode === 'wiped';
    // While a bear has hold of you the view stays on the bear, as you are all over the place.
    const bear = rag && this.bears.attacker?.phase === 'bite' && this.bears.attacker.b;
    if (bear) this.focus.lerp(bear.p.clone().addScaledVector(bear.n, 1.2 * bear.size).addScaledVector(bear.look, bear.size), k(6));
    else this.focus.lerp(rag ? this.ragdoll.centre : this.p, rag ? k(this.bears.attacker ? 7 : 14) : 1);
    const v = Math.min(1, sim.speed / 46);
    const first = this.first && !this.isBot; // falls included
    this.skier.setFirst(first);
    if (first) return this.eyes(dt, k, v);
    // Leaning forward brings the camera in close behind the skier.
    this.zoom += ((rag || gun ? 0 : Math.max(0, sim.leanF)) - this.zoom) * k(3.5);
    const near = 1 - this.zoom * 0.36;
    const dist = rag ? 7.5 : (5.4 + v * 0.8 + (sim.sled ? 1.3 : 0)) * near;
    const right = new T.Vector3().crossVectors(this.camDir, this.camUp).normalize();
    const up = new T.Vector3().crossVectors(right, this.camDir).normalize().lerp(this.camUp, 0.6).normalize();
    camera.position.copy(this.focus).addScaledVector(this.camDir, -dist).addScaledVector(up, rag ? 3 : 2.35 * (near + 0.12 * this.zoom));
    const floor = this.stage.mountain.height(camera.position.x, camera.position.z) + 1;
    if (camera.position.y < floor) camera.position.y = floor;
    this.clear(camera.position, up, snap, dt);
    camera.up.copy(this.camUp);
    // With the gun out it looks over the rider, almost along the snow, so that what is in the middle is well ahead.
    camera.lookAt(new T.Vector3().copy(this.focus).addScaledVector(this.camDir, rag ? 0 : 5).addScaledVector(up, rag ? 0.4 : 1 + 0.6 * this.sights));
    this.lens(62 + v * v * 30, k);
    this.stage.focus.copy(this.focus);
  }

  // Brings the camera in along its line of sight until no track is in between, or around it. In at once, and back out
  // bit by bit.
  clear(at, up, snap, dt) {
    const from = FROM.copy(this.focus).addScaledVector(up, 0.9), way = WAY.copy(at).sub(from), long = way.length();
    const free = (u) => !this.buried(SPOT.copy(from).addScaledVector(way, u));
    let room = 1, open = false;
    for (let d = 0; d <= long; d += 0.25) {
      const u = d / long;
      if (free(u)) { open = true; room = 1; continue; }
      if (!open) continue; // starts out inside something: nothing to go by yet
      let lo = Math.max(0, u - 0.25 / long), hi = u;
      for (let i = 0; i < 5; i++) { const mid = (lo + hi) / 2; if (free(mid)) lo = mid; else hi = mid; }
      room = lo;
      break;
    }
    this.room = snap || this.room === undefined ? room : Math.min(room, this.room + (1.02 - this.room) * (1 - Math.exp(-3.5 * dt)));
    if (this.room < 1) at.copy(from).addScaledVector(way, this.room);
  }

  // Whether a spot is in the track or up against it: the snow, the board under it, a wall or a ramp.
  buried(p) {
    const hit = (this.eyeHit ??= Course.hit());
    if (!this.stage.course.query(p, hit, 0.75, -BOARD - 0.4, 2)) return false;
    if (hit.block || (hit.h < 0.35 && hit.h > -BOARD - 0.35 - hit.lift)) return true;
    return hit.wall && Math.abs(Math.abs(hit.x) - hit.w / 2 + WALL_W / 2) < WALL_W / 2 + 0.15 && hit.h + hit.lift < CAP + 0.1;
  }

  lens(fov, k) {
    const { camera } = this.stage;
    fov += (this.boost?.on || 0) * this.sim.power * 13;
    this.fov = this.fov === null ? fov : this.fov + (fov - this.fov) * k(4);
    camera.fov = this.fov;
    // Narrow windows still need to see the sides of the run.
    if (camera.aspect < 1) camera.fov = Math.min(95, this.fov * (1 + (1 - camera.aspect) * 0.35));
    camera.updateProjectionMatrix();
  }

  // First person: from the goggles. The view leans with the skier, turns with the body in the air, and
  // goes along for the ride in a fall.
  eyes(dt, k, v) {
    const { sim, skier } = this;
    const { camera } = this.stage;
    const { joints, s } = skier;
    const down = sim.mode !== 'ski';
    // The view stays with the body if the head comes off.
    const head = this.ragdoll?.cut.head ? joints.chest.clone().sub(joints.pelvis).setLength(0.27).add(joints.chest) : joints.head;
    const look = new T.Vector3(), up = new T.Vector3();
    if (down) {
      // Out of the front of the body as it lies.
      up.subVectors(head, joints.pelvis).normalize();
      look.crossVectors(up, joints.shR.clone().sub(joints.shL)).normalize();
      if (look.lengthSq() < 0.5) look.copy(this.camDir);
      // Face down there is nothing but snow to see, so look up along the way it is sliding.
      const buried = Math.max(0, -look.y - 0.35);
      look.addScaledVector(this.camDir, buried * 1.6);
      look.y = Math.max(look.y, -0.45);
      look.normalize();
    } else {
      look.copy(this.camDir).multiplyScalar(0.7).addScaledVector(sim.fwd(new T.Vector3()), 0.3).normalize();
      up.copy(this.camUp);
    }
    const want = facing(look, up, EQ);
    if (!down) {
      want.slerp(this.q, s.air); // in the air the view is fixed to the body
      // Side to side as the body leans, and down or up with leaning forward or back.
      want.multiply(ER.setFromAxisAngle(ER_AXIS.set(0, 0, 1), -(s.roll * 0.85 + s.leanS * s.air * 0.12)));
      want.multiply(ER.setFromAxisAngle(ER_AXIS.set(1, 0, 0), (-0.2 - s.leanF * 0.13) * (1 - 0.68 * (this.sights || 0))));
    }
    // Falls are smoothed so they stay watchable, and getting up eases back in.
    this.steady = down ? 7 : Math.min(18, (this.steady ?? 18) + dt * 12);
    this.eye = (this.eye || new T.Quaternion()).slerp(want, this.wasFirst ? k(Math.min(this.steady, sim.wobble > 0.05 && sim.grounded ? 6 : 18)) : 1).normalize();
    this.wasFirst = true;
    camera.quaternion.copy(this.eye);
    camera.position.copy(head).add(look.set(0, 0.12, down ? 0 : 0.12).applyQuaternion(this.eye));
    if (down) this.aboveSnow(camera.position, 0.3);
    this.lens(80 + v * v * 22, k);
    this.stage.focus.copy(this.focus);
  }

  aboveSnow(p, room) {
    const hit = (this.eyeHit ??= Course.hit());
    if (this.stage.course.query(p, hit, 0.1, -1, 2) && hit.h < room) p.addScaledVector(hit.n, room - hit.h);
    p.y = Math.max(p.y, this.stage.mountain.height(p.x, p.z) + room);
  }

  // How the camera is travelling, for the speed blur.
  get motion() { return this.waiting || this.sim.mode === 'wiped' ? ZERO : this.sim.v; }
}

const isSki = (rag, s) => ['tipL', 'tipR', 'talL', 'talR'].some((n) => rag.pt[n] === s.a || rag.pt[n] === s.b)
  && !(['tipL', 'tipR'].some((n) => rag.pt[n] === s.a) && ['talL', 'talR'].some((n) => rag.pt[n] === s.b));
const FROM = new T.Vector3(), WAY = new T.Vector3(), SPOT = new T.Vector3();
const COAST = {};
const RIGHTING = 0.35;
const LEFT = new T.Quaternion();
const ZERO = new T.Vector3();
const GP = new T.Vector3();
const GB = new T.Vector3();
const GQ = new T.Quaternion();
const GR = new T.Quaternion();
