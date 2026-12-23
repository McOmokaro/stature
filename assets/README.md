# Vendored assets — provenance & integrity

Demo day must work offline: everything the vision pipeline needs is committed here,
pinned by source URL, byte size and sha256. Re-verify with `npm run vendor`.

## Pose model

| file | source | bytes | sha256 |
|---|---|---|---|
| `pose_landmarker_lite.task` | https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task | 5,777,746 | `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` |

MediaPipe pose landmarker (lite, float16, v1). Apache-2.0 (Google MediaPipe).
33 landmarks, IMAGE running mode.

## WASM runtime

`wasm/` holds the Vision-task WASM fileset copied from `@mediapipe/tasks-vision`
(the npm package installed at build time; version recorded in package-lock.json).
Only the vision pair is vendored — the mask-tracker WASM is intentionally dropped
(we do not use the interactive segmenter; it is ~37 MB of dead weight).

| file | purpose |
|---|---|
| `vision_wasm_internal.js` + `.wasm` | SIMD-threaded vision runtime |
| `vision_wasm_module_internal.js` + `.wasm` | single-threaded fallback runtime |

Re-copy after upgrading `@mediapipe/tasks-vision` with `npm run vendor`.
