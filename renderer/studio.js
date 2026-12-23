// Breathwave Studio — renderer. One code path for live SDK and simulator.
// Bundled by esbuild into dist/renderer.bundle.js (SDK + core + sim inlined).
'use strict';

// --- core (pure, shared with tests) ---
const signals = require('../src/core/signals.js');
const { Timeline, exportArtifact } = require('../src/core/engine.js');
const { encodeWav, renderTimelineToSamples } = require('../src/core/wav.js');
const { CaptureFlow, buildCardRows, renderCardSVG, cardShareText } = require('./capture.js');

// --- simulator (same metric shape as decodeMetrics output) ---
const { SimSource } = require('./sim.js');

// --- SmartSpectra renderer SDK (optional at bundle time; present after npm install) ---
let Spectra = null;
try { Spectra = require('@smartspectra/node-sdk/renderer'); } catch (err) { /* sim-only dev */ }
let decodeMetrics = null;
try { ({ decodeMetrics } = require('@smartspectra/node-sdk/messages')); } catch (err) { /* sim-only */ }

// --- DOM ---
const $ = (id) => document.getElementById(id);
const els = {
  consent: $('screen-consent'), cal: $('screen-cal'), studio: $('screen-studio'),
  capture: $('screen-capture'), card: $('screen-card'),
  c1: $('c1'), c2: $('c2'), c3: $('c3'),
  btnLive: $('btn-live'), btnSim: $('btn-sim'), consentHint: $('consent-hint'),
  calBar: $('cal-bar'), calHint: $('cal-hint'), btnCalDone: $('btn-cal-done'),
  badge: $('mode-badge'), badge2: $('mode-badge2'),
  status: $('spectra-status'), hint: $('spectra-hint'), btnStopCam: $('btn-stop-cam'),
  canvas: $('trace'), preview: $('preview'),
  rBr: $('r-br'), rBpm: $('r-bpm'), rTrem: $('r-trem'), rTempo: $('r-tempo'), rNote: $('r-note'),
  btnRecord: $('btn-record'), btnExport: $('btn-export'), btnResetTake: $('btn-reset-take'),
  // capture + card
  capTitle: $('cap-title'), capMode: $('cap-mode'), capInstr: $('cap-instr'),
  capCanvas: $('cap-canvas'), capStatus: $('cap-status'), capCorners: $('cap-corners'),
  btnSnap: $('btn-snap'), btnLoadPhoto: $('btn-load-photo'), filePick: $('file-pick'),
  btnAccept: $('btn-accept'), btnRetake: $('btn-retake'),
  cardMode: $('card-mode'), cardRows: $('card-rows').querySelector('tbody'), cardVitals: $('card-vitals'),
  btnShare: $('btn-share'), btnPlay: $('btn-play'), btnRescan: $('btn-rescan'),
};
const ctx2d = els.canvas.getContext('2d');

// --- state ---
const S = {
  mode: null,            // 'live' | 'sim'
  sdk: null,             // renderer SDK instance (live)
  sim: null,             // SimSource instance (sim)
  stream: null,
  // buffers (raw SDK-shaped measurements)
  trace: [],             // {tsUs, v}
  rate: [],              // {tsUs, v}
  pulse: [],             // {tsUs, v}
  blinkTs: [],           // us timestamps of detected===true
  // calibration
  cal: null,             // signals.calibrate result
  pulseBaseline: null,
  calStart: null,
  // studio
  audio: null,           // {ac, osc, gain, filter, lfo, lfoGain, tremDepth}
  noteOn: false,
  currentMidi: null,
  smoothRate: 14,
  recording: false,
  timeline: null,
  takeT0: null,
  lastAccentTs: 0,
  processedBlinkCount: 0,
  envHistory: [],        // for canvas
};

