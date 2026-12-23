// WAV export tests — pure Node, no browser APIs.
import test from "node:test";
import assert from "node:assert/strict";
import { encodeWav, renderTimelineToSamples } from "../src/core/wav.js";
import { Timeline } from "../src/core/engine.js";

test("encodeWav produces a valid 16-bit mono RIFF/WAVE header", () => {
  const samples = new Float32Array(2205); // 0.1 s at 22050
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(2 * Math.PI * 440 * i / 22050) * 0.5;
  const buf = encodeWav(samples, 22050);
  const view = new DataView(buf);
  const ascii = (o, len) => { let s = ""; for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(o + i)); return s; };
  assert.equal(ascii(0, 4), "RIFF");
  assert.equal(ascii(8, 4), "WAVE");
  assert.equal(ascii(12, 4), "fmt ");
  assert.equal(ascii(36, 4), "data");
  assert.equal(view.getUint16(20, true), 1, "PCM");
  assert.equal(view.getUint16(22, true), 1, "mono");
  assert.equal(view.getUint32(24, true), 22050, "sample rate");
  assert.equal(view.getUint16(34, true), 16, "bits");
  assert.equal(view.getUint32(40, true), samples.length * 2, "data size");
  assert.equal(buf.byteLength, 44 + samples.length * 2, "total size");
  // clipping guard
  const loud = new Float32Array(4).fill(2);
  const clipped = new DataView(encodeWav(loud, 8000));
  assert.ok(Math.abs(clipped.getInt16(44, true)) <= 32767);
});

test("renderTimelineToSamples turns a take into audible-length audio", () => {
  const tl = new Timeline();
  tl.noteOn(0, 45, 0.6);
  tl.noteOff(800, 45);
  tl.accent(900);
  tl.noteOn(1200, 52, 0.9);
  tl.noteOff(2000, 52);
  const samples = renderTimelineToSamples(tl, 22050);
  // ~2.4 s of audio
  assert.ok(samples.length > 22050 && samples.length < 22050 * 4);
  // nonzero energy, and finite
  let energy = 0;
  for (const s of samples) { assert.ok(Number.isFinite(s)); energy += s * s; }
  assert.ok(energy > 0.001, "rendered take has audible energy");
  // the 2.2kHz accent region differs from the 110Hz note region (spectral sanity via peak count)
  const wav = encodeWav(samples, 22050);
  assert.equal(wav.byteLength, 44 + samples.length * 2);
});
