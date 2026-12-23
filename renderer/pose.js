// Pose runtime wrapper around @mediapipe/tasks-vision (PoseLandmarker, IMAGE mode).
// Optional at bundle time: sim-only builds externalize the package, init() then
// returns false and callers fall back to the manual/photo path — loudly labeled.
'use strict';

let Vision = null;
try { Vision = require('@mediapipe/tasks-vision'); } catch (err) { /* sim-only build */ }

let landmarker = null;
let initPromise = null;

async function create(fileset, delegate) {
  return Vision.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelPathCache, delegate },
    runningMode: 'IMAGE',
    numPoses: 1,
  });
}

let modelPathCache = null;

async function init(visionWasmDir, modelPath) {
  if (landmarker) return true;
  if (!Vision) return false;
  modelPathCache = modelPath;
  if (!initPromise) {
    initPromise = (async () => {
      const fileset = await Vision.FilesetResolver.forVisionTasks(visionWasmDir);
      try {
        landmarker = await create(fileset, 'GPU');
      } catch (err) {
        console.warn('[pose] GPU delegate unavailable, falling back to CPU:', err && err.message);
        landmarker = await create(fileset, 'CPU');
      }
      return true;
    })().catch((err) => {
      console.warn('[pose] init failed:', err && (err.message || err));
      initPromise = null;
      return false;
    });
  }
  return initPromise;
}

// Returns the 33-landmark array for the largest pose, or null.
async function detect(canvas) {
  if (!landmarker) return null;
  const res = await landmarker.detect(canvas);
  const lms = res && res.landmarks && res.landmarks[0];
  return lms && lms.length >= 33 ? lms : null;
}

module.exports = { init, detect, available: () => !!Vision };
