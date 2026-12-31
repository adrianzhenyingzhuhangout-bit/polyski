// Screens, keys and the frame loop.
import { Stage } from './stage.js';
import { Race, slice } from './race.js';
import { Editor } from './editor.js';
import { Sound } from './sound.js';
import { TRACKS } from './tracks.js';
import { COMMUNITY } from './community.js';
import { Timer, lengthOf } from './length.js';
import { gradeIcon, runOutline } from './icons.js';
import { Wardrobe } from './wardrobe.js';
import { CHOICES, COLOURS, EXTRAS, cleanLook, randomLook } from './looks.js';
import { Online } from './online.js';
import { pinBoxes } from './admin.js';
import { dirOf } from './keys.js';
import { Confetti } from './confetti.js';
import { remade, reveal } from './motion.js';
import { Tape } from './replay.js';
import { GRADES, cleanTrack, decodeTrack, encodeTrack, makePiece, newId, trackKey } from './pieces.js';
import { bestFor, customTracks, deleteCustom, dropTape, saveBest, saveCustom, saveSettings, touchOn, settings } from './store.js';

const $ = (id) => document.getElementById(id);
const stage = new Stage($('view'));
const sound = new Sound();
const wardrobe = new Wardrobe(stage);
const confetti = new Confetti($('confetti'));
const keys = { left: false, right: false, up: false, down: false, boost: false }; // boost is for the snowmobile
const isBoost = (e) => e.code === 'Digit0' || e.code === 'Numpad0' || e.key === '0';

let screen = 'menu';
let selected = TRACKS[0];
let scenery = null; // the official level behind the home screen, another one each time
let race = null;
let paused = false;
let ended = false; // the run is over and a card is up
let testing = false; // racing from the editor
let hintDone = false;
let splitTimer = 0;
let tab = 'official';
let admin = false;
let asking = false; // the PIN was right, but the admin still has to sign in
let note = '';

const timer = new Timer(() => { if (screen === 'menu') showLengths(); else if (screen === 'editor') editor.stats(); });
const editor = new Editor(stage, { timer, onTest: testRun, onExit: () => { selected = editor.track; tab = 'custom'; note = ''; $('menu').dataset.view = 'levels'; showMenu(); } });
const online = new Online(() => { if (screen === 'menu') list(); });