// ---------- screens ----------
function show(name) {
  for (const s of ['consent', 'cal', 'capture', 'card', 'studio']) els[s].classList.toggle('active', s === name);
}
function setBadge(mode) {
  const cls = mode === 'live' ? 'badge live' : 'badge sim';
  const txt = mode === 'live' ? 'LIVE' : 'SIM';
  els.badge.className = cls; els.badge.textContent = txt;
  els.badge2.className = cls; els.badge2.textContent = txt;
  if (els.capMode) { els.capMode.className = cls; els.capMode.textContent = txt; }
  if (els.cardMode) { els.cardMode.className = cls; els.cardMode.textContent = txt; }
}

// ---------- consent ----------
function consentReady() { els.btnLive.disabled = !(els.c1.checked && els.c2.checked && els.c3.checked); }
els.c1.addEventListener('change', consentReady);
els.c2.addEventListener('change', consentReady);
els.c3.addEventListener('change', consentReady);

const ENV = (typeof window !== 'undefined' && window.__BREATHWAVE_ENV__) || { sdkAvailable: false, hasKey: false, key: '' };

els.btnSim.addEventListener('click', () => startWith('sim'));
els.btnLive.addEventListener('click', () => {
  if (!Spectra) { els.consentHint.textContent = 'SDK not installed in this build — Simulator mode only.'; return; }
  if (!ENV.hasKey) { els.consentHint.textContent = 'No SMARTSPECTRA_API_KEY in the environment — Simulator mode only.'; return; }
  startWith('live');
});

// ---------- SDK / sim construction ----------
function requestedMetrics() {
  return [
    ...Spectra.breathingMetrics,
    ...Spectra.cardioMetrics,
    ...Spectra.faceMetrics,
  ];
}

function startWith(mode) {
  S.mode = mode;
  setBadge(mode);
  if (mode === 'live') {
    S.sdk = new Spectra.SmartSpectraSDK({
      apiKey: ENV.key,
      requestedMetrics: requestedMetrics(),
      enableAccumulatedOutput: false,
      // Aggregate SDK telemetry opt-out. The SDK default is ON; the consent
      // copy and the privacy disclosure state it is switched off in this
      // build — this line is what keeps those sentences true.
      enableTelemetry: false,
    });
    S.sdk.on('processingStatus', (status) => {
      const names = Object.fromEntries(Object.entries(Spectra.ProcessingStatus).map(([k, v]) => [v, k.replace(/^k/, '')]));
      els.status.textContent = `SDK: ${names[status] || status}`;
    });
    S.sdk.on('validationStatus', (code, ts, hint) => {
      const names = Object.fromEntries(Object.entries(Spectra.ValidationCode).map(([k, v]) => [v, k.replace(/^k/, '')]));
      els.hint.className = 'hint' + (code === Spectra.ValidationCode.kOk ? '' : ' err');
      els.hint.textContent = `${names[code] || code}${hint ? ' — ' + hint : ''}`;
    });
    S.sdk.on('error', (code, message, retryable) => {
      els.hint.className = 'hint err';
      els.hint.textContent = `SDK error ${code}: ${message}${retryable ? ' (retryable)' : ''}`;
    });
    S.sdk.on('streamAvailable', (stream) => {
      S.stream = stream;
      els.preview.srcObject = stream; // kept off-screen; SDK owns the lifecycle
      els.preview.play().catch(() => {});
    });
    S.sdk.on('metrics', (buf) => {
      try {
        const m = decodeMetrics(buf);
        if (m && !Buffer.isBuffer(m)) ingestMetrics(m);
      } catch (e) { /* malformed packet: skip */ }
    });
    S.sdk.start().catch((err) => {
      els.hint.className = 'hint err';
      els.hint.textContent = `Start failed: ${err.message || err}`;
    });
  } else {
    S.sim = new SimSource({});
    els.status.textContent = 'SIMULATED signals — no camera, no SDK';
  }
  beginCalibration();
}

function stopEverything() {
  try { if (S.sdk) { S.sdk.stop(); S.sdk.destroy(); } } catch (e) { /* already down */ }
  S.sdk = null; S.sim = null;
  if (S.stream) { for (const t of S.stream.getTracks()) t.stop(); }
  S.stream = null; els.preview.srcObject = null;
  if (S.audio) { try { S.audio.ac.close(); } catch (e) {} S.audio = null; }
  S.noteOn = false;
}

