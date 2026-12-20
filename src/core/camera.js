import { clamp, lerp, prefersReducedMotion } from "../utils/helpers.js";

export const MIN_ZOOM = 0.002;
export const MAX_ZOOM = 10;

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    this.home = { x: 0, y: 0, zoom: 1 };
    this.history = [];
    this.future = [];
    this.navStart = null;
    this.anim = null;
    this.onChange = null;
  }

  snapshot() {
    return { x: this.x, y: this.y, zoom: this.zoom };
  }

  restore(cam) {
    if (!cam) return;
    this.x = Number(cam.x) || 0;
    this.y = Number(cam.y) || 0;
    this.zoom = clamp(Number(cam.zoom) || 1, MIN_ZOOM, MAX_ZOOM);
    this.emit();
  }

  emit() {
    if (this.onChange) this.onChange(this.snapshot());
  }

  sameView(a, b) {
    return a && b && Math.hypot(a.x - b.x, a.y - b.y) < 0.5 && Math.abs(a.zoom - b.zoom) < 0.001;
  }

  recordHistory() {
    this.commitNav();
    const last = this.history[this.history.length - 1];
    const snap = this.snapshot();
    if (this.sameView(last, snap)) return;
    this.history.push(snap);
    if (this.history.length > 40) this.history.shift();
    this.future = [];
    this.emit();
  }

  beginNav() {
    if (!this.navStart) this.navStart = this.snapshot();
  }

  commitNav() {
    if (!this.navStart) return false;
    const start = this.navStart;
    this.navStart = null;
    if (this.sameView(start, this.snapshot())) return false;
    const last = this.history[this.history.length - 1];
    if (!this.sameView(last, start)) {
      this.history.push(start);
      if (this.history.length > 40) this.history.shift();
    }
    this.future = [];
    this.emit();
    return true;
  }

  canBack() {
    return this.history.length > 0;
  }

  canForward() {
    return this.future.length > 0;
  }

  back() {
    this.commitNav();
    if (!this.history.length) return false;
    this.future.push(this.snapshot());
    this.restore(this.history.pop());
    return true;
  }

  forward() {
    this.commitNav();
    if (!this.future.length) return false;
    this.history.push(this.snapshot());
    this.restore(this.future.pop());
    return true;
  }

  screenToWorld(sx, sy, view) {
    return {
      x: (sx - view.width / 2) / this.zoom + this.x,
      y: (sy - view.height / 2) / this.zoom + this.y
    };
  }

  worldToScreen(wx, wy, view) {
    return {
      x: (wx - this.x) * this.zoom + view.width / 2,
      y: (wy - this.y) * this.zoom + view.height / 2
    };
  }

  visibleWorldRect(view, pad) {
    const p = pad || 0;
    const halfW = (view.width / 2 + p) / this.zoom;
    const halfH = (view.height / 2 + p) / this.zoom;
    return {
      x: this.x - halfW,
      y: this.y - halfH,
      w: halfW * 2,
      h: halfH * 2
    };
  }

  panBy(dx, dy) {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.emit();
  }

  zoomAt(factor, sx, sy, view) {
    const before = this.screenToWorld(sx, sy, view);
    this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const after = this.screenToWorld(sx, sy, view);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.emit();
  }

  setZoom(zoom, sx, sy, view) {
    const target = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    if (!view) {
      this.zoom = target;
      this.emit();
      return;
    }
    this.zoomAt(target / this.zoom, sx, sy, view);
  }

  lookAt(x, y, zoom) {
    this.recordHistory();
    this.animateTo({
      x,
      y,
      zoom: zoom == null ? this.zoom : clamp(zoom, MIN_ZOOM, MAX_ZOOM)
    });
  }

  fitBounds(bounds, view, padding) {
    if (!bounds) return;
    const pad = padding == null ? 80 : padding;
    const w = Math.max(bounds.w, 80);
    const h = Math.max(bounds.h, 80);
    const zoom = clamp(
      Math.min((view.width - pad * 2) / w, (view.height - pad * 2) / h),
      MIN_ZOOM,
      MAX_ZOOM
    );
    this.recordHistory();
    this.animateTo({
      x: bounds.x + bounds.w / 2,
      y: bounds.y + bounds.h / 2,
      zoom
    });
  }

  returnHome() {
    this.recordHistory();
    this.animateTo(this.home);
  }

  animateTo(target, duration) {
    const dest = {
      x: target.x,
      y: target.y,
      zoom: clamp(target.zoom, MIN_ZOOM, MAX_ZOOM)
    };
    if (prefersReducedMotion()) {
      this.x = dest.x;
      this.y = dest.y;
      this.zoom = dest.zoom;
      this.anim = null;
      this.emit();
      return;
    }
    const dist = Math.hypot(dest.x - this.x, dest.y - this.y);
    const zoomDelta = Math.abs(Math.log(dest.zoom / this.zoom));
    const ms = duration || clamp(180 + dist * this.zoom * 0.08 + zoomDelta * 180, 160, 520);
    this.anim = {
      from: this.snapshot(),
      to: dest,
      start: performance.now(),
      duration: ms
    };
  }

  tick(now) {
    if (!this.anim) return false;
    const t = clamp((now - this.anim.start) / this.anim.duration, 0, 1);
    const e = 1 - Math.pow(1 - t, 3);
    this.x = lerp(this.anim.from.x, this.anim.to.x, e);
    this.y = lerp(this.anim.from.y, this.anim.to.y, e);
    this.zoom = Math.exp(lerp(Math.log(this.anim.from.zoom), Math.log(this.anim.to.zoom), e));
    if (t >= 1) {
      this.x = this.anim.to.x;
      this.y = this.anim.to.y;
      this.zoom = this.anim.to.zoom;
      this.anim = null;
    }
    this.emit();
    return true;
  }

  stopAnimation() {
    this.anim = null;
  }
}