const clock = (t) => {
  const ms = Math.round(t * 1000);
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
const gap = (d) => (d < 0 ? '-' : '+') + Math.abs(d).toFixed(3);
const fingers = new Map(); // which touch button each finger is on, or null in between
const clearKeys = () => {
  for (const k in keys) keys[k] = false;
  fingers.clear();
  for (const b of $('touch').children) b.classList.remove('on');
};

function setEnded(on) {
  ended = on;
  if (!on) confetti.stop();
  document.body.classList.toggle('ended', on);
}

// Music is for the menus, and for levels too if that is switched on. There is none while building one, or in
// a tab nobody is looking at.
function lobby() {
  const level = screen === 'race';
  sound.music(!document.hidden && (screen === 'menu' || (level && settings.levelMusic)), level && !document.hidden);
}

function show(name) {
  screen = name;
  document.body.dataset.screen = name;
  lobby();
  reveal(document.body);
  $('card').hidden = true;
  paused = false;
  setEnded(false);
  clearKeys();
  frameView();
}

// On the home screen or its settings, which have a run going on behind them, out of focus.
const atHome = () => screen === 'menu' && ['home', 'settings'].includes($('menu').dataset.view);

function wander() {
  const others = TRACKS.filter((t) => t !== scenery);
  scenery = others[Math.floor(Math.random() * others.length)];
}

// Keep the skier, or the piece being edited, clear of the panels.
function frameView() {
  const phone = innerWidth <= 620;
  if (atHome()) stage.inset(0, 0);
  else if (screen === 'menu') stage.inset(phone ? 0 : $('menu').offsetWidth, phone ? $('menu').offsetHeight : 0);
  else if (screen === 'editor') stage.inset(phone ? 0 : -290, phone ? innerHeight * 0.45 : 60);
  else stage.inset(0, 0);
}
addEventListener('resize', frameView);

function setRace(options) {
  race?.remove();
  race = options ? new Race(stage, { look: settings.look, ...options }) : null;
  if (race) race.first = settings.first;
}

// ---- Menu ----

function showMenu() {
  editor.close();
  testing = false;
  show('menu');
  reveal($('runs'));
  if (atHome()) wander();
  list();
  preview();
}

const TABS = ['official', 'community', 'custom'];
const tabOf = (t) => t.tab || (TRACKS.includes(t) ? 'official' : 'custom');
const levelsIn = (name) => ({
  official: () => [...TRACKS, ...online.official],
  community: () => [...online.review, ...COMMUNITY, ...online.community],
  custom: customTracks,
})[name]();
const sameLevel = (a, b) => a === b || (trackKey(a) === trackKey(b) && a.theme === b.theme);

function openLevels(name = tab) {
  $('menu').dataset.view = 'levels';
  for (const id of ['menu', 'runs', 'run-info']) reveal($(id));
  wardrobe.close();
  tab = name;
  say('');
  list();
  if (!race || stage.track !== selected) preview();
  frameView();
}

// ---- The Skier screen ----

settings.look = cleanLook(settings.look);

function openWardrobe() {
  $('menu').dataset.view = 'skier';
  for (const id of ['menu', 'look']) reveal($(id));
  setRace(null);
  dress(settings.look);
  frameView();
}

function dress(look) {
  settings.look = cleanLook(look);
  saveSettings();
  wardrobe.wear(settings.look);
  const now = settings.look;
  const change = (k) => (e) => {
    settings.look = cleanLook({ ...settings.look, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
    saveSettings();
    wardrobe.wear(settings.look);
  };
  const row = (text, input, id) => {
    const l = document.createElement('label');
    input.id = 'look-' + id;
    l.append(input, text);
    return l;
  };
  const pick = ([k, [text, all]]) => {
    const s = Object.assign(document.createElement('select'), { onchange: change(k) });
    for (const [v, name] of Object.entries(all)) s.append(new Option(name, v));
    s.value = now[k];
    const l = row(text, s, k);
    l.className = 'choice';
    l.prepend(l.lastChild);
    return l;
  };
  const number = Object.assign(document.createElement('input'), { type: 'text', inputMode: 'numeric', maxLength: 2, value: now.number, autocomplete: 'off' });
  number.oninput = (e) => { number.value = number.value.replace(/\D/g, ''); change('number')(e); };
  const bib = row('Bib number', number, 'number');
  bib.className = 'choice';
  bib.prepend(bib.lastChild);
  const box = (cls, ...list) => { const d = document.createElement('div'); d.className = cls; d.append(...list); return d; };
  $('look').replaceChildren(
    ...Object.entries(CHOICES).map(pick), bib,
    box('row extras', ...Object.entries(EXTRAS).map(([k, [text]]) => {
      const l = row(text, Object.assign(document.createElement('input'), { type: 'checkbox', checked: now[k], onchange: change(k) }), k);
      l.className = 'check';
      return l;
    })),
    box('colours', ...Object.entries(COLOURS).map(([k, [text]]) => row(text, Object.assign(document.createElement('input'), { type: 'color', value: now[k], oninput: change(k) }), k))),
  );
}

function goHome() {
  const stay = atHome() && race; // back from the settings, with the same run still going
  $('menu').dataset.view = 'home';
  reveal($('menu'));
  wardrobe.close();
  if (!stay) { wander(); preview(); }
  frameView();
}

function openSettings() {
  $('menu').dataset.view = 'settings';
  reveal($('menu'));
}

function pickTab(name) {
  if (name === tab) return;
  tab = name;
  reveal($('runs'));
  say('');
  const [first] = levelsIn(name);
  if (first && tabOf(selected) !== name) { selected = first; preview(); }
  list();
}

function pick(t) {
  if (selected.id === t.id) return;
  selected = t;
  say('');
  list();
  preview();
}

function say(text) { note = text; $('levels-note').textContent = text || emptyNote(); }

function emptyNote() {
  if (tab === 'custom') return customTracks().length ? '' : 'Nothing here yet. Build a level, or load a code.';
  return tab === 'community' && online.state === 'lost' ? "The other community levels can't be reached right now." : '';
}

// Redraws the menu. The picked level may have been changed or removed since, here or by an admin.
function list() {
  const levels = levelsIn(tab);
  const before = selected;
  const everywhere = TABS.flatMap(levelsIn);
  const find = (id) => everywhere.find((t) => t.id === id);
  const { review } = selected; // once approved, it goes on under another name
  selected = find(selected.id) || (review && find(online.sharedId(review.lid, review.uid))) || levels[0] || TRACKS[0];
  for (const name of TABS) $('tab-' + name).setAttribute('aria-selected', String(name === tab));
  const focused = $('runs').contains(document.activeElement);
  bylines = [];
  const rows = levels.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(t.id === selected.id));
    const dot = document.createElement('span');
    dot.innerHTML = gradeIcon(t.grade);
    dot.title = GRADES[t.grade] || '';
    const name = document.createElement('span');
    name.textContent = t.name;
    const by = Object.assign(document.createElement('small'), { className: 'by' });
    name.append(by);
    bylines.push([by, t]);
    const time = document.createElement('small');
    const best = bestFor(trackKey(t));
    time.textContent = t.review ? 'To review' : best ? clock(best.time) : '';
    b.append(dot, name, time);
    b.onclick = () => pick(t);
    b.ondblclick = play;
    return b;
  });
  $('runs').replaceChildren(...rows);
  remade($('runs'));
  showLengths();
  timer.want([selected, ...levels]);
  const on = $('runs').querySelector('[aria-selected=true]');
  on?.scrollIntoView({ block: 'nearest' });
  if (focused) on?.focus();

  const here = tabOf(selected);
  $('menu').classList.toggle('none', $('menu').dataset.view === 'levels' && here !== tab);
  $('replay').hidden = !bestFor(trackKey(selected))?.tape;
  $('edit').hidden = here !== 'custom' && !admin; // only admins may copy the levels that come with the game
  $('edit').textContent = here === 'custom' ? 'Edit' : 'Edit a copy';
  $('submit').hidden = $('delete').hidden = here !== 'custom';
  $('delete').textContent = 'Delete';
  $('custom-actions').hidden = tab !== 'custom';
  $('levels-note').textContent = note || (tab === 'custom' && here === tab && STATUS[online.statusOf(selected)]) || emptyNote();
  adminActions();
  if (screen === 'menu' && race && !sameLevel(before, selected)) preview();
}

