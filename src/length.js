// How long levels take, and the label that goes with it. The time is that of a whole run planned and
// skied by the bot (see pilot.js), worked out a few milliseconds at a time while nothing else needs doing,
// and kept in the browser. A level the bot cannot finish has no length.
import { buildCourse } from './course.js';
import { Mountain } from './scenery.js';
import { SkierSim } from './physics.js';
import { Pilot } from './pilot.js';
import { cleanTrack, trackKey } from './pieces.js';
import { keepTime, timeFor } from './store.js';

export const LENGTHS = [[10, 'Very short'], [30, 'Short'], [60, 'Medium'], [120, 'Long'], [240, 'Extra long'], [Infinity, 'Marathon']];
export const lengthOf = (seconds) => LENGTHS.find(([under]) => seconds < under)[1];

export class Timer {
  constructor(onTime = () => {}, options) {
    this.options = options; // for the plans
    this.onTime = onTime;
    this.wanted = [];
    this.now = null;
  }

  // Seconds, null if it cannot be done, or undefined if that is not known yet.
  of(track) { return timeFor(trackKey(track)); }

  // The levels to time next, the first one first. Forgets about any others.
  want(tracks) {
    this.wanted = tracks.filter((t) => this.of(t) === undefined);
    if (this.now && !this.wanted.some((t) => trackKey(t) === this.now.key)) this.now = null;
  }

  // From a plan made for something else.
  note(track, pilot) {
    if (this.of(track) !== undefined) return;
    keepTime(trackKey(track), pilot.made ? pilot.time : null);
    this.onTime(track);
  }

  work(ms) {
    while (!this.now && this.wanted.length) {
      const [track] = this.wanted;
      if (this.of(track) !== undefined) { this.wanted.shift(); continue; }
      // The level may be changed in the editor in the meantime.
      const copy = cleanTrack(JSON.parse(JSON.stringify(track)));
      const course = buildCourse(copy);
      const sim = new SkierSim(course, new Mountain(course).height);
      sim.startRun();
      this.now = { track: copy, key: trackKey(track), pilot: new Pilot(sim, { ...this.options, known: track.run }) };
      return; // that was enough for one frame
    }
    if (!this.now) return;
    const { track, key, pilot } = this.now;
    pilot.work(ms);
    if (!pilot.done) return;
    this.now = null;
    keepTime(key, pilot.made ? pilot.time : null);
    this.onTime(track);
  }
}
