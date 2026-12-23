// Simulator signal source — emits metric-shaped objects identical in shape to
// decodeMetrics() output, so the studio code path is the same for live and sim.
// Clearly labeled SIMULATED everywhere in the UI.
'use strict';

// options: {breathsPerMin, pulse, hz} — all soft defaults.
export class SimSource {
  constructor(opts = {}) {
    this.breathsPerMin = opts.breathsPerMin || 14;
    this.pulse = opts.pulse || 70;
    this.hz = opts.hz || 30;
    this.tUs = 0;
    this.t0 = null;
    this.keyHandlers = {};
    this.deepBreath = false;
    this.pulseKick = 0;
    this.blinkQueue = [];
    window.addEventListener('keydown', (e) => this._key(e, true));
    window.addEventListener('keyup', (e) => this._key(e, false));
  }

  _key(e, down) {
    const k = e.key.toLowerCase();
    if (k === 'b') this.deepBreath = down;
    if (k === 'p' && down) this.pulseKick = 30; // decays over ~6 s
    if (k === 'k' && down) this.blinkQueue.push(this._nowUs());
  }

  _nowUs() { return Date.now() * 1000; }

  // Returns one decoded-shaped metrics frame.
  next() {
    const now = this._nowUs();
    if (this.t0 === null) this.t0 = now;
    const tSec = (now - this.t0) / 1e6;
    const phase = 2 * Math.PI * (this.breathsPerMin / 60) * tSec;
    let depth = 0.5 + 0.5 * Math.sin(phase);
    if (this.deepBreath) depth = Math.min(1, depth + 0.35);
    const rate = this.breathsPerMin + (this.deepBreath ? -2 : 0);
    if (this.pulseKick > 0) this.pulseKick = Math.max(0, this.pulseKick - 0.05);
    const pulse = this.pulse + this.pulseKick + Math.sin(tSec * 0.7) * 1.5;
    const frame = {
      breathing: {
        upperTrace: [{ timestamp: now, value: depth }],
        rate: [{ timestamp: now, value: rate, confidence: 90 }],
      },
      cardio: {
        pulseRate: [{ timestamp: now, value: Math.round(pulse * 10) / 10, confidence: 90 }],
      },
      face: {},
    };
    if (this.blinkQueue.length) {
      frame.face.blinking = this.blinkQueue.map((t) => ({ timestamp: t, detected: true }));
      this.blinkQueue = [];
    }
    return frame;
  }
}