// Under the names, and with the picked level. Levels that are still being timed, or cannot be finished,
// go without.
let bylines = [];
function showLengths() {
  for (const [el, t] of bylines) {
    const time = timer.of(t);
    el.textContent = [t.length || (time ? lengthOf(time) : ''), t.by ? `by ${t.by}` : ''].filter(Boolean).join(', ');
  }
  const time = timer.of(selected);
  const line = $('run-length');
  if (!line) return;
  const label = selected.length || (time ? lengthOf(time) : '');
  line.hidden = time === null && !label;
  // Only goes with a time that agrees with it
  line.lastElementChild.textContent = !label ? 'Timing it' : time && lengthOf(time) === label ? `${label}, about ${roughly(time)}` : label;
}

const STATUS = {
  waiting: 'Submitted. Waiting for an admin to look at it.',
  approved: 'Approved. It is in the Community tab.',
  declined: 'An admin decided not to add this one. You can change it and submit again.',
};

// ---- Admin ----


function adminActions() {
  const box = $('admin-actions');
  $('admin-bar').hidden = !admin && !asking;
  $('admin-in').hidden = !asking;
  $('admin-tip').hidden = !admin;
  $('admin-off').textContent = asking ? 'Cancel' : 'Leave admin';
  const t = selected;
  const custom = tabOf(t) === 'custom';
  box.hidden = !admin || !online.db || TRACKS.includes(t) || COMMUNITY.includes(t) || tabOf(t) !== tab;
  if (box.hidden) { box.replaceChildren(); box.dataset.for = ''; return; }
  // Leave an open menu or a half-confirmed button alone while nothing about the level has changed.
  const live = custom ? online.shared(t) : null;
  const now = [t.id, t.tab, t.grade, live?.tab].join();
  if (box.dataset.for === now) return;
  box.dataset.for = now;
  const grade = document.createElement('select');
  grade.id = 'admin-grade';
  grade.setAttribute('aria-label', 'Difficulty');
  for (const [v, text] of Object.entries(GRADES)) grade.append(new Option(text, v));
  grade.value = GRADES[live?.grade] ? live.grade : GRADES[t.grade] ? t.grade : 'blue';
  const act = (label, done, fn) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    b.onclick = async () => {
      if (label === 'Remove' && b.textContent === label) { b.textContent = 'Really remove?'; return; }
      b.disabled = true;
      try { await fn(grade.value); box.dataset.for = ''; say(done); list(); } catch { b.disabled = false; say('That did not save. Check your connection, and that this account is an admin.'); }
    };
    return b;
  };
  let buttons;
  if (t.review) {
    buttons = [act('Approve', 'Added to community.', (g) => online.approve(t, g)), act('Decline', 'Declined.', () => online.judge(t, 'declined'))];
  } else if (custom) {
    buttons = [['official', 'Make official', 'Update official'], ['community', 'Add to community', 'Update community']]
      .map(([name, add, update]) => act(live?.tab === name ? update : add, `Saved to the ${name} levels.`, (g) => online.publish(t, name, g)));
  } else {
    const to = t.tab === 'official' ? 'community' : 'official';
    buttons = [act(`Move to ${to}`, `Moved to the ${to} levels.`, () => online.change(t, { tab: to })), act('Remove', 'Removed.', () => online.remove(t))];
    grade.onchange = () => online.change(t, { grade: grade.value }).catch(() => say('That did not save.'));
  }
  box.replaceChildren(grade, ...buttons);
}

