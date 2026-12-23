// Timeline engine — records the take and renders the shareable artifact.
// Pure: events in, JSON/SVG out. No DOM, no SDK.

export const SECONDS_PER_BAR = 2; // at base tempo; tempo multiplier stretches bars

export class Timeline {
  constructor(startedAtMs = 0) {
    this.startedAtMs = startedAtMs;
    this.events = []; // {tMs, type: 'note-on'|'note-off'|'accent'|'tempo', ...}
  }

  add(event) { this.events.push({ tMs: Math.round(event.tMs), ...event }); }

  noteOn(tMs, midi, velocity) { this.add({ tMs, type: "note-on", midi, velocity }); }
  noteOff(tMs, midi) { this.add({ tMs, type: "note-off", midi }); }
  accent(tMs, velocity = 0.8) { this.add({ tMs, type: "accent", velocity }); }
  tempo(tMs, bpm) { this.add({ tMs, type: "tempo", bpm }); }

  durationMs() {
    if (!this.events.length) return 0;
    return this.events[this.events.length - 1].tMs;
  }

  notes() { return this.events.filter((e) => e.type === "note-on"); }

  // Deterministic digest for tests + artifact metadata.
  summary() {
    const noteOns = this.notes().length;
    const accents = this.events.filter((e) => e.type === "accent").length;
    const tempos = this.events.filter((e) => e.type === "tempo").map((e) => e.bpm);
    const minMidi = noteOns ? Math.min(...this.notes().map((e) => e.midi)) : null;
    const maxMidi = noteOns ? Math.max(...this.notes().map((e) => e.midi)) : null;
    return { noteOns, accents, durationMs: this.durationMs(), tempoChanges: tempos.length,
             midiRange: minMidi === null ? null : [minMidi, maxMidi] };
  }
}

// Render the take as an SVG waveform-ish ribbon: one lane per pitch class position.
export function renderTimelineSVG(timeline, width = 800, height = 160) {
  const dur = Math.max(1, timeline.durationMs());
  const pad = 8;
  const notes = timeline.notes();
  const accents = timeline.events.filter((e) => e.type === "accent");
  let minMidi = 127, maxMidi = 0;
  for (const n of notes) { if (n.midi < minMidi) minMidi = n.midi; if (n.midi > maxMidi) maxMidi = n.midi; }
  if (!notes.length) { minMidi = 40; maxMidi = 60; }
  const span = Math.max(1, maxMidi - minMidi);
  const y = (midi) => pad + (height - 2 * pad) * (1 - (midi - minMidi) / span);
  const x = (tMs) => pad + (width - 2 * pad) * (tMs / dur);

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  svg += `<rect width="100%" height="100%" fill="#0b0f19"/>`;
  // note bars
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const next = timeline.events.find((e, j) =>
      timeline.events.indexOf(e) > timeline.events.indexOf(n) && e.type === "note-off" && e.midi === n.midi);
    const endT = next ? next.tMs : n.tMs + 400;
    const w = Math.max(3, x(endT) - x(n.tMs));
    const h = Math.max(3, 6 + 26 * n.velocity);
    svg += `<rect x="${x(n.tMs).toFixed(1)}" y="${(y(n.midi) - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="#7dd3fc" opacity="0.85"/>`;
  }
  // accents
  for (const a of accents) {
    svg += `<circle cx="${x(a.tMs).toFixed(1)}" cy="${height - pad}" r="4" fill="#fbbf24"/>`;
  }
  svg += `</svg>`;
  return svg;
}

// Export artifact: JSON timeline + SVG, both text. This is the "keepable" output.
export function exportArtifact(timeline, meta = {}) {
  return {
    kind: "breathwave-take",
    version: 1,
    meta: { recordedWith: "Breathwave Studio (SmartSpectra SDK)", ...meta },
    summary: timeline.summary(),
    timeline: timeline.events,
    svg: renderTimelineSVG(timeline),
  };
}
