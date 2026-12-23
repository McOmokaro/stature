// Pure measurement math for Stature — no DOM, no camera, no SDK. Unit-testable.
// Inputs come from upstream adapters: A4 sheet corners tapped in the frame, and
// body landmarks (MediaPipe pose indices mapped to names by the renderer).
// Everything returns honest ranges with confidence — never fake precision.

const A4_LONG_MM = 297;
const A4_SHORT_MM = 210;

function dist(a, b) { const dx = a.x - b.x, dy = a.y - b.y; return Math.hypot(dx, dy); }
function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

// ---------------------------------------------------------------------------
// Scale from the A4 reference sheet. corners: [{x,y} x4] in image pixels,
// ordered around the sheet (clockwise from any corner). Uses the LONG edge
// (297 mm) vs its pixel length; confidence from two conditions: (1) the two
// long edges agree in length, (2) the sheet is reasonably large in frame.
export function calibrateScale(corners) {
  if (!Array.isArray(corners) || corners.length !== 4) {
    return { ok: false, reason: "need the four sheet corners" };
  }
  for (const c of corners) {
    if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) {
      return { ok: false, reason: "corner has no coordinates" };
    }
  }
  const edges = [dist(corners[0], corners[1]), dist(corners[1], corners[2]),
                 dist(corners[2], corners[3]), dist(corners[3], corners[0])];
  const longEdge = Math.max(edges[0], edges[2]);
  const shortEdge = Math.max(edges[1], edges[3]);
  if (longEdge < 40) return { ok: false, reason: "sheet too small in frame — move closer" };
  const mmPerPx = A4_LONG_MM / longEdge;
  // consistency: the sheet's aspect should be near 210:297
  const aspect = shortEdge / longEdge;
  const aspectErr = Math.abs(aspect - A4_SHORT_MM / A4_LONG_MM) / (A4_SHORT_MM / A4_LONG_MM);
  const edgeErr = Math.abs(edges[0] - edges[2]) / longEdge;
  const confidence = edgeErr < 0.06 && aspectErr < 0.18 ? "high"
                   : edgeErr < 0.12 && aspectErr < 0.30 ? "medium" : "low";
  return { ok: true, mmPerPx, confidence,
           notes: confidence === "low" ? "corners look off — re-tap to improve scale" : "" };
}

// ---------------------------------------------------------------------------
// Landmark measurements. `pts` is a named map, any subset present:
// headTop, neck, shoulderL/R, elbowL/R, wristL/R, hipL/R, kneeL/R, ankleL/R,
// footL/R (toe/heel midpoints). Each point {x, y, visibility? (0..1)}.
// `scale` from calibrateScale. Returns one entry per measurement that the
// landmarks support: { mm, low, high, confidence, basis }.
export function measureFromLandmarks(pts, scale, opts = {}) {
  if (!scale || !scale.ok) return { ok: false, reason: "no scale" };
  const S = scale.mmPerPx;
  const MINVIS = opts.minVisibility ?? 0.5;

  const vis = (...names) => {
    let v = 1;
    for (const n of names) {
      if (!pts[n]) return 0;
      if (Number.isFinite(pts[n].visibility)) v = Math.min(v, pts[n].visibility);
    }
    return v;
  };
  const confidenceOf = (base, ...names) => {
    if (vis(...names) === 0) return null;
    const v = vis(...names);
    let conf = v >= 0.75 ? "high" : v >= 0.5 ? "medium" : "low";
    if (scale.confidence === "low") conf = conf === "high" ? "medium" : "low";
    else if (scale.confidence === "medium" && conf === "high") conf = "medium";
    if (v < MINVIS) conf = "low";
    return conf === base.ignore ? null : conf;
  };
  const range = (mm, pct, conf) => {
    const widen = conf === "high" ? 1 : conf === "medium" ? 1.6 : 2.4;
    const r = mm * pct * widen;
    return { mm: Math.round(mm), low: Math.round(mm - r), high: Math.round(mm + r), confidence: conf };
  };

  const out = { ok: true, measurements: {} };

  // Height: headTop -> midpoint of ankles, plus a floor allowance. If foot
  // points exist, measure to the floor (min foot y) instead. Allowance is a
  // *widened range*, not fake precision.
  const ankleMid = pts.ankleL && pts.ankleR ? mid(pts.ankleL, pts.ankleR) : pts.ankleL || pts.ankleR;
  if (pts.headTop && ankleMid) {
    const conf = confidenceOf("x", "headTop", pts.ankleL ? "ankleL" : "ankleR");
    if (conf) {
      let mm = dist(pts.headTop, ankleMid) * S * (pts.footL || pts.footR ? 1.0 : 1.05);
      out.measurements.height = range(mm, 0.03, conf);
      out.measurements.height.basis = pts.footL || pts.footR ? "head to feet" : "head to ankles + allowance";
    }
  }

  // Shoulder width.
  if (pts.shoulderL && pts.shoulderR) {
    const conf = confidenceOf("x", "shoulderL", "shoulderR");
    if (conf) {
      out.measurements.shoulderWidth = range(dist(pts.shoulderL, pts.shoulderR) * S, 0.04, conf);
      out.measurements.shoulderWidth.basis = "shoulder to shoulder";
    }
  }

  // Arm length (wrist to shoulder, per side, averaged when both exist).
  const arms = [];
  for (const side of ["L", "R"]) {
    if (pts["shoulder" + side] && pts["wrist" + side]) {
      const conf = confidenceOf("x", "shoulder" + side, "wrist" + side);
      if (conf) arms.push({ mm: dist(pts["shoulder" + side], pts["wrist" + side]) * S, conf });
    }
  }
  if (arms.length) {
    const mm = arms.reduce((a, x) => a + x.mm, 0) / arms.length;
    const conf = arms.map((a) => a.conf).sort()[0];
    out.measurements.armLength = range(mm, 0.05, conf);
    out.measurements.armLength.basis = arms.length === 2 ? "both arms averaged" : "one arm";
  }

  // Inseam ≈ hip mid to ankle mid (inner-leg approximation, honest note).
  const hipMid = pts.hipL && pts.hipR ? mid(pts.hipL, pts.hipR) : null;
  if (hipMid && ankleMid) {
    const conf = confidenceOf("x", "hipL", "hipR", "ankleL", "ankleR");
    if (conf) {
      out.measurements.inseam = range(dist(hipMid, ankleMid) * S * 0.98, 0.05, conf);
      out.measurements.inseam.basis = "hip to ankle (inner-leg approximation)";
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Accuracy gate for chest + waist. Requires BOTH a front and a side shot, each
// with its own scale, and a silhouette-width source (segmentation) which does
// not exist in v1. Honest by construction: ineligible until that source lands.
export function accuracyGate(shots) {
  const front = shots && shots.front, side = shots && shots.side;
  const haveBoth = !!(front && front.scaleOk && side && side.scaleOk);
  return {
    chest: { eligible: false, reason: haveBoth
      ? "silhouette width source not wired yet (v2 item) — range pending"
      : "needs both front and side shots with scale" },
    waist: { eligible: false, reason: haveBoth
      ? "silhouette width source not wired yet (v2 item) — range pending"
      : "needs both front and side shots with scale" },
  };
}

// Deterministic card digest for tests + share text.
export function cardDigest(measure) {
  if (!measure || !measure.ok) return { count: 0, lines: [] };
  const lines = Object.entries(measure.measurements).map(([k, m]) =>
    `${k}: ${m.mm} mm (${m.low}–${m.high}, ${m.confidence})`);
  return { count: lines.length, lines };
}