async function unlock() {
  let ok;
  try { ok = await online.unlock(); } catch { ok = false; }
  asking = ok === 'sign in';
  admin = ok === true || ok === null;
  if (screen === 'editor') { editor.say(admin ? 'Admin is on. Press Done to manage levels.' : asking ? 'Press Done, then sign in under Levels.' : NOT_YOURS); return; }
  if (screen === 'race' && admin) flash([chip('Admin is on. Press 1 for the snowmobile', 1)], 5000);
  if (screen !== 'menu') return;
  openLevels();
  if (ok === null) say('Admin is on, but shared levels are not available here.');
  if (ok === false) say(NOT_YOURS);
  if (asking) say('Sign in with the admin Google account. This browser will remember it.');
}
const NOT_YOURS = 'This account cannot manage levels.';

// Called straight from the click, because browsers block sign-in windows opened any later.
async function signIn() {
  try { await online.signIn(); } catch { say('The sign-in did not finish. Try again.'); return; }
  await unlock();
  if (asking) say('That Google account is not an admin. Try another one.');
}

const boxKey = pinBoxes({ onOpen: () => { clearKeys(); pause(true); }, onUnlock: unlock });

function preview() {
  setRace(null);
  const track = atHome() ? scenery : selected;
  stage.load(track);
  // The skier in the background is your own best run, once there is one.
  const tape = bestFor(trackKey(track))?.tape;
  setRace({ bot: !tape, tape: tape ? new Tape(tape, bestFor(trackKey(track)).rules) : null, onEvent: (e) => { if (e.type === 'finish') race.endAt = 2.5; if (e.type === 'bear') race.endAt = 5.5; } });
  race.first = false;
  if (track !== selected) return;
  const { course } = stage;
  const info = document.createElement('p');
  const line = (k, v) => {
    const row = document.createElement('span'), b = document.createElement('b');
    b.textContent = v;
    row.append(k + ' ', b);
    info.append(row);
    return row;
  };
  if (GRADES[selected.grade]) line('Difficulty', GRADES[selected.grade]);
  line('Length', '').id = 'run-length';
  line('Distance', `${course.finish.i - 8} m`);
  line('Drop', `${Math.round(course.samples[8].p.y - course.finish.s.p.y)} m`);
  reveal($('run-info'));
  $('run-info').innerHTML = runOutline(course);
  $('run-info').append(info);
  showLengths();
}

const roughly = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);

function play() {
  sound.wake();
  setRace(null);
  if (stage.track !== selected) stage.load(selected);
  startRace(selected, null);
}

function startRace(track, startPiece, startSpeed) {
  const best = bestFor(trackKey(track));
  setRace({ onEvent: raceEvent, admin, startPiece, startSpeed, ghost: settings.ghost && startPiece === null ? best?.frames : null });
  race.best = best;
  show('race');
  resetHud();
}

// Watch the best run on a level again.
function watch(track) {
  const best = bestFor(trackKey(track));
  if (!best?.tape) return;
  sound.wake();
  setRace(null);
  if (stage.track !== track) stage.load(track);
  setRace({ onEvent: raceEvent, tape: new Tape(best.tape, best.rules) });
  race.best = best;
  show('race');
  resetHud();
  $('hint').hidden = true;
}

function testRun(startPiece, startSpeed) {
  sound.wake();
  editor.close();
  testing = true;
  stage.load(editor.track);
  startRace(editor.track, startPiece, startSpeed);
}

function leaveRace() {
  if (testing) {
    testing = false;
    setRace(null);
    show('editor');
    editor.open(editor.track, true);
  } else showMenu();
}

// ---- Racing ----

function resetHud() {
  $('hint').hidden = false;
  $('hint').lastElementChild.textContent = touchOn() ? 'Press a button to go' : 'Press an arrow or WASD to go';
  $('hint').querySelector('dl').hidden = hintDone;
  $('hint').querySelector('.keys').hidden = hintDone;
  $('hud-split').hidden = true;
  const [name, by] = $('hud-level').children;
  name.textContent = stage.track.name;
  by.textContent = stage.track.by ? `by ${stage.track.by}` : '';
  gates();
}

function gates() {
  const total = stage.course.checkpoints.length;
  const [count, note] = $('hud-gates').children;
  count.textContent = total ? `Checkpoint ${Math.min(race.sim.nextGate, total)} of ${total}` : '';
  note.textContent = race.replay ? 'Replay of your best run' : race.rode || race.sim.sled ? 'Snowmobile, does not count' : race.practice ? 'Practice, not timed for records' : '';
}

function restart() {
  // A new best time becomes the ghost for the next attempt.
  const { track } = stage;
  $('card').hidden = true;
  paused = false;
  setEnded(false);
  if (race.replay) { race.restart(); clearKeys(); gates(); $('hud-split').hidden = true; }
  else if (race.beaten) startRace(track, race.startPiece, race.startSpeed);
  else { race.restart(); clearKeys(); resetHud(); }
}

