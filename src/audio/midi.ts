// Standard MIDI File parser (format 0 and 1).
// Produces a flat, time-sorted list of channel events with times in seconds.

export type MidiEvent =
  | { time: number; kind: 'noteOn'; ch: number; note: number; vel: number }
  | { time: number; kind: 'noteOff'; ch: number; note: number }
  | { time: number; kind: 'program'; ch: number; program: number }
  | { time: number; kind: 'cc'; ch: number; cc: number; value: number }
  | { time: number; kind: 'bend'; ch: number; value: number }; // -1..1

export interface MidiSong {
  events: MidiEvent[];
  /** Length in seconds (latest end-of-track); used as the loop length. */
  duration: number;
}

/** Event in ticks, before tempo conversion. `ord` keeps file order stable on sort. */
type RawEvent = { tick: number; ord: number } & (
  | { kind: 'tempo'; usPerQuarter: number }
  | { kind: 'end' }
  | { kind: 'ch'; ev: DistributiveOmit<MidiEvent, 'time'> }
);
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

class Reader {
  pos = 0;
  private d: DataView;
  constructor(d: DataView) {
    this.d = d;
  }
  get eof(): boolean {
    return this.pos >= this.d.byteLength;
  }
  u8(): number {
    return this.d.getUint8(this.pos++);
  }
  u16(): number {
    const v = this.d.getUint16(this.pos);
    this.pos += 2;
    return v;
  }
  u32(): number {
    const v = this.d.getUint32(this.pos);
    this.pos += 4;
    return v;
  }
  str(n: number): string {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  vlq(): number {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) break;
    }
    return v;
  }
}

export function parseMidi(buf: ArrayBuffer | Uint8Array): MidiSong {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const r = new Reader(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));

  if (r.str(4) !== 'MThd') throw new Error('Not a MIDI file');
  const hlen = r.u32();
  const format = r.u16();
  const ntracks = r.u16();
  const division = r.u16();
  r.pos = 8 + hlen;
  if (format > 1) console.warn(`MIDI format ${format} treated as format 1`);

  // SMPTE division: fixed ticks per second, tempo events ignored.
  let smpteTicksPerSec = 0;
  if (division & 0x8000) {
    const fps = 256 - (division >> 8);
    smpteTicksPerSec = (fps === 29 ? 29.97 : fps) * (division & 0xff);
  }
  const ppq = division & 0x7fff;

  const raw: RawEvent[] = [];
  let ord = 0;
  for (let t = 0; t < ntracks && !r.eof; t++) {
    const id = r.str(4);
    const len = r.u32();
    const end = r.pos + len;
    if (id !== 'MTrk') {
      r.pos = end; // skip unknown chunk
      t--;
      continue;
    }
    let tick = 0;
    let running = 0;
    while (r.pos < end) {
      tick += r.vlq();
      let status = r.u8();
      if (status < 0x80) {
        // running status: this byte is the first data byte
        if (!running) throw new Error('Running status without previous status');
        status = running;
        r.pos--;
      }
      if (status === 0xff) {
        const type = r.u8();
        const mlen = r.vlq();
        const mstart = r.pos;
        if (type === 0x51 && mlen === 3) {
          const us = (r.u8() << 16) | (r.u8() << 8) | r.u8();
          raw.push({ tick, ord: ord++, kind: 'tempo', usPerQuarter: us });
        } else if (type === 0x2f) {
          raw.push({ tick, ord: ord++, kind: 'end' });
        }
        r.pos = mstart + mlen;
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        r.pos += r.vlq(); // sysex: skip
        running = 0;
        continue;
      }
      running = status;
      const type = status & 0xf0;
      const ch = status & 0x0f;
      const a = r.u8();
      const b = type === 0xc0 || type === 0xd0 ? 0 : r.u8();
      let ev: DistributiveOmit<MidiEvent, 'time'> | null = null;
      switch (type) {
        case 0x80:
          ev = { kind: 'noteOff', ch, note: a };
          break;
        case 0x90:
          ev = b === 0 ? { kind: 'noteOff', ch, note: a } : { kind: 'noteOn', ch, note: a, vel: b };
          break;
        case 0xb0:
          ev = { kind: 'cc', ch, cc: a, value: b };
          break;
        case 0xc0:
          ev = { kind: 'program', ch, program: a };
          break;
        case 0xe0:
          ev = { kind: 'bend', ch, value: (((b << 7) | a) - 8192) / 8192 };
          break;
        // 0xa0 poly aftertouch, 0xd0 channel pressure: ignored
      }
      if (ev) raw.push({ tick, ord: ord++, kind: 'ch', ev });
    }
    r.pos = end;
  }

  // Merge tracks (stable by file order within the same tick).
  raw.sort((x, y) => x.tick - y.tick || x.ord - y.ord);

  // Convert ticks to seconds following the tempo map.
  const events: MidiEvent[] = [];
  let usPerQ = 500000;
  let lastTick = 0;
  let lastSec = 0;
  let endSec = 0;
  const toSec = (tick: number): number =>
    smpteTicksPerSec ? tick / smpteTicksPerSec : lastSec + ((tick - lastTick) * usPerQ) / (ppq * 1e6);
  for (const e of raw) {
    const sec = toSec(e.tick);
    if (e.kind === 'tempo') {
      lastSec = sec;
      lastTick = e.tick;
      usPerQ = e.usPerQuarter;
    } else if (e.kind === 'end') {
      endSec = Math.max(endSec, sec);
    } else {
      events.push({ ...e.ev, time: sec } as MidiEvent);
      endSec = Math.max(endSec, sec);
    }
  }
  return { events, duration: endSec };
}
