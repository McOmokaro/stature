// Breathwave Studio — Electron main process.
// Follows the SmartSpectra electron-quickstart wiring (bindSmartSpectraIpc +
// package preload bridge + video-only camera permission for the local page).
// The SDK is optional at runtime: without it (or without a key) the app runs
// in clearly-labeled Simulator mode so no camera and no key are required.
'use strict';

const path = require('path');
const { app, BrowserWindow, session } = require('electron');

// Load .env (SMARTSPECTRA_API_KEY etc.) from the project root when present.
// Uses Node's built-in loader — no dotenv dependency. Absent file is fine:
// the app simply falls back to the clearly-labeled Simulator mode.
if (typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile(path.join(__dirname, '.env')); } catch (err) { /* no .env — fine */ }
}

let spectraMain = null;
try {
  spectraMain = require('@smartspectra/node-sdk/main');
} catch (err) {
  console.warn('[breathwave] SmartSpectra SDK unavailable — Simulator mode only:', err && err.message);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 880,
    backgroundColor: '#0b0f19',
    webPreferences: {
      // The package's own preload bridge (contextIsolation-safe). Only attached
      // when the SDK is actually present; without it the renderer has no
      // bridge and falls back to Simulator mode.
      preload: spectraMain ? require.resolve('@smartspectra/node-sdk/preload') : undefined,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  if (spectraMain) spectraMain.bindSmartSpectraIpc(win);

  // The app only ever renders its own bundled page. No popups, no navigation.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Environment handoff into renderer MEMORY only (never persisted, never
  // logged, never sent anywhere): whether the SDK bridge exists, and the local
  // API key from the environment. studio.js reads the key solely AFTER the
  // consent gate is completed. This mirrors the vendor quickstart's local-key
  // practice without baking the key into the bundled source.
  win.webContents.on('did-finish-load', () => {
    const key = process.env.SMARTSPECTRA_API_KEY || '';
    win.webContents.executeJavaScript(
      `window.__BREATHWAVE_ENV__ = { sdkAvailable: ${!!spectraMain}, hasKey: ${!!key}, key: ${JSON.stringify(key)} };`
    ).catch(() => {});
  });
  return win;
}

app.whenReady().then(() => {
  // Camera ONLY, ONLY for the bundled local file:// page, never with mic.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    const mediaTypes = (details && details.mediaTypes) || [];
    const cameraOnly = mediaTypes.length === 1 && mediaTypes[0] === 'video';
    callback(permission === 'media' && cameraOnly && url.startsWith('file://'));
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