function raceEvent(e) {
  sound.event(e);
  if (e.type === 'bounce') sound.thump(Math.min(0.6, e.impact / 25));
  if (e.type === 'go') { $('hint').hidden = true; hintDone = true; }
  if (e.type === 'checkpoint') { gates(); flash(compare(e.index, e.time)); }
  if (e.type === 'missed' && !race.replay) flash([chip(e.index === null ? 'Touch the finish line or the gate' : `Missed checkpoint ${e.index + 1}`, -1)], 4000);
  if (e.type === 'wipe') { race.cause = e; race.cardAt = e.soft ? 0.8 : 1.5; }
  if (e.type === 'bear') race.cardAt = race.over + 4.4; // time enough to see it
  if (e.type === 'finish') finish(e);
}

// A word at the top of the screen for a moment.
function flash(what, ms = 2600) {
  const el = $('hud-split');
  el.replaceChildren(...what);
  el.hidden = false;
  clearTimeout(splitTimer);
  splitTimer = setTimeout(() => { el.hidden = true; }, ms);
}

const chip = (text, gain) => Object.assign(document.createElement('span'), { textContent: text, className: gain > 0 ? 'ahead' : gain < 0 ? 'behind' : '' });

// Time and speed at a checkpoint or the finish, set against your best run: green gained, red lost.
function compare(i, time) {
  const best = race.practice || race.rode || race.replay ? null : race.best;
  const speed = race.sim.speeds[i];
  const old = best?.splits[i];
  const was = best?.speeds[i];
  const dv = Math.round(speed * 3.6) - Math.round(was * 3.6);
  return [
    Number.isFinite(old) ? chip(`${gap(time - old)} s`, old - time) : chip(clock(time), 0),
    Number.isFinite(was) ? chip(`${dv < 0 ? '-' : '+'}${Math.abs(dv)} km/h`, dv) : chip(`${Math.round(speed * 3.6)} km/h`, 0),
  ];
}

function finish(e) {
  const { track } = stage;
  if (race.replay) return replayed(e.time);
  const old = race.best;
  const diff = compare(race.sim.splits.length - 1, e.time);
  $('hud-split').hidden = true;
  const counts = !race.practice && !race.rode;
  const best = counts && (!old || e.time < old.time);
  if (best) {
    saveBest(trackKey(track), { time: e.time, splits: race.sim.splits.slice(), speeds: race.sim.speeds.slice(), frames: race.frames.slice(), tape: race.tape.data, rules: race.sim.rules });
    race.beaten = true;
  }
  const lines = [];
  if (race.rode) lines.push('On the snowmobile, so this run does not count');
  else if (race.practice) lines.push('Practice run');
  else if (best && old) lines.push('New personal best');
  else if (best) lines.push('First time on the board');
  else lines.push(`Your best is ${clock(old.time)}`);
  if (race.sim.mode === 'wiped') lines.push(e.by === 'gate' ? 'Hit the finish gate' : 'Slid over the line');
  const buttons = [['Ski again', restart, true]];
  if (!race.practice && bestFor(trackKey(track))?.tape) buttons.push(['Watch best run', () => watch(track)]);
  const others = testing || track.review ? [] : levelsIn(tabOf(track)).filter((t) => !t.review);
  const next = others[others.findIndex((t) => t.id === track.id) + 1];
  if (next && next.id !== track.id && others.some((t) => t.id === track.id)) buttons.push(['Next level', () => { selected = next; tab = tabOf(next); play(); }]);
  buttons.push([testing ? 'Back to editor' : 'Menu', leaveRace]);
  card({ title: 'Finished', big: clock(e.time), text: lines.join('\n'), buttons, diff: !counts ? [] : diff.slice(old ? 0 : 1) });
  setEnded(true);
  if (best && old) confetti.fire();
}

function replayed(time) {
  const { track } = stage;
  card({ title: 'Replay', big: clock(time), low: true, buttons: [['Watch again', restart, true], ['Ski this level', () => { setRace(null); startRace(track, null); }], [testing ? 'Back to editor' : 'Menu', leaveRace]] });
  setEnded(true);
}

const CAUSES = {
  landing: 'That landing was too hard to ski away from.',
  wall: 'Hit the wall at full speed.',
  rock: 'Hit a rock at full speed.',
  tree: 'Hit a tree at full speed.',
  sign: 'Hit a sign at full speed.',
  ramp: 'Hit the side of a ramp at full speed.',
  under: 'Hit the back of the track at full speed.',
  gate: 'Hit the finish gate, with a checkpoint missing.',
  bear: 'Mauled by a bear.',
  edge: 'Came up short and hit the landing.',
  off: 'Fell from the run.',
};