els.btnStopCam.addEventListener('click', () => {
  stopEverything();
  els.btnRecord.textContent = 'Record take';
  S.recording = false;
  show('consent');
});

// ---------- calibration ----------
function beginCalibration() {
  show('cal');
  S.calStart = performance.now();
  S.trace = []; S.rate = []; S.pulse = []; S.blinkTs = [];
  els.btnCalDone.disabled = true;
  els.calHint.textContent = 'Collecting… breathe normally.';
  tickCalibration();
}

function ingestMetrics(m) {
  const t = m.breathing && m.breathing.upperTrace;
  if (t && t.length) {
    const last = t[t.length - 1];
    S.trace.push({ tsUs: tsNum(last.timestamp), v: last.value });
    if (S.trace.length > 1200) S.trace.shift();
  }
  const r = m.breathing && m.breathing.rate;
  if (r && r.length) {
    const last = r[r.length - 1];
    S.rate.push({ tsUs: tsNum(last.timestamp), v: last.value });
    if (S.rate.length > 300) S.rate.shift();
  }
  const p = m.cardio && m.cardio.pulseRate;
  if (p && p.length) {
    const last = p[p.length - 1];
    S.pulse.push({ tsUs: tsNum(last.timestamp), v: last.value });
    if (S.pulse.length > 300) S.pulse.shift();
  }
  const b = m.face && m.face.blinking;
  if (b && b.length) {
    for (const d of b) if (d.detected) S.blinkTs.push(tsNum(d.timestamp));
    if (S.blinkTs.length > 200) S.blinkTs.splice(0, S.blinkTs.length - 200);
  }
}

function tsNum(ts) {
  if (ts == null) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'bigint') return Number(ts);
  if (typeof ts.toNumber === 'function') return ts.toNumber();
  return Number(ts);
}

function pumpSim() {
  if (S.mode !== 'sim' || !S.sim) return;
  ingestMetrics(S.sim.next());
}

function tickCalibration() {
  pumpSim();
  const elapsed = performance.now() - S.calStart;
  const pct = Math.min(100, (elapsed / 15000) * 100);
  els.calBar.style.width = pct + '%';
  if (elapsed < 15000) { requestAnimationFrame(tickCalibration); return; }
  // finalize
  S.cal = signals.calibrate(S.trace.map((s) => s.v));
  const pulseVals = S.pulse.map((s) => s.v).sort((a, b) => a - b);
  S.pulseBaseline = pulseVals.length ? pulseVals[Math.floor(pulseVals.length / 2)] : null;
  if (!S.cal.ok) {
    els.calHint.textContent = 'Calibration failed (no usable breath signal). Returning to consent — try again with better lighting.';
    setTimeout(() => { stopEverything(); show('consent'); }, 2500);
    return;
  }
  els.calHint.textContent = `Calibrated: personal range ${S.cal.range.toFixed(2)}, resting pulse ${S.pulseBaseline ?? '—'}.`;
  els.btnCalDone.disabled = false;
}

els.btnCalDone.addEventListener('click', () => { show('capture'); capture.startShot('front'); });

// ---------- capture + body card ----------
let capture = null;
let cardState = null;

function latestVitalsText() {
  const lastPulse = S.pulse.length ? S.pulse[S.pulse.length - 1].v : null;
  const rate = S.smoothRate ? S.smoothRate.toFixed(1) : null;
  const parts = [];
  if (rate) parts.push(`breathing ≈ ${rate} br/min`);
  if (lastPulse != null) parts.push(`pulse ≈ ${lastPulse.toFixed(0)} bpm`);
  return parts.length ? parts.join(' · ') : null;
}

