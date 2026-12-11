// Plays a parsed MIDI song through a Synth using lookahead scheduling:
// a 25 ms timer schedules every event that falls within the next 150 ms.

import type { MidiEvent, MidiSong } from './midi';
import type { Synth } from './synth';

const TICK_MS = 25;
const LOOKAHEAD = 0.15;

export class Sequencer {
  private timer: ReturnType<typeof setInterval> | null = null;
  private idx = 0;
  private offset = 0; // context time of the current loop's t=0

  constructor(
    private ctx: BaseAudioContext,
    private synth: Synth,
    private song: MidiSong,
    public loop = true,
  ) {}

  get playing(): boolean {
    return this.timer !== null;
  }

  start(when = this.ctx.currentTime + 0.05): void {
    this.stop();
    this.idx = 0;
    this.offset = when;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  /** Stop scheduling. Fading is the owner's job (the synth output gain); with
   *  `fade` > 0 the sounding notes are released over that time. */
  stop(fade = 0): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.synth.allNotesOff(this.ctx.currentTime, fade || 0.05);
  }

  private tick(): void {
    const now = this.ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    const ev = this.song.events;
    const dur = this.song.duration;
    // Guard against huge catch-up after the tab was throttled/suspended.
    if (this.offset + (ev[this.idx]?.time ?? dur) < now - 1) this.resync(now);

    for (let guard = 0; guard < 10000; guard++) {
      if (this.idx >= ev.length) {
        if (!this.loop || dur <= 0.1) {
          if (this.idx >= ev.length && now > this.offset + dur + 2) this.stop();
          return;
        }
        this.offset += dur;
        this.idx = 0;
        continue;
      }
      const e = ev[this.idx];
      const t = this.offset + e.time;
      if (t > horizon) return;
      this.idx++;
      this.dispatch(e, t, now);
    }
  }

  /** Jump the playhead to the current time (skipping missed notes). */
  private resync(now: number): void {
    const dur = this.song.duration;
    if (dur <= 0.1) return;
    const pos = (now - this.offset) % dur;
    this.offset = now - pos;
    const ev = this.song.events;
    // replay non-note state events up to pos so programs/volumes are correct
    this.idx = 0;
    while (this.idx < ev.length && ev[this.idx].time < pos) {
      const e = ev[this.idx++];
      if (e.kind !== 'noteOn' && e.kind !== 'noteOff') this.dispatch(e, now, now);
    }
  }

  private dispatch(e: MidiEvent, t: number, now: number): void {
    const s = this.synth;
    switch (e.kind) {
      case 'noteOn':
        if (t >= now - 0.05) s.noteOn(e.ch, e.note, e.vel, t);
        break;
      case 'noteOff':
        s.noteOff(e.ch, e.note, t);
        break;
      case 'program':
        s.programChange(e.ch, e.program, t);
        break;
      case 'cc':
        s.controlChange(e.ch, e.cc, e.value, t);
        break;
      case 'bend':
        s.pitchBend(e.ch, e.value, t);
        break;
    }
  }
}