function wiped() {
  const buttons = [['Restart (R)', restart, true], [testing ? 'Back to editor' : 'Menu', leaveRace]];
  card({
    title: race.soft ? 'Off the run' : 'Wipeout',
    text: race.soft ? 'You slid off into the snow.' : race.cause.again && race.cause.cause !== 'bear' ? 'Took another hit before getting up.' : CAUSES[race.cause.cause],
    buttons, low: true,
  });
  setEnded(true);
}

function pause(on) {
  if (screen !== 'race' || ended) return;
  paused = on;
  clearKeys();
  if (on) {
    card({ title: 'Paused', text: '', buttons: [['Resume', () => pause(false), true], [race.replay ? 'Watch from the start' : 'Restart', restart], [testing ? 'Back to editor' : 'Menu', leaveRace]] });
    $('card-sound').hidden = false;
    $('card-tune').hidden = !settings.levelMusic;
  } else $('card').hidden = true;
}

function card({ title, big = '', text = '', diff = [], buttons, low = false }) {
  $('card-title').textContent = title;
  $('card-big').textContent = big;
  $('card-text').textContent = text;
  $('card-diff').replaceChildren(...diff);
  $('card-actions').replaceChildren(...buttons.map(([label, fn, main]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: fn });
    if (main) b.className = 'main';
    return b;
  }));
  $('card-sound').hidden = $('card-tune').hidden = true;
  $('card').classList.toggle('low', low);
  $('card').hidden = false;
}

// ---- Input ----

addEventListener('keydown', (e) => {
  sound.wake();
  if (document.querySelector('dialog[open]')) return;
  const typing = e.target.matches?.('input:not([type=checkbox], [type=range]), textarea, select');
  if (!typing && boxKey(e)) return;
  const k = dirOf(e);
  if (k && e.target.matches?.('input[type=range]')) return; // moves the slider
  if (screen === 'race') {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k) { if (!paused && !e.repeat) keys[k] = true; e.preventDefault(); return; }
    if (isBoost(e)) { if (!paused && !e.repeat) keys.boost = admin; return; }
    if (e.repeat) return;
    const letter = e.key.toLowerCase();
    if (letter === 'r' || letter === 't') restart();
    else if (letter === 'c') changeView();
    else if (e.code === 'Digit2' || e.code === 'Numpad2' || letter === '2') { if (admin && !paused && !ended) race.arm(); }
    else if (e.code === 'Digit1' || e.code === 'Numpad1' || letter === '1') { if (admin && !paused && !ended && race.mount()) gates(); }
    else if (e.key === 'Enter') {
      if (e.target.closest?.('#card')) return; // let the focused button work
      e.preventDefault();
      if (paused) pause(false);
      else if (ended) restart();
    } else if (e.key === 'Escape') { if (ended) leaveRace(); else pause(!paused); } else return;
    e.preventDefault();
  } else if (screen === 'editor' && (!typing || (e.target.matches('select') && (e.ctrlKey || e.metaKey)))) {
    if (editor.key(e)) e.preventDefault();
  } else if (screen === 'menu' && $('menu').dataset.view !== 'levels') {
    if (e.key === 'Escape') goHome();
  } else if (screen === 'menu' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if ((k === 'down' || k === 'up')) {
      const all = levelsIn(tab);
      const to = all[all.findIndex((t) => t.id === selected.id) + (k === 'down' ? 1 : -1)];
      if (to) pick(to);
      e.preventDefault();
    } else if ((k === 'left' || k === 'right')) {
      pickTab(TABS[TABS.indexOf(tab) + (k === 'right' ? 1 : -1)] || tab);
      e.preventDefault();
    } else if (e.key === 'Escape') goHome();
    else if (e.key === 'Enter' && !e.target.closest?.('button, input') && !$('menu').classList.contains('none')) play();
  }
});
addEventListener('keyup', (e) => {
  const k = dirOf(e);
  if (k) keys[k] = false;
  if (isBoost(e)) keys.boost = false;
});
addEventListener('blur', clearKeys);
document.addEventListener('visibilitychange', () => { if (document.hidden && race && !race.waiting) pause(true); });
document.addEventListener('visibilitychange', lobby);
addEventListener('pointerdown', () => sound.wake());
addEventListener('keydown', () => sound.wake());

// The four touch buttons. Any number can be held at once, and a finger can slide from one to the next.
function touching(id, e) {
  if (e) fingers.set(id, document.elementFromPoint(e.clientX, e.clientY)?.closest('#touch button') ?? null);
  else fingers.delete(id);
  const down = [...fingers.values()];
  for (const b of $('touch').children) {
    const on = down.includes(b);
    if (on !== b.classList.contains('on')) { b.classList.toggle('on', on); keys[b.dataset.key] = on; }
  }
}
$('touch').addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); touching(e.pointerId, e); });
$('touch').addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('pointermove', (e) => { if (fingers.has(e.pointerId)) touching(e.pointerId, e); });
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { if (fingers.has(e.pointerId)) touching(e.pointerId); });