function showCard(shots) {
  const vitalsText = latestVitalsText();
  const rows = buildCardRows(shots);
  cardState = { rows, vitalsText, shots };
  els.cardRows.textContent = '';
  for (const r of rows) {
    const tr = document.createElement('tr');
    const td1 = document.createElement('td');
    td1.textContent = r.label;
    td1.style.color = 'var(--dim)'; td1.style.padding = '8px 10px';
    tr.appendChild(td1);
    const td2 = document.createElement('td');
    const td3 = document.createElement('td');
    if (r.gated) {
      td2.colSpan = 2;
      td2.textContent = `pending — ${r.gated.reason}`;
      td2.style.color = 'var(--gold)';
    } else {
      const b = document.createElement('b');
      b.textContent = `${(r.mm / 10).toFixed(1)} cm `;
      td2.appendChild(b);
      const rng = document.createElement('span');
      rng.textContent = `(${(r.low / 10).toFixed(1)}–${(r.high / 10).toFixed(1)})`;
      rng.style.color = 'var(--dim)';
      td2.appendChild(rng);
      td3.textContent = `${r.confidence} · ${r.basis || ''}`;
      td3.style.color = r.confidence === 'high' ? 'var(--ok)' : r.confidence === 'medium' ? 'var(--acc)' : 'var(--gold)';
      td3.style.fontSize = '12px';
    }
    td2.style.padding = '8px 10px'; td3.style.padding = '8px 10px';
    tr.appendChild(td2); tr.appendChild(td3);
    els.cardRows.appendChild(tr);
  }
  els.cardVitals.textContent = vitalsText ? `Same session — ${vitalsText}` : 'No live vitals captured yet.';
  show('card');
}

els.btnShare.addEventListener('click', async () => {
  if (!cardState) return;
  const text = cardShareText(cardState.rows, cardState.vitalsText);
  try {
    await navigator.clipboard.writeText(text);
    els.cardVitals.textContent = 'Card copied to clipboard. ' + (cardState.vitalsText ? `Same session — ${cardState.vitalsText}` : '');
  } catch (e) { /* clipboard blocked: downloads still carry the card */ }
  const svg = renderCardSVG(cardState.rows, cardState.vitalsText, { when: '' });
  downloadBlob('stature-card.svg', new Blob([svg], { type: 'image/svg+xml' }));
  downloadBlob('stature-card.json', new Blob([JSON.stringify({
    card: cardState.rows.map((r) => (r.gated ? { key: r.key, label: r.label, gated: r.gated } : r)),
    vitals: cardState.vitalsText,
  }, null, 2)], { type: 'application/json' }));
});

els.btnPlay.addEventListener('click', () => { enterStudio(); });
els.btnRescan.addEventListener('click', () => {
  capture.shots = { front: null, side: null };
  show('capture');
  capture.startShot('front');
});

// One capture controller for the session (created after all els exist).
capture = new CaptureFlow(
  { canvas: els.capCanvas, title: els.capTitle, instr: els.capInstr, status: els.capStatus,
    corners: els.capCorners, btnSnap: els.btnSnap, btnLoadPhoto: els.btnLoadPhoto,
    filePick: els.filePick, btnAccept: els.btnAccept, btnRetake: els.btnRetake },
  {
    isLive: () => S.mode === 'live',
    getVideo: () => els.preview,
    onShotsReady: (shots) => showCard(shots),
    log: () => {},
  },
);

// ---------- audio ----------
function ensureAudio() {
  if (S.audio) return S.audio;
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 1200;
  const gain = ac.createGain(); gain.gain.value = 0;
  const trem = ac.createGain(); trem.gain.value = 1;
  const lfo = ac.createOscillator(); lfo.frequency.value = 5;
  const lfoGain = ac.createGain(); lfoGain.gain.value = 0; // tremolo depth
  lfo.connect(lfoGain); lfoGain.connect(trem.gain);
  osc.connect(filter); filter.connect(gain); gain.connect(trem); trem.connect(ac.destination);
  osc.start(); lfo.start();
  S.audio = { ac, osc, filter, gain, lfo, lfoGain, trem };
  return S.audio;
}

