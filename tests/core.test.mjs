// Core logic tests — pure functions only: no camera, no key, no Electron.
import test from "node:test";
import assert from "node:assert/strict";
import {
  calibrate, exhaleEnvelope, detectLull, rateToTempo, pulseToTremolo,
  blinksToAccents, envelopeToNote, midiToHz,
} from "../src/core/signals.js";
import { Timeline, renderTimelineSVG, exportArtifact } from "../src/core/engine.js";

// --- synthesise a believable chest trace: 3 breaths, 40 samples/s, 15 s ---
function synthTrace({ breathsPerMin = 14, seconds = 15, inverted = false, hz = 40 }) {
  const n = seconds * hz;
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = i / hz;
    const phase = 2 * Math.PI * (breathsPerMin / 60) * t;
    let v = Math.sin(phase);
    if (inverted) v = -v;
    out.push(v);
  }
  return out;
}

test("calibrate finds personal range (polarity-symmetric by design)", () => {
  const cal = calibrate(synthTrace({}));
  assert.equal(cal.ok, true);
  assert.ok(cal.range > 1.5 && cal.range <= 2.01);
  assert.equal(calibrate(synthTrace({ inverted: true })).ok, true, "mirrored trace still calibrates");
  assert.equal(calibrate([1, 2]).ok, false);
  assert.equal(calibrate(new Array(20).fill(3)).ok, false);
});

test("exhale envelope normalizes into 0..1", () => {
  const cal = calibrate(synthTrace({}));
  const env = exhaleEnvelope(synthTrace({}), cal);
  assert.equal(env.length, 600);
  for (const v of env) { assert.ok(v >= 0 && v <= 1); }
  assert.ok(Math.max(...env) > 0.9, "envelope should reach near-max at peaks");
});

test("detectLull finds post-exhale stillness", () => {
  const cal = calibrate(synthTrace({}));
  const env = exhaleEnvelope(synthTrace({}), cal);
  const lull = detectLull(env);
  assert.equal(typeof lull.inLull, "boolean");
  assert.ok(lull.duration >= 0);
});

test("rateToTempo maps breath rate into 0.7x..1.3x", () => {
  assert.ok(Math.abs(rateToTempo(10).multiplier - 1.3) < 1e-9);
  assert.ok(Math.abs(rateToTempo(24).multiplier - 0.7) < 1e-9);
  assert.equal(rateToTempo(17).bpm, 100);
  assert.equal(rateToTempo(NaN).bpm, 113, "NaN falls back to default 14 br/min");
});

test("pulseToTremolo respects grace and caps at +20bpm", () => {
  assert.equal(pulseToTremolo(70, 70), 0);
  assert.equal(pulseToTremolo(72, 70), 0, "within grace");
  assert.equal(pulseToTremolo(90, 70), 1, "full depth at +20 over baseline");
  assert.ok(pulseToTremolo(80, 70) > 0 && pulseToTremolo(80, 70) < 1);
});

test("blinksToAccents debounces", () => {
  const acc = blinksToAccents([1000, 1100, 1500, 4000]);
  assert.deepEqual(acc.map((a) => a.t), [1000, 1500, 4000]);
});

test("envelope maps to pentatonic and hz conversion", () => {
  const low = envelopeToNote(0);
  const high = envelopeToNote(1);
  assert.ok(high.midi > low.midi);
  assert.ok(high.velocity > low.velocity);
  assert.ok(Math.abs(midiToHz(69) - 440) < 0.001);
});

test("timeline records, summarizes, renders and exports", () => {
  const tl = new Timeline();
  tl.noteOn(0, 45, 0.6);
  tl.noteOff(800, 45);
  tl.accent(900);
  tl.tempo(1000, 92);
  tl.noteOn(1200, 52, 0.9);
  tl.noteOff(2000, 52);
  const s = tl.summary();
  assert.equal(s.noteOns, 2);
  assert.equal(s.accents, 1);
  assert.deepEqual(s.midiRange, [45, 52]);
  const svg = renderTimelineSVG(tl);
  assert.ok(svg.startsWith("<svg") && svg.includes("#7dd3fc"));
  const art = exportArtifact(tl, { takeName: "test-take" });
  assert.equal(art.kind, "breathwave-take");
  assert.equal(art.meta.takeName, "test-take");
  assert.ok(art.svg.startsWith("<svg"));
  assert.equal(art.timeline.length, tl.events.length);
});
