// Measurement core tests — pure Node, synthetic landmarks, no camera.
import test from "node:test";
import assert from "node:assert/strict";
import { calibrateScale, measureFromLandmarks, accuracyGate, cardDigest } from "../src/core/measure.js";

// --- synthetic scene: 1 mm per px scale (A4 long edge = 297 px) -------------
const A4 = [{ x: 100, y: 100 }, { x: 397, y: 100 }, { x: 397, y: 310 }, { x: 100, y: 310 }];

function person() {
  // A 1750 mm person at 1 mm/px: head top y=200, ankles y=1930 (feet at 1950)
  return {
    headTop: { x: 500, y: 200, visibility: 0.9 },
    neck: { x: 500, y: 320, visibility: 0.9 },
    shoulderL: { x: 430, y: 350, visibility: 0.9 },
    shoulderR: { x: 570, y: 350, visibility: 0.9 },   // 140 mm shoulders
    elbowL: { x: 420, y: 550, visibility: 0.85 },
    wristL: { x: 415, y: 750, visibility: 0.85 },     // shoulder->wrist ≈ 400 mm
    elbowR: { x: 580, y: 550, visibility: 0.85 },
    wristR: { x: 585, y: 750, visibility: 0.85 },
    hipL: { x: 465, y: 1050, visibility: 0.9 },
    hipR: { x: 535, y: 1050, visibility: 0.9 },
    kneeL: { x: 470, y: 1500, visibility: 0.9 },
    kneeR: { x: 530, y: 1500, visibility: 0.9 },
    ankleL: { x: 475, y: 1930, visibility: 0.9 },
    ankleR: { x: 525, y: 1930, visibility: 0.9 },
    footL: { x: 480, y: 1950, visibility: 0.8 },
    footR: { x: 520, y: 1950, visibility: 0.8 },
  };
}

test("scale: valid sheet, bad inputs, and confidence tiers", () => {
  const s = calibrateScale(A4);
  assert.equal(s.ok, true);
  assert.ok(Math.abs(s.mmPerPx - 1.0) < 0.01, "≈1 mm/px");
  assert.equal(s.confidence, "high");
  assert.equal(calibrateScale(A4.slice(0, 3)).ok, false, "needs 4 corners");
  assert.equal(calibrateScale([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]).ok, false, "too small");
  // skewed sheet (wrong aspect) should degrade confidence
  const skewed = [{ x: 100, y: 100 }, { x: 397, y: 100 }, { x: 397, y: 460 }, { x: 100, y: 460 }];
  assert.notEqual(calibrateScale(skewed).confidence, "high");
});

test("measurements land on the synthetic person within stated ranges", () => {
  const scale = calibrateScale(A4);
  const r = measureFromLandmarks(person(), scale);
  assert.equal(r.ok, true);
  const by = r.measurements;
  // height ≈ 1750 (ankle 1930 + 5% allowance*... to feet 1950-200=1750) — allow stated range
  assert.ok(by.height.low <= 1750 && by.height.high >= 1750, `height ${by.height.mm} range ${by.height.low}-${by.height.high}`);
  assert.ok(by.height.mm >= 1700 && by.height.mm <= 1850);
  // shoulder width ≈ 140
  assert.ok(by.shoulderWidth.low <= 140 && 140 <= by.shoulderWidth.high);
  // arm ≈ 400
  assert.ok(by.armLength.low <= 400 && 400 <= by.armLength.high);
  // inseam ≈ 880 * 0.98
  assert.ok(by.inseam.mm >= 830 && by.inseam.mm <= 900);
  assert.equal(by.height.confidence, "high");
  assert.ok(by.height.basis.includes("feet"));
});

test("low-visibility landmarks downgrade confidence and widen ranges", () => {
  const scale = calibrateScale(A4);
  const p = person();
  p.shoulderL.visibility = 0.4;
  p.shoulderR.visibility = 0.45;
  const r = measureFromLandmarks(p, scale);
  const sw = r.measurements.shoulderWidth;
  assert.equal(sw.confidence, "low");
  // widened range vs the high-confidence case
  const hi = measureFromLandmarks(person(), scale).measurements.shoulderWidth;
  assert.ok((sw.high - sw.low) > (hi.high - hi.low));
});

test("missing landmarks drop measurements rather than inventing them", () => {
  const scale = calibrateScale(A4);
  const p = person();
  delete p.hipL; delete p.hipR;
  const r = measureFromLandmarks(p, scale);
  assert.equal(r.measurements.inseam, undefined, "no hip landmarks -> no inseam");
  const empty = measureFromLandmarks({}, scale);
  assert.equal(Object.keys(empty.measurements).length, 0);
});

test("accuracy gate stays honestly ineligible without both shots", () => {
  const g1 = accuracyGate({});
  assert.equal(g1.chest.eligible, false);
  const g2 = accuracyGate({ front: { scaleOk: true }, side: { scaleOk: true } });
  assert.equal(g2.chest.eligible, false);
  assert.ok(g2.chest.reason.includes("pending"));
});

test("card digest is deterministic and countable", () => {
  const scale = calibrateScale(A4);
  const d = cardDigest(measureFromLandmarks(person(), scale));
  assert.equal(d.count, 4);
  assert.ok(d.lines[0].includes("mm ("));
});
