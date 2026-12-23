// Vendor-assets maintenance: verify the pinned pose model and (re)copy the
// Vision WASM fileset out of node_modules. Pure Node — run with `npm run vendor`.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, copyFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const EXPECTED = {
  file: "pose_landmarker_lite.task",
  sha256: "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
  bytes: 5777746,
};

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

let failed = false;

// 1. verify the pinned model — download it if missing (pinned URL + sha256)
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const modelPath = join(ROOT, "assets", EXPECTED.file);
if (!existsSync(modelPath)) {
  console.log(`[vendor] model missing — downloading from the pinned URL...`);
  try {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const { writeFileSync } = await import("node:fs");
    writeFileSync(modelPath, buf);
  } catch (err) {
    console.error(`[vendor] download failed: ${err.message} — fetch it manually (URL in assets/README.md)`);
    failed = true;
  }
}
if (existsSync(modelPath)) {
  const got = sha256(modelPath);
  const size = statSync(modelPath).size;
  if (got !== EXPECTED.sha256 || size !== EXPECTED.bytes) {
    console.error(`[vendor] MISMATCH ${EXPECTED.file}: sha ${got} size ${size}`);
    failed = true;
  } else {
    console.log(`[vendor] model OK (${size} bytes, sha matches)`);
  }
}

// 2. (re)copy the vision WASM pair from node_modules
const wd = join(ROOT, "assets", "wasm");
mkdirSync(wd, { recursive: true });
const src = join(ROOT, "node_modules", "@mediapipe", "tasks-vision", "wasm");
if (!existsSync(src)) {
  console.warn("[vendor] node_modules/@mediapipe/tasks-vision/wasm not found — run npm install first; keeping committed copies");
} else {
  const wanted = readdirSync(src).filter((f) => f.startsWith("vision_wasm"));
  for (const f of wanted) {
    copyFileSync(join(src, f), join(wd, f));
    console.log(`[vendor] copied ${f}`);
  }
  if (!wanted.length) console.warn("[vendor] no vision_wasm_* files found in the package's wasm dir");
}
if (failed) process.exit(1);
console.log("[vendor] all assets verified");