function changeView() {
  settings.first = !race.first;
  if (paused) { race.view(settings.first); hurt(); } else race.first = settings.first;
  saveSettings();
}
$('hud-view').onclick = (e) => { e.currentTarget.blur(); changeView(); };

$('play').onclick = play;
$('replay').onclick = () => watch(selected);
$('open-levels').onclick = () => openLevels(tabOf(selected));
$('levels-back').onclick = $('skier-back').onclick = $('settings-back').onclick = goHome;
$('open-settings').onclick = openSettings;
$('open-skier').onclick = openWardrobe;
$('look-random').onclick = () => dress(randomLook());
$('look-reset').onclick = () => dress({});
for (const name of TABS) $('tab-' + name).onclick = () => pickTab(name);
$('admin-in').onclick = signIn;
$('admin-off').onclick = () => { admin = asking = false; online.lock(); say(''); list(); };

$('submit').onclick = () => {
  $('send-text').textContent = `An admin looks at every level before it is added. Ready to send "${selected.name}"?`;
  $('send-code').hidden = true;
  $('send-go').hidden = $('send-go').disabled = false;
  $('send-close').textContent = 'Cancel';
  $('send').showModal();
};
$('send-close').onclick = () => $('send').close();
$('send-go').onclick = async () => {
  if (!selected.pieces.length) { $('send-text').textContent = 'Add some pieces to this level first.'; return; }
  $('send-go').disabled = true;
  try {
    await online.submit(selected);
    $('send').close();
    say('');
    list();
  } catch (e) {
    const full = e.message === 'full';
    $('send-text').textContent = full ? 'You already have 7 levels waiting. Try again once some have been looked at.' : "It can't be sent from here. Copy this code and give it to the person who runs the game, who can add it.";
    if (!full) { $('send-code').value = encodeTrack(selected); $('send-code').hidden = false; $('send-code').select(); }
    $('send-go').hidden = true;
    $('send-close').textContent = 'Close';
  }
};
$('hud-menu').onclick = (e) => { e.currentTarget.blur(); if (!ended) pause(!paused); };
$('edit').onclick = () => {
  let t = selected;
  if (tabOf(t) !== 'custom' && !admin) return;
  if (t.grade !== 'custom') {
    t = cleanTrack({ ...JSON.parse(JSON.stringify(t)), id: newId(), name: `${t.name} copy`, grade: 'custom' });
    saveCustom(t);
  }
  openEditor(t);
};
$('new-run').onclick = () => openEditor(cleanTrack({
  id: newId(), name: 'My level', theme: 'day', grade: 'custom',
  pieces: [makePiece('straight', { len: 50, steep: 22 }), makePiece('turn', { dir: -1, angle: 60 }), makePiece('jump'), makePiece('straight', { len: 40, steep: 22 })],
}));
$('delete').onclick = () => {
  if ($('delete').textContent === 'Delete') { $('delete').textContent = 'Really delete?'; return; }
  deleteCustom(selected.id);
  selected = customTracks()[0] || TRACKS[0];
  list();
  preview();
};
function openEditor(track) {
  setRace(null);
  selected = track;
  show('editor');
  editor.open(track);
}

$('import').onclick = () => { $('load-code').value = ''; $('load-text').textContent = 'Paste a code that starts with POLYSKI1.'; $('load').showModal(); };
$('load-close').onclick = () => $('load').close();
$('load-form').onsubmit = (e) => {
  e.preventDefault();
  const t = decodeTrack($('load-code').value);
  if (!t) { $('load-text').textContent = 'That code did not work. Check that all of it was copied.'; return; }
  saveCustom(t);
  $('load').close();
  tab = 'custom';
  say('');
  selected = t;
  list();
  preview();
};
$('share-close').onclick = () => $('share').close();
$('share-copy').onclick = async () => {
  const b = $('share-copy');
  try { await navigator.clipboard.writeText($('share-code').value); b.textContent = 'Copied'; } catch { $('share-code').select(); b.textContent = 'Press Ctrl+C to copy'; }
  setTimeout(() => { b.textContent = 'Copy code'; }, 1800);
};
for (const [id, key] of [['set-sound', 'sound'], ['set-ghost', 'ghost'], ['set-high', 'high'], ['set-blur', 'blur'], ['set-touch', 'touch'], ['set-level-music', 'levelMusic']]) {
  $(id).checked = key === 'touch' ? touchOn() : settings[key];
  $(id).onchange = () => {
    settings[key] = $(id).checked;
    if (key === 'sound') loud(settings.sound && !settings.volume && !settings.music ? { volume: 1, music: 1 } : {});
    saveSettings();
    if (key === 'high') { stage.setQuality(settings.high); preview(); }
    if (key === 'touch') document.body.classList.toggle('touch', touchOn());
  };
}

