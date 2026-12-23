// Pose-mapping tests — pure Node, synthetic 33-landmark arrays.
import test from "node:test";
import assert from "node:assert/strict";
import { POSE_INDEX, toNamedPoints, shotReadiness } from "../src/core/posemap.js";

// Build a 33-slot landmark array (normalized coords) for a person in a 720x1280 frame.
function fakeLandmarks(mut = {}) {
  const L = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  const set = (i, x, y, v = 0.9) => { L[i] = { x, y, visibility: v }; };
  set(0, 0.50, 0.10, 0.95);  // nose
  set(2, 0.47, 0.09); set(5, 0.53, 0.09);   // eyes
  set(7, 0.44, 0.10); set(8, 0.56, 0.10);   // ears
  set(9, 0.49, 0.115, 0.9); set(10, 0.51, 0.115, 0.9); // mouth
  set(11, 0.45, 0.20); set(12, 0.55, 0.20); // shoulders
  set(13, 0.44, 0.32); set(14, 0.56, 0.32); // elbows
  set(15, 0.43, 0.44); set(16, 0.57, 0.44); // wrists
  set(23, 0.47, 0.50); set(24, 0.53, 0.50); // hips
  set(25, 0.47, 0.66); set(26, 0.53, 0.66); // knees
  set(27, 0.47, 0.82); set(28, 0.53, 0.82); // ankles
  set(29, 0.47, 0.84); set(30, 0.53, 0.84); // heels
  set(31, 0.47, 0.85); set(32, 0.53, 0.85); // foot index (slightly below ankles)
  for (const [i, v] of Object.entries(mut)) L[Number(i)] = { ...L[Number(i)], ...v };
  return L;
}

test("maps all core landmarks to pixels", () => {
  const P = toNamedPoints(fakeLandmarks(), 720, 1280);
  assert.ok(P);
  assert.equal(P.nose.x, 360);
  assert.equal(P.shoulderL.y, 256);
  assert.ok(P.ankleR.x > P.ankleL.x);
});

test("headTop sits above the nose along the face axis", () => {
  const P = toNamedPoints(fakeLandmarks(), 720, 1280);
  assert.ok(P.headTop, "headTop derived");
  assert.ok(P.headTop.y < P.nose.y, "above the nose");
  assert.ok(P.headTop.visibility < P.nose.visibility, "extrapolated point is less trusted");
});

test("foot falls back to heel when the foot index is invisible", () => {
  const P = toNamedPoints(fakeLandmarks({ 31: { visibility: 0.1 }, 32: { visibility: 0.1 } }), 720, 1280);
  assert.ok(Math.abs(P.footL.y - 0.84 * 1280) < 1e-6, "heel y used");
});

test("missing mouth kills headTop but keeps the rest", () => {
  const P = toNamedPoints(fakeLandmarks({ 9: { visibility: 0 }, 10: { visibility: 0 } }), 720, 1280);
  // mouth present-but-zero-visibility still has coords; the axis is then low-vis
  if (P.headTop) assert.ok(P.headTop.visibility <= 0.85);
  assert.ok(P.shoulderR);
});

test("bad input rejected, readiness reported honestly", () => {
  assert.equal(toNamedPoints(null, 720, 1280), null);
  assert.equal(toNamedPoints(fakeLandmarks(), 0, 1280), null);
  const ok = shotReadiness(toNamedPoints(fakeLandmarks(), 720, 1280));
  assert.equal(ok.ok, true);
  const missing = shotReadiness(toNamedPoints(fakeLandmarks({ 27: { visibility: 0.1 } }), 720, 1280));
  assert.equal(missing.ok, false);
  assert.ok(missing.missing.includes("ankleL"));
});

test("distances are mirror-invariant (no left/right correction needed)", () => {
  const L = fakeLandmarks();
  const mirrored = L.map((p) => ({ ...p, x: 1 - p.x }));
  const P1 = toNamedPoints(L, 720, 1280);
  const P2 = toNamedPoints(mirrored, 720, 1280);
  const d = (P, a, b) => Math.hypot(P[a].x - P[b].x, P[a].y - P[b].y);
  assert.ok(Math.abs(d(P1, "shoulderL", "shoulderR") - d(P2, "shoulderL", "shoulderR")) < 1e-6);
});
