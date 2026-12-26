// Levels shared between players: official and community levels, and the queue of
// submissions waiting for an admin. Uses the claude.ai page's database; its access rules
// decide who may write, so the admin controls in the page are only a way in, not the lock.
//
//   levels/<id>        { tab: 'official' | 'community', grade, code, at }   admins write, all read
//   submissions/<uid>  { items: { <level id>: { code, at, status } } }      each player writes their own
import { decodeTrack, encodeTrack, hash } from './pieces.js';

const GRADES = ['green', 'blue', 'red', 'black'];
const KEEP = 8; // submissions kept per player
const safe = (id) => id.replace(/[^\w-]/g, '').slice(0, 40) || 'level';

export class Online {
  constructor(onChange) {
    this.onChange = onChange;
    this.state = 'loading'; // loading, ready, lost (can't be reached) or off (no database here)
    this.official = [];
    this.community = [];
    this.review = [];
    this.mine = {};
    this.uid = null;
    this.known = new Map();
  }

  async start() {
    const { claude } = window;
    if (!claude?.use) return this.set('off');
    const slow = setTimeout(() => this.set('lost'), 10000);
    this.user = claude.use('user').catch(() => null);
    this.db = await claude.use('db').catch(() => null);
    if (!this.db) { clearTimeout(slow); return this.set('off'); }
    this.db.collection('levels').onSnapshot((snap) => {
      const all = snap.docs.map((d) => [d.data(), d.id]).filter(([d]) => typeof d.code === 'string')
        .sort(([a], [b]) => (a.at || 0) - (b.at || 0))
        .map(([d, id]) => this.track(id, d, { tab: d.tab === 'official' ? 'official' : 'community' })).filter(Boolean);
      this.official = all.filter((t) => t.tab === 'official');
      this.community = all.filter((t) => t.tab === 'community');
      if (!snap.metadata.fromCache) clearTimeout(slow);
      this.set(snap.metadata.fromCache ? this.state : 'ready');
    }, () => { clearTimeout(slow); this.set('lost'); });
    const user = await this.user;
    this.uid = (await user?.id()) ?? null;
    if (!this.uid) return;
    this.db.doc('submissions/' + this.uid).onSnapshot((snap) => {
      this.mine = snap.data()?.items || {};
      this.mineRead = !snap.metadata.fromCache;
      this.onChange();
    }, () => {});
  }

  set(state) {
    this.state = state;
    this.onChange();
  }

  // Shared data comes from other people, so it goes through the same cleaning as a pasted code.
  track(id, { code, grade }, extra) {
    let t = this.known.get(id);
    if (t?.code !== code) {
      const track = decodeTrack(code);
      t = { code, track: track && Object.assign(track, { id }) };
      this.known.set(id, t);
    }
    return t.track && Object.assign(t.track, { grade: GRADES.includes(grade) ? grade : 'custom' }, extra);
  }

  // The same level sent again by the same person keeps its id, so it updates instead of piling up.
  sharedId(lid, uid = this.uid) { return `${safe(lid)}-${hash(uid || 'admin')}`; }
  shared(track) { return [...this.official, ...this.community].find((t) => t.id === this.sharedId(track.id)); }

  // ---- Players ----

  statusOf(track) { return this.mine[safe(track.id)]?.status; }

  async submit(track) {
    if (!this.db || !this.uid || !this.mineRead) throw new Error('unavailable');
    const lid = safe(track.id);
    const old = Object.entries(this.mine).filter(([k]) => k !== lid).sort(([, a], [, b]) => b.at - a.at);
    const waiting = old.filter(([, s]) => s.status === 'waiting');
    if (waiting.length >= KEEP - 1) throw new Error('full');
    const done = old.filter(([, s]) => s.status !== 'waiting');
    const items = Object.fromEntries([...waiting, ...done].slice(0, KEEP - 1));
    items[lid] = { code: encodeTrack(track), at: Date.now(), status: 'waiting' };
    await this.db.doc('submissions/' + this.uid).set({ items });
  }

  // ---- Admins ----

  // Whether this account may manage levels: true, false, or null when there is nothing to manage here.
  async unlock() {
    if (!this.db) return null;
    const user = await this.user;
    if ((await user?.canEdit()) === false) return false;
    this.stop ??= this.db.collection('submissions').onSnapshot((snap) => {
      this.review = snap.docs.flatMap((d) => Object.entries(d.data().items || {})
        .filter(([, s]) => s?.status === 'waiting' && typeof s.code === 'string')
        .map(([lid, s]) => [s.at || 0, this.track(`review-${d.id}-${lid}`, s, { tab: 'community', review: { uid: d.id, lid } })]))
        .filter(([, t]) => t).sort(([a], [b]) => a - b).map(([, t]) => t);
      this.onChange();
    }, () => { this.stop = null; });
    return true;
  }

  lock() {
    this.stop?.();
    this.stop = null;
    this.review = [];
  }

  put(id, track, tab, grade, at = Date.now()) {
    return this.db.doc('levels/' + id).set({ tab, grade, code: encodeTrack(track), at });
  }
  publish(track, tab, grade) { return this.put(this.sharedId(track.id), track, tab, grade); }
  change(track, fields) { return this.db.doc('levels/' + track.id).update(fields); }
  remove(track) { return this.db.doc('levels/' + track.id).delete(); }

  async approve(track, grade) {
    const { uid, lid } = track.review;
    await this.put(this.sharedId(lid, uid), track, 'community', grade);
    await this.judge(track, 'approved');
  }
  judge(track, status) {
    const { uid, lid } = track.review;
    return this.db.doc('submissions/' + uid).update({ items: { [lid]: { status } } });
  }
}
