# Breathwave Studio

**Play music with your breathing.** Your exhale is a synth note whose envelope follows your real
chest trace; your breathing rate sets the tempo; your pulse adds tremolo; a blink stamps a
percussive accent. Record 8-bar takes, layer loops, duet against a recorded breath — then export
the take (audio timeline + waveform image) as a keepable artifact.

Built with the Presage SmartSpectra SDK (`@smartspectra/node-sdk`): breathing, pulse, and blink
signals are measured live from your camera.

## Quick start

```bash
npm install
npm test          # core logic, no camera, no key
npm start         # launches the app
```

- **With a SmartSpectra API key**: put it in `.env` (see `.env.example`), press Start Camera,
  do the 15-second calibration, play.
- **Without a key**: the app offers Simulator mode (clearly labeled SIMULATED) so anyone can try
  the instrument — keyboard B simulates an exhale, P a pulse rise, K a blink.

## Status

| Component | State |
|---|---|
| Core signal math (pure, unit-tested) | ✅ |
| Consent gate + calibration + studio UI | ✅ skeleton |
| SmartSpectra SDK wiring (main + renderer) | ✅ skeleton (needs key to verify live) |
| Loop recording + artifact export | 🚧 in progress |
| Demo video | 🚧 owner records on laptop webcam |

## Privacy

Camera consent is requested before anything starts; frames are processed on-device by the
SmartSpectra SDK; nothing is stored, uploaded, or shared; SDK telemetry is disabled
(`enableTelemetry: false`); the key lives in `.env` only. See the Consent and Data Handling
section in the submission post. **Breathwave Studio is a musical instrument, not a medical
device** — it makes no health claims of any kind.
