// Screens, keys and the frame loop.
import { Stage } from './stage.js';
import { Race } from './race.js';
import { Editor } from './editor.js';
import { Sound } from './sound.js';
import { TRACKS } from './tracks.js';
import { runOutline } from './icons.js';
import { cleanTrack, decodeTrack, makePiece, newId, trackKey } from './pieces.js';
import { bestFor, customTracks, deleteCustom, saveBest, saveCustom, saveSettings, settings } from './store.js';

const $ = (id) => document.getElementById(id);
const stage = new Stage($('view'));
const sound = new Sound();
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const keys = { left: false, right: false, up: false, down: false };
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down' };

let screen = 'menu';
let selected = TRACKS[0];
let race = null;
let paused = false;
let ended = false; // the run is over and a card is up
let testing = false; // racing from the editor
let hintDone = false;
let splitTimer = 0;

const editor = new Editor(stage, { onTest: testRun, onExit: () => { selected = editor.track; showMenu(); } });

const clock = (t) => {
  const ms = Math.round(t * 1000);
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
const gap = (d) => (d < 0 ? '-' : '+') + Math.abs(d).toFixed(3);
const MEDALS = [['gold', 1], ['silver', 1.08], ['bronze', 1.25]];
const medal = (track, time) => (track.par ? MEDALS.find(([, k]) => time <= track.par * k)?.[0] : null);
const clearKeys = () => { for (const k in keys) keys[k] = false; };

function setEnded(on) {
  ended = on;
  document.body.classList.toggle('ended', on);
}

function show(name) {
  screen = name;
  document.body.dataset.screen = name;
  $('card').hidden = true;
  paused = false;
  setEnded(false);
  clearKeys();
  frameView();
}

// Keep the skier, or the piece being edited, clear of the panels.
function frameView() {
  const phone = innerWidth <= 620;
  if (screen === 'menu') stage.inset(phone ? 0 : $('menu').offsetWidth, phone ? $('menu').offsetHeight : 0);
  else if (screen === 'editor') stage.inset(phone ? 0 : -290, phone ? innerHeight * 0.45 : 60);
  else stage.inset(0, 0);
}
addEventListener('resize', frameView);

function setRace(options) {
  race?.remove();
  race = options ? new Race(stage, options) : null;
  if (race) { race.calm = calm.matches; race.first = settings.first; }
}

// ---- Menu ----

function showMenu() {
  editor.close();
  testing = false;
  show('menu');
  list();
  preview();
}

function list() {
  const all = [...TRACKS, ...customTracks()];
  selected = all.find((t) => t.id === selected.id) || TRACKS[0];
  $('runs').replaceChildren(...all.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(t.id === selected.id));
    const dot = document.createElement('span');
    dot.className = 'grade ' + t.grade;
    const name = document.createElement('span');
    name.textContent = t.name;
    const time = document.createElement('small');
    const best = bestFor(trackKey(t));
    if (best) {
      const m = medal(t, best.time);
      if (m) time.append(Object.assign(document.createElement('i'), { className: 'medal ' + m, title: m }));
      time.append(clock(best.time));
    }
    b.append(dot, name, time);
    b.onclick = () => { if (selected.id === t.id) return; selected = t; list(); preview(); };
    b.ondblclick = play;
    return b;
  }));
  $('runs').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  const own = selected.grade === 'custom';
  $('edit').textContent = own ? 'Edit' : 'Edit a copy';
  $('delete').hidden = !own;
  $('delete').textContent = 'Delete';
}

function preview() {
  setRace(null);
  stage.load(selected);
  setRace({ bot: true, onEvent: (e) => { if (e.type === 'finish') race.endAt = 2.5; } });
  const { course } = stage;
  const info = document.createElement('p');
  const line = (k, v) => { const b = document.createElement('b'); b.textContent = v; info.append(k + ' ', b, document.createElement('br')); };
  line('Length', `${course.finish.i - 8} m`);
  line('Drop', `${Math.round(course.samples[8].p.y - course.finish.s.p.y)} m`);
  if (selected.par) line('Gold time', clock(selected.par));
  $('run-info').innerHTML = runOutline(course);
  $('run-info').append(info);
}

function play() {
  sound.wake();
  setRace(null);
  if (stage.track !== selected) stage.load(selected);
  startRace(selected, null);
}

function startRace(track, startPiece) {
  const best = bestFor(trackKey(track));
  setRace({ onEvent: raceEvent, startPiece, ghost: settings.ghost && startPiece === null ? best?.frames : null });
  race.best = best;
  show('race');
  resetHud();
}

function testRun(startPiece) {
  sound.wake();
  editor.close();
  testing = true;
  stage.load(editor.track);
  startRace(editor.track, startPiece);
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
  $('hint').lastElementChild.textContent = 'Press any arrow to go';
  $('hint').querySelector('dl').hidden = hintDone;
  $('hint').querySelector('.keys').hidden = hintDone;
  $('hud-split').hidden = true;
  gates();
}