function noteOn(midi, velocity) {
  const a = ensureAudio();
  if (a.ac.state === 'suspended') a.ac.resume();
  const hz = signals.midiToHz(midi);
  a.osc.frequency.setTargetAtTime(hz, a.ac.currentTime, 0.02);
  a.gain.gain.setTargetAtTime(0.12 * velocity, a.ac.currentTime, 0.05);
  S.noteOn = true; S.currentMidi = midi;
  els.rNote.textContent = midiName(midi);
  if (S.recording) S.timeline.noteOn(takeMs(), midi, velocity);
}

function noteOff() {
  if (!S.audio || !S.noteOn) return;
  const a = S.audio;
  a.gain.gain.setTargetAtTime(0, a.ac.currentTime, 0.12);
  S.noteOn = false;
  if (S.recording && S.currentMidi != null) S.timeline.noteOff(takeMs(), S.currentMidi);
}

function accent(velocity) {
  const a = ensureAudio();
  const blip = acBlip(a, velocity);
  if (S.recording) S.timeline.accent(takeMs(), velocity);
  return blip;
}

function acBlip(a, velocity) {
  const o = a.ac.createOscillator(); o.type = 'square'; o.frequency.value = 2200;
  const g = a.ac.createGain(); g.gain.value = 0.0001;
  o.connect(g); g.connect(a.ac.destination);
  const t = a.ac.currentTime;
  g.gain.setValueAtTime(0.06 * velocity, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.start(t); o.stop(t + 0.06);
}

function midiName(midi) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return names[midi % 12] + (Math.floor(midi / 12) - 1);
}

// ---------- studio loop ----------
function enterStudio() {
  show('studio');
  ensureAudio();
  S.timeline = new Timeline();
  requestAnimationFrame(loop);
}

function takeMs() { return Math.round(performance.now() - S.takeT0); }

let lastLoop = 0;
function loop(now) {
  pumpSim();
  const dt = now - lastLoop; lastLoop = now;
  if (S.cal && S.cal.ok) studioStep(dt);
  drawTrace();
  requestAnimationFrame(loop);
}

function studioStep(dtMs) {
  // envelope over the recent window
  const winMs = 6000;
  const cutoff = (S.trace.length ? S.trace[S.trace.length - 1].tsUs : 0) - winMs * 1000;
  const recent = S.trace.filter((s) => s.tsUs >= cutoff).map((s) => s.v);
  const envSeries = signals.exhaleEnvelope(recent, S.cal);
  const env = envSeries.length ? envSeries[envSeries.length - 1] : 0;
  S.envHistory.push(env); if (S.envHistory.length > 300) S.envHistory.shift();

  // note trigger with hysteresis
  if (!S.noteOn && env > 0.55) {
    const { midi, velocity } = signals.envelopeToNote(env);
    noteOn(midi, velocity);
    S.takeT0 = S.takeT0 || performance.now();
    if (S.recording) S.timeline.tempo(takeMs(), Math.round(tempoBpm()));
  } else if (S.noteOn && env < 0.2) {
    noteOff();
  }

  // tempo from breathing rate (smoothed)
  const lastRate = S.rate.length ? S.rate[S.rate.length - 1].v : null;
  if (lastRate != null) S.smoothRate = S.smoothRate * 0.95 + lastRate * 0.05;
  const { bpm } = signals.rateToTempo(S.smoothRate);
  els.rBr.textContent = S.smoothRate.toFixed(1);
  els.rTempo.textContent = bpm + ' bpm';

  // tremolo depth from pulse rise over personal baseline
  const lastPulse = S.pulse.length ? S.pulse[S.pulse.length - 1].v : null;
  const depth = signals.pulseToTremolo(lastPulse, S.pulseBaseline ?? lastPulse);
  els.rBpm.textContent = lastPulse != null ? lastPulse.toFixed(0) : '—';
  els.rTrem.textContent = (depth * 100).toFixed(0) + '%';
  if (S.audio) {
    S.audio.lfoGain.gain.setTargetAtTime(0.5 * depth, S.audio.ac.currentTime, 0.2);
    S.audio.lfo.frequency.setTargetAtTime(4 + depth * 4, S.audio.ac.currentTime, 0.2);
  }

  // blink accents (debounced)
  const newBlinks = S.blinkTs.slice(S.processedBlinkCount);
  if (newBlinks.length) {
    S.processedBlinkCount = S.blinkTs.length;
    const accents = signals.blinksToAccents(newBlinks.map((us) => us / 1000));
    for (const a of accents) accent(0.8);
  }

  // lull = visible rest (note already decays via envelope fall)
  const lull = signals.detectLull(envSeries.length >= 20 ? envSeries : new Array(20).fill(0));
  els.hint.className = 'hint';
  els.hint.textContent = S.mode === 'sim'
    ? (lull.inLull ? 'SIM — lull (your still moment): natural rest in the bar' : 'SIM — exhale to play, stillness to rest')
    : (lull.inLull ? 'Lull (your still moment): natural rest in the bar' : 'Exhale to play, stillness to rest');
}

