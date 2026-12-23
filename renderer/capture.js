// Capture flow + BodyCard renderer. Two guided shots (front, side) with an A4
// sheet in frame: freeze frame -> tap the four sheet corners -> pose detect ->
// readiness gate -> accept. Sim mode uses a loaded photo instead of the camera.
// Honesty rules: every measurement shows a range + confidence; unreadable shots
// are refused with a reason; chest/waist stay gated until the silhouette source
// exists (`accuracyGate`).
'use strict';

const { calibrateScale, measureFromLandmarks, accuracyGate } = require('../src/core/measure.js');
const { toNamedPoints, shotReadiness } = require('../src/core/posemap.js');
const pose = require('./pose.js');

class CaptureFlow {
  // hooks: { onShotsReady(shots), getVitals() -> {breath, pulse, mode}, log(msg, isErr) }
  constructor(els, hooks) {
    this.els = els;
    this.hooks = hooks;
    this.shots = { front: null, side: null };
    this.kind = 'front';
    this.corners = [];
    this.frame = null;        // ImageBitmap/canvas currently displayed
    this.named = null;
    this.scale = null;
    this.poseReady = false;
    this.els.canvas.addEventListener('click', (e) => this.onCanvasClick(e));
    this.bindButtons();
  }

  bindButtons() {
    this.els.btnSnap.addEventListener('click', () => this.snapFromVideo());
    this.els.btnLoadPhoto.addEventListener('click', () => this.els.filePick.click());
    this.els.filePick.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) this.loadPhoto(f);
    });
    this.els.btnAccept.addEventListener('click', () => this.acceptShot());
    this.els.btnRetake.addEventListener('click', () => this.startShot(this.kind));
  }

  // ---- frame sources -------------------------------------------------------
  startShot(kind) {
    this.kind = kind;
    this.corners = [];
    this.named = null;
    this.scale = null;
    this.frame = null;
    this.setStatus('');
    this.els.title.textContent = kind === 'front' ? 'Front view' : 'Side view';
    this.els.instr.textContent = kind === 'front'
      ? 'Stand straight, facing the camera, feet visible. Hold an A4 sheet next to you (chest height). Then snap.'
      : 'Turn 90° so your side faces the camera, same position, sheet in frame. Then snap.';
    this.els.btnAccept.disabled = true;
    this.els.btnSnap.disabled = false;
    this.els.btnLoadPhoto.disabled = false;
    this.clearCanvas();
    this.setCornersHint(0);
    this.ensurePose();
    this.refreshCameraHint();
  }

  async ensurePose() {
    if (this.poseReady) return;
    this.poseReady = await pose.init('../assets/wasm', '../assets/pose_landmarker_lite.task');
    if (!this.poseReady) {
      this.setStatus('Pose engine unavailable — load a photo below and the card will use the manual path.', false);
    }
  }

  refreshCameraHint() {
    const live = this.hooks.isLive();
    this.els.btnSnap.disabled = !live;
    if (!live) this.setStatus('Simulator mode: no camera — use “Load a photo” with any standing photo to try the full flow.', false);
  }

  // Grab the current video frame into the display canvas.
  snapFromVideo() {
    const video = this.hooks.getVideo();
    if (!video || !video.videoWidth) { this.setStatus('No camera frame yet.', true); return; }
    const c = this.els.canvas;
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    this.afterFrame();
  }

  loadPhoto(file) {
    const img = new Image();
    img.onload = () => {
      const c = this.els.canvas;
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      this.afterFrame();
      this.setStatus('Photo loaded — tap the four corners of the A4 sheet (any order, going around).', false);
    };
    img.onerror = () => this.setStatus('Could not read that image.', true);
    img.src = URL.createObjectURL(file);
  }

  afterFrame() {
    this.frame = true;
    this.corners = [];
    this.setCornersHint(0);
    this.setStatus('Tap the four corners of the A4 sheet (any order, going around).', false);
    this.els.btnLoadPhoto.disabled = true;
  }

  clearCanvas() {
    const c = this.els.canvas;
    c.width = 960; c.height = 540;
    const g = c.getContext('2d');
    g.fillStyle = '#0e1422'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#7a8095'; g.font = '20px system-ui';
    g.fillText('Camera frame appears here after “Snap” — or load a photo.', 24, 48);
  }

  // ---- corner tapping + detection -----------------------------------------
  onCanvasClick(e) {
    if (!this.frame) return;
    const r = this.els.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * (this.els.canvas.width / r.width);
    const y = (e.clientY - r.top) * (this.els.canvas.height / r.height);
    if (this.corners.length >= 4) {
      // a fifth tap restarts the corner set (user noticed a mistake)
      this.corners = [];
    }
    this.corners.push({ x, y });
    this.drawOverlay();
    this.setCornersHint(this.corners.length);
    if (this.corners.length === 4) this.runDetection();
  }

  async runDetection() {
    this.scale = calibrateScale(this.corners);
    if (!this.scale.ok) {
      this.setStatus(`Sheet not usable: ${this.scale.reason}. Tap the four corners again.`, true);
      this.corners = [];
      this.drawOverlay();
      return;
    }
    this.setStatus(`Scale locked (${this.scale.confidence} confidence). Detecting pose…`, false);
    const lms = await pose.detect(this.els.canvas);
    this.drawOverlay();
    if (!lms) {
      this.setStatus('No person detected — full body in frame, good light, then retake.', true);
      this.els.btnAccept.disabled = true;
      return;
    }
    this.named = toNamedPoints(lms, this.els.canvas.width, this.els.canvas.height);
    const ready = shotReadiness(this.named);
    this.drawOverlay();
    if (!ready.ok) {
      this.setStatus(`Pose found but ${ready.missing.join(', ')} not visible — step back so your whole body fits, then retake.`, true);
      this.els.btnAccept.disabled = true;
      return;
    }
    const m = measureFromLandmarks(this.named, this.scale);
    const conf = m.ok ? (m.measurements.height ? m.measurements.height.confidence : 'low') : 'low';
    this.setStatus(`Pose OK — ${Object.keys(m.measurements || {}).length} measurements read (${conf} confidence). Accept or retake.`, false);
    this.els.btnAccept.disabled = false;
  }

  acceptShot() {
    this.shots[this.kind] = {
      scale: this.scale,
      named: this.named,
      measure: measureFromLandmarks(this.named, this.scale),
    };
    if (this.kind === 'front') {
      this.startShot('side');
    } else {
      this.setStatus('Both shots captured.', false);
      this.hooks.onShotsReady(this.shots);
    }
  }

  // ---- drawing -------------------------------------------------------------
  drawOverlay() {
    if (!this.frame) return;
    const c = this.els.canvas;
    const g = c.getContext('2d');
    // corner polygon
    if (this.corners.length) {
      g.strokeStyle = '#fbbf24'; g.lineWidth = 3; g.beginPath();
      this.corners.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      if (this.corners.length === 4) g.closePath();
      g.stroke();
      g.fillStyle = '#fbbf24';
      for (const p of this.corners) { g.beginPath(); g.arc(p.x, p.y, 6, 0, 7); g.fill(); }
    }
    // pose points
    if (this.named) {
      g.fillStyle = '#7dd3fc';
      for (const [name, p] of Object.entries(this.named)) {
        if (!p || (p.visibility ?? 1) < 0.35) continue;
        g.beginPath(); g.arc(p.x, p.y, 4, 0, 7); g.fill();
      }
      g.fillStyle = '#4ade80';
      if (this.named.headTop) { g.beginPath(); g.arc(this.named.headTop.x, this.named.headTop.y, 6, 0, 7); g.fill(); }
    }
  }

  setCornersHint(n) { this.els.corners.textContent = `Sheet corners: ${n}/4`; }
  setStatus(msg, isErr) {
    this.els.status.textContent = msg || '';
    this.els.status.className = 'hint' + (isErr ? ' err' : '');
  }
}