function gates() {
  const total = stage.course.checkpoints.length;
  $('hud-gates').textContent = race.practice ? 'Practice, not timed for records' : total ? `Checkpoint ${Math.min(race.sim.nextGate, total)} of ${total}` : '';
}

function restart() {
  // A new best time becomes the ghost for the next attempt.
  const { track } = stage;
  $('card').hidden = true;
  paused = false;
  setEnded(false);
  if (race.beaten) startRace(track, race.startPiece);
  else { race.restart(); clearKeys(); resetHud(); }
}

// R: the last checkpoint. From the top if there is none, or if you are already standing at it.
function backToCheckpoint() {
  if ((ended && !race.soft) || race.held || race.sim.finished || !race.toCheckpoint()) return restart();
  clearKeys();
  $('hint').hidden = false;
  $('hint').querySelector('dl').hidden = $('hint').querySelector('.keys').hidden = true;
  $('hint').lastElementChild.textContent = 'Press any arrow to go, or R again to start over';
  $('card').hidden = true;
  paused = false;
  setEnded(false);
}

function raceEvent(e) {
  sound.event(e);
  if (e.type === 'bounce') sound.thump(Math.min(0.6, e.impact / 25));
  if (e.type === 'go') { $('hint').hidden = true; hintDone = true; }
  if (e.type === 'checkpoint') {
    gates();
    const old = race.practice ? null : race.best?.splits[e.index];
    const el = $('hud-split');
    el.textContent = old ? gap(e.time - old) : clock(e.time);
    el.className = old ? (e.time <= old ? 'ahead' : 'behind') : '';
    el.hidden = false;
    clearTimeout(splitTimer);
    splitTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }
  if (e.type === 'wipe') { race.cause = e; race.cardAt = e.soft ? 0.8 : 1.5; }
  if (e.type === 'finish') finish(e);
}

function finish(e) {
  const { track } = stage;
  const old = race.best;
  const best = !race.practice && (!old || e.time < old.time);
  if (best) {
    saveBest(trackKey(track), { time: e.time, splits: race.sim.splits.slice(), frames: race.frames.slice() });
    race.beaten = true;
  }
  const lines = [];
  if (race.practice) lines.push('Practice run');
  else if (best && old) lines.push(`New best, ${gap(e.time - old.time)}`);
  else if (best) lines.push('First time on the board');
  else lines.push(`${gap(e.time - old.time)} to your best`);
  const m = race.practice ? null : medal(track, e.time);
  const next = !m ? 'bronze' : { bronze: 'silver', silver: 'gold' }[m];
  if (track.par && next && !race.practice) lines.push(`${next[0].toUpperCase() + next.slice(1)} at ${clock(track.par * MEDALS.find(([n]) => n === next)[1])}`);
  const i = TRACKS.findIndex((t) => t.id === track.id);
  const buttons = [['Ski again', restart, true]];
  if (!testing && i >= 0 && TRACKS[i + 1]) buttons.push(['Next run', () => { selected = TRACKS[i + 1]; play(); }]);
  buttons.push([testing ? 'Back to editor' : 'Menu', leaveRace]);
  card({ title: m ? `${m[0].toUpperCase() + m.slice(1)} medal` : 'Finished', medal: m, big: clock(e.time), text: lines.join('\n'), buttons });
  setEnded(true);
}

const CAUSES = {
  landing: 'That landing was too hard to ski away from.',
  wall: 'Hit the wall at full speed.',
  rock: 'Hit a rock at full speed.',
  edge: 'Came up short and hit the landing.',
  off: 'Fell from the run.',
};

function wiped() {
  const soft = race.soft && race.saved;
  const buttons = [['Restart (T)', restart, true]];
  if (soft) buttons.unshift(['Last checkpoint (R)', backToCheckpoint, true]);
  if (soft) buttons[1][2] = false;
  buttons.push([testing ? 'Back to editor' : 'Menu', leaveRace]);
  card({
    title: race.soft ? 'Off the run' : 'Wipeout',
    text: race.soft ? 'You slid off into the snow.' : CAUSES[race.cause.cause],
    buttons, low: true,
  });
  setEnded(true);
}

function pause(on) {
  if (screen !== 'race' || ended) return;
  paused = on;
  clearKeys();
  if (on) {
    card({ title: 'Paused', text: '', buttons: [['Resume', () => pause(false), true], ...(race.saved ? [['Last checkpoint', backToCheckpoint]] : []), ['Restart', restart], [testing ? 'Back to editor' : 'Menu', leaveRace]] });
  } else $('card').hidden = true;
}

