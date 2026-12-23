# Stature desktop UI — Capture + BodyCard (renderer screens)

Built at the chassis window size **1280 × 880**, vanilla HTML/CSS/JS, CSP-safe
(`script-src 'self'`, no inline script, no external fonts/images, no eval).
Source of truth: `~/stature-design/desktop/`. Drop-in copy: `~/breathwave/renderer/stature/`.

Files:

| File | What |
|---|---|
| `desktop.html` | Both screens: `#screen-capture`, `#screen-card` (plus the viewport + CSP) |
| `stature.css` | Tokens + layouts, same palette/type as the phone mock |
| `stature.js` | Screen router, variants, countdown, `window.StatureUI` API + events |
| `shot-capture.png` · `shot-card-basic.png` · `shot-card-fit.png` | 1280×880 stills |

Try it: open `desktop.html#capture`, `#card-basic`, `#card-fit` in a browser.

## What the screens do

**Capture** — dark camera stage (816 × ~778) with corner brackets, dashed silhouette guide,
A4-on-floor chip, auto-height marker, privacy pill, LIVE/SIM badge. Right panel: step of 2,
headline, lead, checklist, `Start 3-second capture` button (Space bar also starts it).
While counting, a big 3-2-1 number overlays the stage. After the front shot it flips to
"Step 2 of 2 — Side / Turn 90°. Same spot."; after the side shot the button becomes
`See my BodyCard`, which switches to the card and fires `stature:showcard`.

**BodyCard** — 12-column bento, two variants via `data-variant` on `<body>`:

- **basic** (default; frozen Tier-1): Height hero (span 6) · Shoulder, Inseam (3+3) ·
  Arm, Weight (3+3) · "How this was measured" tile (span 6) · Vitals strip (12) ·
  CTA bar "Share BodyCard" + Save PDF / Copy JSON · footnote "Basic fit reference only.
  Not a medical device."
- **fit** (only after the Dec 25 tape gate passes): Height · **Chest, Waist** (3+3) ·
  Shoulder, Inseam, Arm, Weight · Vitals · CTA "Share with tailor" / "Ranges, not fake precision".

Weight is **self-reported** (74 kg, chip "Self-reported", sub "You typed it once — the camera
never estimates weight in this build") per the freeze. Inseam shows a `Check` chip; all other
measured tiles `High`. Height hero has the ruler with the pin at 176.4.

## Integration for @web-developer (Electron renderer)

1. Copy `stature.css` + `stature.js` and the two `<section>` blocks from `desktop.html` into
   `renderer/index.html` (keep the existing consent section + consent copy).
2. Screens are driven by `document.body.dataset.screen` (`capture` | `card`). The existing
   `show()` in `studio.js` should set that (or call `window.StatureUI.show('capture' | 'card')`).
3. Real camera: `#cam` is the `<video class="cam-feed">` in the stage; after
   `getUserMedia` attach `srcObject` and add class `on` (it covers the placeholder).
4. SDK values → `window.StatureUI.setField(name, text)`:

   `height`, `height-pm`, `chest`, `chest-pm`, `waist`, `waist-pm`, `shoulder`, `shoulder-pm`,
   `inseam`, `inseam-pm`, `arm`, `arm-pm`, `weight`, `pulse`, `breathing`

   Chips: `StatureUI.setChip('.t-inseam .chip', 'mid', 'Check')` (or `'hi'`).
   Mode: `StatureUI.setMode('live' | 'sim')` flips both LIVE/SIM badges.
   Variant: `StatureUI.setVariant('basic' | 'fit')` — **never switch to fit before the gate.**
5. Events fired on `window` (add listeners in the bundle):
   - `stature:capture` `{side: 'front'|'side'}` — emitted when the 3 s countdown finishes
   - `stature:showcard` `{}` — after the side shot, user clicked "See my BodyCard"
   - `stature:share` `{}` (CTA + top icon) · `stature:export` `{type:'pdf'|'json'}` · `stature:newscan` `{}`
6. `window.StatureUI.state` → `{screen, variant, step, sideCaptured, mode}`.

No build step: plain ES5-ish JS, works with the existing CSP. The mock still calls
`setField` nowhere on boot — values in the HTML are sample values; replace them from the
measurement pipeline before the user sees the card.