// ---------------------------------------------------------------------------
// BodyCard rendering + export.
function buildCardRows(shots) {
  const front = shots.front && shots.front.measure && shots.front.measure.ok ? shots.front.measure : null;
  const rows = [];
  if (front) {
    const order = ['height', 'shoulderWidth', 'armLength', 'inseam'];
    const labels = { height: 'Height', shoulderWidth: 'Shoulder width', armLength: 'Arm length', inseam: 'Inseam (approx.)' };
    for (const key of order) {
      const m = front.measurements[key];
      if (!m) continue;
      rows.push({ key, label: labels[key], mm: m.mm, low: m.low, high: m.high, confidence: m.confidence, basis: m.basis });
    }
  }
  const gate = accuracyGate({
    front: shots.front && shots.front.scale ? { scaleOk: shots.front.scale.ok } : null,
    side: shots.side && shots.side.scale ? { scaleOk: shots.side.scale.ok } : null,
  });
  rows.push({ key: 'chest', label: 'Chest', gated: gate.chest });
  rows.push({ key: 'waist', label: 'Waist', gated: gate.waist });
  return rows;
}

function renderCardSVG(rows, vitals, meta = {}) {
  const W = 880, rowH = 54, headH = 120, footH = 90;
  const H = headH + rows.length * rowH + footH;
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif">`;
  svg += `<rect width="100%" height="100%" rx="20" fill="#0b0f19"/>`;
  svg += `<text x="40" y="56" fill="#e8ecf7" font-size="30" font-weight="700">Stature — body card</text>`;
  svg += `<text x="40" y="88" fill="#7a8095" font-size="15">One camera session · measurements are ranges, not fake precision · ${esc(meta.when || '')}</text>`;
  let y = headH;
  for (const r of rows) {
    svg += `<line x1="40" y1="${y - 10}" x2="${W - 40}" y2="${y - 10}" stroke="#22304a" stroke-width="1"/>`;
    svg += `<text x="40" y="${y + 24}" fill="#e8ecf7" font-size="19">${esc(r.label)}</text>`;
    if (r.gated) {
      svg += `<text x="${W - 40}" y="${y + 24}" text-anchor="end" fill="#fbbf24" font-size="15">gated — ${esc(r.gated.reason)}</text>`;
    } else {
      const confColor = r.confidence === 'high' ? '#4ade80' : r.confidence === 'medium' ? '#7dd3fc' : '#fbbf24';
      svg += `<text x="${W - 40}" y="${y + 20}" text-anchor="end" fill="#e8ecf7" font-size="21" font-weight="600">${(r.mm / 10).toFixed(1)} cm <tspan fill="#7a8095" font-size="15">(${(r.low / 10).toFixed(1)}–${(r.high / 10).toFixed(1)})</tspan></text>`;
      svg += `<text x="${W - 40}" y="${y + 38}" text-anchor="end" fill="${confColor}" font-size="13">${esc(r.confidence)} confidence · ${esc(r.basis || '')}</text>`;
    }
    y += rowH;
  }
  svg += `<line x1="40" y1="${y - 10}" x2="${W - 40}" y2="${y - 10}" stroke="#22304a" stroke-width="1"/>`;
  svg += `<text x="40" y="${y + 22}" fill="#7dd3fc" font-size="17">Same session — ${esc(vitals || 'no live vitals')}</text>`;
  svg += `<text x="40" y="${H - 28}" fill="#7a8095" font-size="13">Stature is not a medical device — measurements are estimates for creative/reference use.</text>`;
  svg += `</svg>`;
  return svg;
}

function cardShareText(rows, vitals) {
  const lines = ['My Stature body card (one camera session):'];
  for (const r of rows) {
    if (r.gated) { lines.push(`- ${r.label}: pending (${r.gated.reason})`); continue; }
    lines.push(`- ${r.label}: ${(r.mm / 10).toFixed(1)} cm (${(r.low / 10).toFixed(1)}–${(r.high / 10).toFixed(1)}, ${r.confidence} confidence)`);
  }
  if (vitals) lines.push(`Vitals this session: ${vitals}`);
  lines.push('Ranges are estimates (not a medical device).');
  return lines.join('\n');
}

module.exports = { CaptureFlow, buildCardRows, renderCardSVG, cardShareText };
