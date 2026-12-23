// Pure signal math — no DOM, no SDK, no Node APIs. Unit-testable everywhere.
// All functions take plain numbers/arrays and return plain values.

export function calibrate(trace, opts = {}) {
  // trace: array of chest-trace samples. Returns personal range + inversion check.
  if (!Array.isArray(trace) || trace.length < 10) {
    return { ok: false, reason: "not enough samples" };
  }
  const clean = trace.filter((v) => Number.isFinite(v));
  if (clean.length < 10) return { ok: false, reason: "no finite samples" };
  let min = Infinity, max = -Infinity;
  for (const v of clean) { if (v < min) min = v; if (v > max) max = v; }
  const range = max - min;
  if (range <= 0) return { ok: false, reason: "flat signal" };
  // Design note: the instrument is polarity-symmetric — an "inverted" camera
  // (chest trace mirrored) simply plays the scale upside down, which is still
  // music. We do NOT guess polarity with a fragile heuristic; the envelope is
  // defined relative to the personal range either way.
  return { ok: true, min, max, range, samples: clean.length };
}

// Normalized breath-depth series in 0..1 (1 = deepest point of the personal range).
export function exhaleEnvelope(trace, cal) {
  if (!cal || !cal.ok) return trace.map(() => 0);
  return trace.map((v) => {
    const rel = (v - cal.min) / cal.range;
    return Math.min(1, Math.max(0, rel));
  });
}

// A "lull" = after a falling edge, signal stays within eps of its local minimum for dur samples.
export function detectLull(env, eps = 0.06, minDur = 12) {
  const out = { inLull: false, duration: 0, sincePeak: 0 };
  let peak = 0, peakIdx = -1;
  for (let i = 0; i < env.length; i++) {
    if (env[i] >= peak) { peak = env[i]; peakIdx = i; }
  }
  if (peakIdx < 0 || peakIdx >= env.length - minDur) return out;
  let dur = 0;
  for (let i = peakIdx + 1; i < env.length; i++) {
    if (env[i] <= peak * 0.5 + eps) dur++; else break;
  }
  out.sincePeak = env.length - 1 - peakIdx;
  out.duration = dur;
  out.inLull = dur >= minDur && peak > 0.35;
  return out;
}

// Breathing rate (br/min) -> tempo multiplier. Slower breath = steadier, slightly slower tempo.
// 10..24 br/min maps to 0.7x..1.3x of base 100 BPM.
export function rateToTempo(brPerMin, base = 100) {
  const r = Number.isFinite(brPerMin) ? brPerMin : 14;
  const clamped = Math.min(24, Math.max(10, r));
  const norm = (clamped - 10) / 14;           // 0..1
  const mult = 1.3 - 0.6 * norm;              // 1.3 .. 0.7 (slow breath -> lower end)
  return { multiplier: mult, bpm: Math.round(base * mult) };
}

// Pulse rise vs personal baseline -> tremolo depth 0..1.
// Within `grace` bpm of baseline: silent. At +20 bpm over baseline: full depth.
export function pulseToTremolo(pulse, baseline, grace = 4) {
  if (!Number.isFinite(pulse) || !Number.isFinite(baseline)) return 0;
  const rise = pulse - baseline;
  if (rise <= grace) return 0;
  return Math.min(1, (rise - grace) / (20 - grace));
}

// Blink events (timestamps ms) -> accent triggers, debounced (ignore within 260 ms).
export function blinksToAccents(blinkTimestamps, debounceMs = 260) {
  const accents = [];
  let last = -Infinity;
  for (const t of [...blinkTimestamps].sort((a, b) => a - b)) {
    if (t - last >= debounceMs) { accents.push({ t, type: "accent" }); last = t; }
  }
  return accents;
}

// Scale mapping: envelope strength -> pentatonic degree (always consonant).
const PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24]; // minor pentatonic offsets from A2
export function envelopeToNote(strength, rootMidi = 45) {
  const s = Math.min(1, Math.max(0, strength));
  const idx = Math.min(PENTA.length - 1, Math.floor(s * PENTA.length));
  return { midi: rootMidi + PENTA[idx], velocity: 0.35 + 0.6 * s };
}

export function midiToHz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