// How loud the effects and the music are, from 0 to 1. Both have a slider on the menu and one on the pause
// card. The box switches all of it off, and moving any slider switches it on again.
const VOLUMES = [['set-volume', 'volume'], ['card-volume', 'volume'], ['set-music', 'music'], ['card-music', 'music']].map(([id, key]) => [$(id), key]);
function loud(change = {}) {
  Object.assign(settings, change);
  const on = settings.sound;
  sound.set(on ? settings.volume : 0, on ? settings.music : 0);
  $('set-sound').checked = on;
  for (const [el, key] of VOLUMES) {
    el.value = Math.round(settings[key] * 100);
    el.setAttribute('aria-valuetext', on ? `${el.value}%` : 'Off');
    el.nextElementSibling.textContent = on ? `${el.value}%` : 'Off';
  }
}
for (const [el, key] of VOLUMES) {
  el.oninput = () => loud({ [key]: el.value / 100, sound: true });
  el.onchange = () => { saveSettings(); sound.wake(); if (key === 'volume') sound.tone(660); }; // to hear how loud that is
}

// ---- Frame loop ----

// Red all over when a bear hits you, seen through your own eyes.
function hurt() { $('hud-hurt').style.opacity = race.first ? race.hurt : 0; }

// The crosshair of the laser, which goes where the mouse goes.
function sights() {
  const on = screen === 'race' && !paused && !ended && !!race?.laser?.live;
  document.body.classList.toggle('gun', on);
  $('crosshair').toggleAttribute('hidden', !on);
  if (!on) return;
  const { x, y } = race.laser.aim;
  $('crosshair').style.left = `${(x + 1) * 50}%`;
  $('crosshair').style.top = `${(1 - y) * 50}%`;
}
addEventListener('pointermove', (e) => { if (race?.laser?.on && !paused && !fingers.has(e.pointerId)) race.laser.aim.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); });

function hud() {
  const { sim } = race;
  hurt();
  $('hud-time').textContent = clock(sim.time);
  $('hud-speed').firstElementChild.textContent = Math.round(sim.speed * 3.6);
  const active = sim.grounded && sim.mode === 'ski' && !sim.finished;
  for (const [id, dir] of [['slide-l', -1], ['slide-r', 1]]) {
    const on = active && sim.holdDir === dir;
    const el = $(id);
    el.style.width = on ? `${Math.min(50, sim.hold < 0.5 ? sim.hold * 30 : 15 + sim.brake * 35)}%` : '0';
    el.classList.toggle('brake', on && sim.brake > 0);
  }
}

let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0);
  last = now;
  if (screen === 'editor') editor.update(dt);
  else if (screen === 'menu' && wardrobe.skier) wardrobe.update(dt);
  else if (race) {
    if (!paused) race.update(dt, keys);
    if (!paused && race.replay?.done && !race.sim.finished) {
      dropTape(trackKey(stage.track));
      if (screen === 'race') { showMenu(); say('That run was recorded in an older version and cannot be watched any more. Your time still counts.'); } else { list(); preview(); }
    } else if (!paused) {
      if (screen === 'race') {
        hud();
        if (race.sim.mode === 'wiped' && !race.replay && !ended && !race.sim.finished && race.over > race.cardAt) wiped();
      } else if (race.endAt !== undefined || (race.replay ? race.replay.done : race.sim.mode === 'wiped' || race.stranded)) {
        // The backdrop skier goes round again
        race.endAt = (race.endAt ?? 2) - dt;
        if (race.endAt < 0) { delete race.endAt; race.restart(); }
      }
    }
    sound.update(screen === 'race' && !paused ? race.sim : null);
  }
  if (!paused) stage.clock += dt;
  // Levels get timed while there is time to spare. The skier on the menu comes first, and its plan will do.
  if (screen === 'menu' && race?.isBot && !race.pilot.timed) {
    if (race.pilot.done) { race.pilot.timed = true; timer.note(stage.track, race.pilot); }
  } else if (screen === 'menu' || (screen === 'editor' && editor.settled(now))) timer.work(slice(dt));
  sights();
  stage.render(settings.blur && race && screen !== 'editor' ? race.motion : null, atHome());
}

loud();
stage.setQuality(settings.high);
document.body.classList.toggle('touch', touchOn());
showMenu();
$('loading').remove();
frameView();
online.start();
requestAnimationFrame(frame);

// For automated checks
window.polyski = { online, stage, sound, keys, get race() { return race; }, editor, wardrobe };