function card({ title, big = '', text = '', buttons, low = false, medal: m = null }) {
  $('card-title').textContent = title;
  if (m) $('card-title').prepend(Object.assign(document.createElement('i'), { className: 'medal ' + m }));
  $('card-big').textContent = big;
  $('card-text').textContent = text;
  $('card-actions').replaceChildren(...buttons.map(([label, fn, main]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: fn });
    if (main) b.className = 'main';
    return b;
  }));
  $('card').classList.toggle('low', low);
  $('card').hidden = false;
}

// ---- Input ----

addEventListener('keydown', (e) => {
  sound.wake();
  if (document.querySelector('dialog[open]')) return;
  const typing = e.target.matches?.('input:not([type=checkbox]), textarea, select');
  const k = KEYS[e.key] || KEYS[e.key.toLowerCase()];
  if (screen === 'race') {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k) { if (!paused && !e.repeat) keys[k] = true; e.preventDefault(); return; }
    if (e.repeat) return;
    const letter = e.key.toLowerCase();
    if (letter === 't') restart();
    else if (letter === 'r') backToCheckpoint();
    else if (letter === 'c') changeView();
    else if (e.key === 'Enter') {
      if (e.target.closest?.('#card')) return; // let the focused button work
      e.preventDefault();
      if (paused) pause(false);
      else if (ended) race.soft ? backToCheckpoint() : restart();
    } else if (e.key === 'Escape') { if (ended) leaveRace(); else pause(!paused); } else return;
    e.preventDefault();
  } else if (screen === 'editor' && !typing) {
    if (editor.key(e)) e.preventDefault();
  } else if (screen === 'menu' && !typing) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const all = [...TRACKS, ...customTracks()];
      const i = all.findIndex((t) => t.id === selected.id) + (e.key === 'ArrowDown' ? 1 : -1);
      if (all[i]) { selected = all[i]; list(); preview(); }
      e.preventDefault();
    } else if (e.key === 'Enter' && !e.target.closest?.('button, input')) play();
  }
});
addEventListener('keyup', (e) => {
  const k = KEYS[e.key] || KEYS[e.key.toLowerCase()];
  if (k) keys[k] = false;
});
addEventListener('blur', clearKeys);
document.addEventListener('visibilitychange', () => { if (document.hidden && race && !race.waiting) pause(true); });
addEventListener('pointerdown', () => sound.wake());
for (const b of $('touch').children) {
  const set = (on) => (e) => { e.preventDefault(); keys[b.dataset.key] = on; };
  b.addEventListener('pointerdown', set(true));
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, set(false));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

function changeView() {
  settings.first = race.first = !race.first;
  saveSettings();
}
$('hud-view').onclick = (e) => { e.currentTarget.blur(); changeView(); };

$('play').onclick = play;
$('hud-menu').onclick = (e) => { e.currentTarget.blur(); if (!ended) pause(!paused); };
$('edit').onclick = () => {
  let t = selected;
  if (t.grade !== 'custom') {
    t = cleanTrack({ ...JSON.parse(JSON.stringify(t)), id: newId(), name: `${t.name} copy`, grade: 'custom' });
    saveCustom(t);
  }
  openEditor(t);
};
$('new-run').onclick = () => openEditor(cleanTrack({
  id: newId(), name: 'My run', theme: 'day', grade: 'custom',
  pieces: [makePiece('straight', { len: 50, steep: 22 }), makePiece('turn', { dir: -1, angle: 60 }), makePiece('jump'), makePiece('straight', { len: 40, steep: 22 })],
}));
$('delete').onclick = () => {
  if ($('delete').textContent === 'Delete') { $('delete').textContent = 'Really delete?'; return; }
  deleteCustom(selected.id);
  selected = TRACKS[0];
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
for (const [id, key] of [['set-sound', 'sound'], ['set-ghost', 'ghost'], ['set-high', 'high'], ['set-blur', 'blur']]) {
  $(id).checked = settings[key];
  $(id).onchange = () => {
    settings[key] = $(id).checked;
    saveSettings();
    if (key === 'sound') sound.toggle(settings.sound);
    if (key === 'high') { stage.setQuality(settings.high); preview(); }
  };
}

// ---- Frame loop ----

function hud() {
  const { sim } = race;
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
  else if (race) {
    if (!paused) {
      race.update(dt, keys);
      if (screen === 'race') {
        hud();
        if (race.sim.mode === 'wiped' && !ended && !race.sim.finished && race.over > race.cardAt) wiped();
      } else if (race.sim.mode === 'wiped' || race.endAt !== undefined) {
        // The backdrop skier goes round again
        race.endAt = (race.endAt ?? 2) - dt;
        if (race.endAt < 0) { delete race.endAt; race.restart(); }
      }
    }
    sound.update(screen === 'race' && !paused ? race.sim : null);
  }
  stage.render(settings.blur && race && screen !== 'editor' ? race.motion : null);
}

sound.on = settings.sound;
stage.setQuality(settings.high);
showMenu();
$('loading').remove();
requestAnimationFrame(frame);

// For automated checks
window.polyski = { stage, sound, keys, get race() { return race; }, editor };
