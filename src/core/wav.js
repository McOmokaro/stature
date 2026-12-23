// Pure WAV encoder — takes PCM Float32 samples, returns an ArrayBuffer of a
// valid 16-bit mono WAV file. No DOM, no AudioContext: fully unit-testable.
// (The renderer renders the take with an OfflineAudioContext, then calls this.)

export function encodeWav(float32Samples, sampleRate = 44100) {
  const n = float32Samples.length;
  const bytesPerSample = 2;
  const dataSize = n * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);          // fmt chunk size
  view.setUint16(20, 1, true);           // PCM
  view.setUint16(22, 1, true);           // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true); // byte rate
  view.setUint16(32, bytesPerSample, true);              // block align
  view.setUint16(34, 16, true);          // bits per sample
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let off = 44;
  for (let i = 0; i < n; i++) {
    let s = float32Samples[i];
    s = s < -1 ? -1 : s > 1 ? 1 : s;     // clamp
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  return buffer;
}

// Render the take's note events to a sample buffer WITHOUT a browser:
// additive sine synthesis, same pitch/velocity mapping the studio uses for
// note-on/note-off, accents as short 2.2kHz blips. Deterministic + testable.
export function renderTimelineToSamples(timeline, sampleRate = 22050) {
  const durSec = Math.max(0.5, timeline.durationMs() / 1000 + 0.4);
  const n = Math.ceil(durSec * sampleRate);
  const out = new Float32Array(n);
  const events = timeline.events;
  const noteHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type !== "note-on" && e.type !== "accent") continue;
    // find the matching note-off (same midi, later) or default 400 ms
    let endSec = e.tMs / 1000 + 0.4;
    if (e.type === "note-on") {
      for (let j = i + 1; j < events.length; j++) {
        if (events[j].type === "note-off" && events[j].midi === e.midi) {
          endSec = events[j].tMs / 1000; break;
        }
      }
    }
    const startSec = e.tMs / 1000;
    const lenSec = Math.max(0.05, endSec - startSec);
    const startIdx = Math.floor(startSec * sampleRate);
    const len = Math.min(n - startIdx, Math.floor(lenSec * sampleRate));
    const hz = e.type === "accent" ? 2200 : noteHz(e.midi);
    const amp = e.type === "accent" ? 0.12 * (e.velocity ?? 0.8) : 0.22 * (e.velocity ?? 0.6);
    // attack 8 ms, exponential-ish decay toward the end (simple, deterministic)
    const attack = Math.floor(0.008 * sampleRate);
    for (let k = 0; k < len; k++) {
      const t = k / sampleRate;
      let env = 1;
      if (k < attack) env = k / attack;
      else if (k > len * 0.7) env = Math.max(0, 1 - (k - len * 0.7) / (len * 0.3));
      const s = Math.sin(2 * Math.PI * hz * t) * env * amp;
      out[startIdx + k] += s;
    }
  }
  return out;
}

function writeAscii(view, offset, str) {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
}