function tempoBpm() { return signals.rateToTempo(S.smoothRate).bpm; }

// ---------- canvas ----------
function drawTrace() {
  const W = els.canvas.width, H = els.canvas.height;
  ctx2d.fillStyle = '#0e1422'; ctx2d.fillRect(0, 0, W, H);
  // breath trace
  const n = S.trace.length;
  if (n > 1) {
    const cal = S.cal || { ok: false };
    ctx2d.strokeStyle = '#7dd3fc'; ctx2d.lineWidth = 2; ctx2d.beginPath();
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * W;
      const v = cal.ok ? Math.min(1, Math.max(0, (S.trace[i].v - cal.min) / cal.range)) : 0.5;
      const y = H - v * H;
      if (i === 0) ctx2d.moveTo(x, y); else ctx2d.lineTo(x, y);
    }
    ctx2d.stroke();
  }
  // envelope history band
  ctx2d.strokeStyle = '#fbbf24'; ctx2d.lineWidth = 1.5; ctx2d.beginPath();
  for (let i = 0; i < S.envHistory.length; i++) {
    const x = (i / 300) * W;
    const y = H - S.envHistory[i] * H;
    if (i === 0) ctx2d.moveTo(x, y); else ctx2d.lineTo(x, y);
  }
  ctx2d.stroke();
}

// ---------- recording / export ----------
els.btnRecord.addEventListener('click', () => {
  if (!S.recording) {
    S.recording = true;
    S.timeline = new Timeline();
    S.takeT0 = performance.now();
    S.processedBlinkCount = S.blinkTs.length; // don't dump old blinks into the take
    els.btnRecord.textContent = 'Stop recording';
    els.btnExport.disabled = true;
  } else {
    S.recording = false;
    noteOff();
    els.btnRecord.textContent = 'Record take';
    els.btnExport.disabled = S.timeline.summary().noteOns === 0;
  }
});

els.btnExport.addEventListener('click', () => {
  const art = exportArtifact(S.timeline, {
    mode: S.mode,
    breathsPerMin: Number(S.smoothRate.toFixed(1)),
    pulseBaseline: S.pulseBaseline,
    exportedAt: new Date().toISOString(),
  });
  downloadBlob('breathwave-take.json',
    new Blob([JSON.stringify(art, null, 2)], { type: 'application/json' }));
  downloadBlob('breathwave-take.svg', new Blob([art.svg], { type: 'image/svg+xml' }));
  // Listenable take: render the same note timeline to audio (deterministic
  // additive synthesis of note pitches/velocities — no mic, no recorder).
  const samples = renderTimelineToSamples(S.timeline, 22050);
  const wav = encodeWav(samples, 22050);
  downloadBlob('breathwave-take.wav', new Blob([wav], { type: 'audio/wav' }));
});

els.btnResetTake.addEventListener('click', () => {
  S.timeline = new Timeline(); S.takeT0 = null;
  els.btnExport.disabled = true;
});

function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

show('consent');
console.log('[stature] ui ready'); // smoke-test marker (headless probes grep for this)
