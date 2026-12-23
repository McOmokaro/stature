// Pure mapping: MediaPipe pose landmarks [33] -> Stature's named points.
// No DOM, no WASM — fully unit-testable. Coordinates arrive normalized (0..1);
// this converts to pixels and derives the two points MediaPipe does not give:
// headTop (face-axis extrapolation) and footL/R (foot-index with heel fallback).
//
// Mirroring note: landmark names follow the SUBJECT's left/right. Measurements
// only use distances, which are mirror-invariant, so no correction is needed.

export const POSE_INDEX = {
  nose: 0,
  eyeL: 2, eyeR: 5,          // inner/outer eye points (2 = left eye outer)
  earL: 7, earR: 8,
  mouthL: 9, mouthR: 10,
  shoulderL: 11, shoulderR: 12,
  elbowL: 13, elbowR: 14,
  wristL: 15, wristR: 16,
  hipL: 23, hipR: 24,
  kneeL: 25, kneeR: 26,
  ankleL: 27, ankleR: 28,
  heelL: 29, heelR: 30,
  footL: 31, footR: 32,      // foot index (toe-ish); falls back to heel
};

function px(lm, w, h) {
  return { x: lm.x * w, y: lm.y * h, visibility: lm.visibility ?? 1 };
}

function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, visibility: Math.min(a.visibility, b.visibility) }; }

// Head height factor: with face pointing up, top-of-head sits ~1.1-1.3x the
// nose->mouth distance above the nose. We use 1.15 and let the measurement
// range absorb the anatomical spread (the height range is widened downstream).
const HEAD_FACTOR = 1.15;

export function toNamedPoints(landmarks, width, height) {
  if (!Array.isArray(landmarks) || landmarks.length < 33 || !width || !height) return null;
  const P = {};
  const put = (name, idx) => {
    const lm = landmarks[idx];
    if (lm && Number.isFinite(lm.x) && Number.isFinite(lm.y)) P[name] = px(lm, width, height);
  };
  for (const [name, idx] of Object.entries(POSE_INDEX)) put(name, idx);

  // headTop from the face axis (nose direction), only when the face survived
  if (P.nose && P.mouthL && P.mouthR) {
    const mouthMid = mid(P.mouthL, P.mouthR);
    const dx = P.nose.x - mouthMid.x, dy = P.nose.y - mouthMid.y;
    const len = Math.hypot(dx, dy) || 1;
    P.headTop = {
      x: P.nose.x + (dx / len) * len * HEAD_FACTOR,
      y: P.nose.y + (dy / len) * len * HEAD_FACTOR,
      // extrapolation is less trustworthy than a direct landmark
      visibility: Math.max(0, Math.min(P.nose.visibility, mouthMid.visibility) * 0.85),
    };
    if (P.headTop.y > P.nose.y) P.headTop.y = P.nose.y - 40; // face axis inverted: clamp conservatively
  }

  // feet: foot-index points when visible, else heels
  for (const side of ["L", "R"]) {
    const foot = P["foot" + side];
    const heel = P["heel" + side];
    if (foot && foot.visibility >= 0.5) continue;         // keep foot index
    if (heel) P["foot" + side] = heel;                    // fallback
    else if (foot && foot.visibility < 0.5) delete P["foot" + side]; // unusable
  }
  return P;
}

// Readiness check before a shot is accepted: the core chain must be plausible.
export function shotReadiness(named) {
  const required = ["headTop", "shoulderL", "shoulderR", "hipL", "hipR", "ankleL", "ankleR"];
  const missing = required.filter((n) => !named[n] || named[n].visibility < 0.35);
  return { ok: missing.length === 0, missing };
}
