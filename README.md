# Stature

**One camera session → a body-measurement card + live pulse and breathing.**

Stature reads your body from two guided shots (front + side, A4 sheet in frame as the scale
reference) and turns them into a measurement card — height, shoulder, arm, inseam, and — once it
passes the accuracy gate — chest and waist. Every number is a range with a confidence chip,
never fake precision. In the same session it reads your live pulse and breathing rate with the
Presage SmartSpectra SDK. One primary action: share the card.

Built for the DEV Presage SmartSpectra challenge (December 2026).

## ▶ Demo

**[Watch the full walkthrough (mp4, 1 min)](assets/demo.mp4)** — or the loop inline:

![stature — consent, capture, BodyCard](assets/gif-demo.gif)

## Status (Dec 23)

| Component | State |
|---|---|
| SmartSpectra SDK wiring (main + renderer; live + clearly-labeled Simulator) | ✅ |
| Consent gate + on-device processing disclosure, SDK telemetry switched off | ✅ |
| Core signal math (pure, unit-tested offline) | ✅ 22/22 |
| Guided capture screen (front/side, A4 reference, pose landmarks, manual corners) | ✅ |
| BodyCard result screen (measurements + vitals, share/export) | ✅ |
| Demo video + submission post | ✅ demo video: [`assets/demo.mp4`](assets/demo.mp4) · submission post links here |

The app flow: consent → vitals calibration → guided two-shot capture → BodyCard (share/export).
The Breathwave Studio chassis it grew from stays reachable from the card ("Play your session").

## Quick start

```bash
npm install
npm test          # core logic, no camera, no API key
npm start         # launches the app
```

- **With a SmartSpectra API key**: put it in `.env` (see `.env.example`; loaded by the app at
  startup, git-ignored), press Start Camera, run the 15-second calibration.
- **Without a key**: the app offers Simulator mode (clearly labeled SIMULATED) so every screen
  can be tried without a camera — nothing leaves your machine either way.

## Privacy

Camera consent is requested before anything starts; frames are processed on-device by the
SmartSpectra SDK; nothing is stored, uploaded, or shared; aggregate SDK telemetry is switched
off in this build (`enableTelemetry: false`); the API key lives in `.env` only. See the Consent
and Data Handling section in the submission post.

**Stature is not a medical device** — it makes no health claims, and weight is only ever
self-reported or shown as a range.

## License

MIT — see [LICENSE](LICENSE).
