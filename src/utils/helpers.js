export const COLORS = [
  "#F5E6A8",
  "#CDE2CF",
  "#CEE1ED",
  "#DED5EF",
  "#EFCAC1",
  "#F2D8B7",
  "#EBCFD9",
  "#E8E5DC"
];

export const DEFAULT_WIDTH = 240;
export const DEFAULT_HEIGHT = 150;
export const MIN_WIDTH = 96;
export const MIN_HEIGHT = 72;
export const MAX_SIZE = 2400;
export const SCHEMA_VERSION = 2;
export const LEGACY_KEY = "doodlemind-diary-v1";
export const LEGACY_BACKUP_KEY = "doodlemind-diary-v1-legacy-backup";
export const APP_NAME = "DoodleMind";

export function uid(prefix) {
  const raw = (crypto.randomUUID && crypto.randomUUID()) ||
    ("id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10));
  return prefix ? prefix + "-" + raw : raw;
}

export function now() {
  return Date.now();
}

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

export function debounce(fn, ms) {
  let t = 0;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(t);
  wrapped.flush = (...args) => {
    clearTimeout(t);
    fn(...args);
  };
  return wrapped;
}

export function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeText(text) {
  return String(text ?? "").replace(/\u0000/g, "");
}

export function firstLine(text) {
  const line = String(text || "").split(/\r?\n/).map((s) => s.trim()).find(Boolean);
  return line || "";
}

export function autoTitle(title, content) {
  const t = String(title || "").trim();
  if (t) return t;
  const line = firstLine(content);
  if (!line) return "Untitled thought";
  return line.length > 72 ? line.slice(0, 69) + "…" : line;
}

export function previewText(content, max) {
  const clean = String(content || "").trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  return clean.slice(0, Math.max(0, max - 1)) + "…";
}

export function hashString(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Could not read file"));
    reader.readAsText(file);
  });
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export function formatDate(ts) {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "—";
  }
}

export function isMod(e) {
  return e.metaKey || e.ctrlKey;
}

export function safeUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw, window.location.href);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
  } catch {
    return "";
  }
  return "";
}

export function pointInRect(px, py, x, y, w, h) {
  return px >= x && py >= y && px <= x + w && py <= y + h;
}

export function rectsOverlap(a, b) {
  return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
}

export function expandRect(r, pad) {
  return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
}

export function thoughtBounds(thought) {
  const scale = thought.scale || 1;
  const w = (thought.width || DEFAULT_WIDTH) * scale;
  const h = (thought.height || DEFAULT_HEIGHT) * scale;
  return { x: thought.x - w / 2, y: thought.y - h / 2, w, h };
}

export function formatZoom(zoom) {
  const pct = zoom * 100;
  if (pct >= 10) return Math.round(pct) + "%";
  if (pct >= 1) return pct.toFixed(1) + "%";
  return pct.toFixed(2) + "%";
}
