'use strict';

const fs = require('fs');
const path = require('path');

// The repository root is two levels above this file (bot/lib -> repo root).
const ROOT = path.resolve(__dirname, '..', '..');

function readJSON(file, fallback) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) return fallback;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function writeJSON(file, value) {
  const p = path.join(ROOT, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
}

function loadConfig() {
  return readJSON('config.json', { organizers: [], admins: [], settings: {} });
}

function loadSubscribers() {
  return readJSON('subscribers.json', []);
}

function saveSubscribers(list) {
  writeJSON('subscribers.json', list);
}

function loadAudience() {
  return readJSON('audience.json', []);
}

function loadState() {
  return readJSON('bot/state.json', { notified: [] });
}

function saveState(state) {
  writeJSON('bot/state.json', state);
}

// seminar-data.js is `window.SEMINAR = { ... };` — evaluate it to get the object.
function loadSeminar() {
  const p = path.join(ROOT, 'seminar-data.js');
  const src = fs.readFileSync(p, 'utf8');
  const fn = new Function('window', src + '\n;return window.SEMINAR;');
  return fn({});
}

// Serialize back as a valid JS assignment (JSON round-trip is safe here).
function saveSeminar(obj) {
  const p = path.join(ROOT, 'seminar-data.js');
  fs.writeFileSync(p, 'window.SEMINAR = ' + JSON.stringify(obj, null, 2) + ';\n');
}

// Extract a bare lowercased email address from a From/To header value.
function normalizeEmail(addr) {
  const m = String(addr || '').match(/<([^>]+)>/);
  const raw = m ? m[1] : String(addr || '');
  return raw.trim().toLowerCase();
}

// Make a filesystem-safe filename, keeping the extension.
function sanitizeFilename(name) {
  const base = path.basename(String(name || '').replace(/[^\w.\-]+/g, '_')).slice(0, 120);
  return base || 'slides.pdf';
}

module.exports = {
  ROOT,
  loadConfig,
  loadSubscribers,
  saveSubscribers,
  loadAudience,
  loadState,
  saveState,
  loadSeminar,
  saveSeminar,
  normalizeEmail,
  sanitizeFilename,
};
