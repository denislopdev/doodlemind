import { Camera } from "./core/camera.js";
import { HistoryManager } from "./core/history.js";
import { Database } from "./data/database.js";
import { createDemoWorkspace } from "./data/demo.js";
import {
  exportMapSvg,
  exportWorkspaceJson,
  mergeWorkspaces,
  normalizeImport,
  validateImport
} from "./data/backup.js";
import {
  keepLegacyCopy,
  migrateLegacyData,
  readLegacyPayload,
  shouldMigrate,
  validateMigration
} from "./data/migration.js";
import {
  connectionKey,
  createConnection,
  createGroup,
  createThought,
  defaultSettings,
  displayTitle,
  thoughtIsBlank
} from "./data/model.js";
import { Renderer, connectionHandles, hitConnection, resizeHandles, screenBounds } from "./rendering/renderer.js";
import { buildThoughtIndex } from "./spatial/quadtree.js";
import { Chrome } from "./ui/chrome.js";
import {
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  MAX_SIZE,
  MIN_HEIGHT,
  MIN_WIDTH,
  SCHEMA_VERSION,
  clamp,
  debounce,
  downloadBlob,
  isMod,
  isTypingTarget,
  now,
  readFileAsDataUrl,
  readFileAsText,
  thoughtBounds,
  uid
} from "./utils/helpers.js";

export class DoodleMindApp {
  constructor() {
    this.db = new Database();
    this.camera = new Camera();
    this.history = new HistoryManager();
    this.thoughts = new Map();
    this.connections = [];
    this.groups = new Map();
    this.attachments = new Map();
    this.trash = [];
    this.settings = defaultSettings();
    this.metadata = {
      schemaVersion: SCHEMA_VERSION,
      workspaceKind: "new",
      demoDismissed: false
    };
    this.selection = new Set();
    this.relatedIds = new Set();
    this.selectedConnectionId = null;
    this.highlightId = null;
    this.editorId = null;
    this.focusModeId = null;
    this.index = null;
    this.view = { width: window.innerWidth, height: window.innerHeight };
    this.live = {};
    this.spaceDown = false;
    this.needsFrame = false;
    this.saveStatus = "ready";
    this.clipboard = null;
    this.pointers = new Map();
    this.pinch = null;
    this.lastTap = { time: 0, x: 0, y: 0, id: null };
    this.longPressTimer = 0;
    this.saveSoon = debounce(() => this.persist(), 280);
    this.saveChain = Promise.resolve();
    this.ready = false;
  }

  async start() {
    this.root = document.getElementById("app");
    this.canvas = document.getElementById("canvas");
    this.cardsEl = document.getElementById("cards");
    this.renderer = new Renderer(this.canvas, this.cardsEl);
    this.renderer.app = this;
    this.chrome = new Chrome(document, this);
    this.camera.onChange = () => {
      this.chrome.setZoom(this.camera.zoom);
      this.chrome.setNavHistory(this.camera.canBack(), this.camera.canForward());
      this.renderer.markDirty();
    };
    this.commitCameraNavSoon = debounce(() => this.camera.commitNav(), 180);
    await this.db.open();
    await this.load();
    this.bind();
    this.resize();
    this.rebuildIndex();
    this.renderer.markDirty();
    this.ready = true;
    window.DoodleMind = this.publicApi();
    if (this.metadata.workspaceKind === "demo" && !this.metadata.demoDismissed) {
      this.chrome.showFirstRun(true);
    }
  }

  publicApi() {
    return {
      ready: true,
      state: () => this.serialize(),
      camera: () => this.camera.snapshot(),
      createThought: (partial) => this.createThoughtAt(partial.x, partial.y, partial, false),
      thoughts: () => [...this.thoughts.values()],
      connections: () => this.connections.slice(),
      selection: () => [...this.selection],
      persist: () => this.persist(),
      seedPerformance: (n) => this.seedPerformance(n),
      clearPerformance: () => this.clearPerformance(),
      migrateFromLegacy: (payload) => this.migratePayload(payload),
      worldToScreen: (x, y) => this.camera.worldToScreen(x, y, this.view),
      screenToWorld: (x, y) => this.camera.screenToWorld(x, y, this.view)
    };
  }

  serialize() {
    return {
      thoughts: [...this.thoughts.values()],
      connections: this.connections.slice(),
      groups: [...this.groups.values()],
      attachments: [...this.attachments.values()],
      settings: this.settings,
      camera: this.camera.snapshot(),
      trash: this.trash.slice(),
      metadata: this.metadata
    };
  }

  snapshotHistory() {
    return {
      thoughts: [...this.thoughts.values()],
      connections: this.connections.slice(),
      groups: [...this.groups.values()],
      trash: this.trash.slice()
    };
  }

  applyHistory(state) {
    this.thoughts = new Map(state.thoughts.map((t) => [t.id, t]));
    this.connections = state.connections;
    this.groups = new Map(state.groups.map((g) => [g.id, g]));
    this.trash = state.trash || [];
    this.rebuildIndex();
    this.renderer.markDirty();
    this.saveSoon();
  }

  record(label) {
    this.history.capture(label, this.snapshotHistory());
  }

  async load() {
    const stored = await this.db.loadWorkspace();
    if (stored.settings) this.settings = { ...defaultSettings(), ...stored.settings };
    if (stored.metadata) this.metadata = { ...this.metadata, ...stored.metadata };
    const existing = stored.thoughts || [];
    if (shouldMigrate(stored.metadata, existing)) {
      keepLegacyCopy();
      const legacy = readLegacyPayload();
      const migrated = migrateLegacyData(legacy);
      const check = validateMigration(legacy, migrated);
      if (check.ok) {
        migrated.metadata.migrationOk = true;
        await this.db.saveWorkspace(migrated);
        this.hydrate(migrated);
        this.chrome.toast("Your earlier diary pages were brought onto this map.");
        return;
      }
      this.chrome.toast("Migration could not be verified. Legacy notes were left untouched.");
    }
    if (existing.length || (stored.metadata && stored.metadata.workspaceKind && stored.metadata.workspaceKind !== "new")) {
      this.hydrate(stored);
      if (stored.camera) this.camera.restore(stored.camera);
      return;
    }
    const demo = createDemoWorkspace();
    this.hydrate({
      thoughts: demo.thoughts,
      connections: demo.connections,
      groups: demo.groups,
      attachments: [],
      trash: [],
      settings: this.settings,
      metadata: {
        schemaVersion: SCHEMA_VERSION,
        workspaceKind: "demo",
        demoDismissed: false
      }
    });
    this.fitAll(false);
    await this.persist();
  }

  hydrate(data) {
    this.thoughts = new Map((data.thoughts || []).map((t) => [t.id, t]));
    this.connections = data.connections || [];
    this.groups = new Map((data.groups || []).map((g) => [g.id, g]));
    this.attachments = new Map((data.attachments || []).map((a) => [a.id, a]));
    this.trash = data.trash || [];
    if (data.settings) this.settings = { ...defaultSettings(), ...data.settings };
    if (data.metadata) this.metadata = { ...this.metadata, ...data.metadata };
    if (data.camera) this.camera.restore(data.camera);
    this.applyTheme();
  }

  persist() {
    this.saveChain = this.saveChain.then(() => this.writeWorkspace(), () => this.writeWorkspace());
    return this.saveChain;
  }

  async writeWorkspace() {
    if (!this.settings.autosave && this.saveStatus === "paused") return;
    this.saveStatus = "saving";
    const result = await this.db.saveWorkspace(this.serialize());
    this.saveStatus = result.ok ? "saved" : "error";
    if (!result.ok) this.chrome.toast(result.message);
    const status = document.getElementById("autosave-status");
    if (status) status.textContent = this.saveStatus;
  }

  applyTheme() {
    document.body.classList.toggle("theme-dark", this.settings.theme === "dark");
  }

  resize() {
    this.view = { width: window.innerWidth, height: window.innerHeight };
    this.renderer.resize(this.view);
    this.renderer.markDirty();
  }

  rebuildIndex() {
    this.index = buildThoughtIndex(this.activeThoughts());
  }

  activeThoughts() {
    return [...this.thoughts.values()].filter((t) => !t.archived);
  }

  isThoughtVisible(thought) {
    if (!thought || thought.archived) return false;
    let parentId = thought.parentId;
    const seen = new Set();
    while (parentId) {
      if (seen.has(parentId)) return false;
      seen.add(parentId);
      const parent = this.thoughts.get(parentId);
      if (!parent) break;
      if (parent.collapsed && this.camera.zoom < 1.1) return false;
      parentId = parent.parentId;
    }
    return true;
  }

  visibleThoughts() {
    const rect = this.camera.visibleWorldRect(this.view, 720);
    const hits = this.index ? this.index.query(rect) : this.activeThoughts();
    return hits.filter((t) => this.isThoughtVisible(t) && this.inView(t, rect));
  }

  inView(thought, rect) {
    const b = thoughtBounds(thought);
    return !(b.x > rect.x + rect.w || b.x + b.w < rect.x || b.y > rect.y + rect.h || b.y + b.h < rect.y);
  }

  isFaded(thought) {
    if (this.focusModeId) {
      if (thought.id === this.focusModeId || this.relatedIds.has(thought.id)) return false;
      return true;
    }
    if (!this.selection.size) return false;
    if (this.selection.has(thought.id) || this.relatedIds.has(thought.id)) return false;
    return true;
  }

  relatedOf(id) {
    return this.connections
      .filter((c) => c.sourceId === id || c.targetId === id)
      .map((connection) => {
        const otherId = connection.sourceId === id ? connection.targetId : connection.sourceId;
        return { connection, thought: this.thoughts.get(otherId) };
      })
      .filter((row) => row.thought);
  }

  refreshRelated() {
    this.relatedIds = new Set();
    for (const id of this.selection) {
      for (const row of this.relatedOf(id)) this.relatedIds.add(row.thought.id);
    }
  }

  bind() {
    window.addEventListener("resize", () => this.resize());
    this.canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    window.addEventListener("pointermove", (e) => this.onPointerMove(e));
    window.addEventListener("pointerup", (e) => this.onPointerUp(e));
    window.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    this.canvas.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.canvas.addEventListener("contextmenu", (e) => this.onContextMenu(e));
    this.canvas.addEventListener("dblclick", (e) => this.onDoubleClick(e));
    window.addEventListener("keydown", (e) => this.onKeyDown(e));
    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") this.spaceDown = false;
    });
    window.addEventListener("beforeunload", () => {
      this.persist();
    });
    window.addEventListener("pagehide", () => {
      this.persist();
    });
  }

  onWheel(e) {
    e.preventDefault();
    this.camera.stopAnimation();
    this.camera.beginNav();
    const factor = Math.exp(-e.deltaY * 0.0015);
    this.camera.zoomAt(factor, e.clientX, e.clientY, this.view);
    this.commitCameraNavSoon();
    this.saveSoon();
  }

  zoomBy(factor) {
    this.camera.beginNav();
    this.camera.zoomAt(factor, this.view.width / 2, this.view.height / 2, this.view);
    this.camera.commitNav();
    this.saveSoon();
  }

  goBack() {
    this.camera.commitNav();
    this.camera.stopAnimation();
    if (this.camera.back()) this.saveSoon();
  }

  goForward() {
    this.camera.commitNav();
    this.camera.stopAnimation();
    if (this.camera.forward()) this.saveSoon();
  }

  hitThought(sx, sy) {
    const world = this.camera.screenToWorld(sx, sy, this.view);
    const pad = 1400;
    const hits = this.index
      ? this.index.query({ x: world.x - pad, y: world.y - pad, w: pad * 2, h: pad * 2 })
      : this.activeThoughts();
    let best = null;
    for (const thought of hits) {
      if (!this.isThoughtVisible(thought)) continue;
      const b = thoughtBounds(thought);
      const extra = this.camera.zoom < 0.3 ? 16 / this.camera.zoom : 0;
      if (world.x >= b.x - extra && world.x <= b.x + b.w + extra && world.y >= b.y - extra && world.y <= b.y + b.h + extra) {
        if (!best || thought.zIndex > best.zIndex) best = thought;
        else if (thought.zIndex === best.zIndex) {
          const bestDist = Math.hypot(best.x - world.x, best.y - world.y);
          const dist = Math.hypot(thought.x - world.x, thought.y - world.y);
          if (dist <= bestDist) best = thought;
        }
      }
    }
    return best;
  }

  hitHandle(thought, sx, sy) {
    if (!thought || this.selection.size !== 1) return null;
    const b = screenBounds(thought, this);
    for (const handle of resizeHandles(b)) {
      if (Math.hypot(handle.x - sx, handle.y - sy) <= 12) return { type: "resize", handle };
    }
    for (const handle of connectionHandles(b)) {
      if (Math.hypot(handle.x - sx, handle.y - sy) <= 14) return { type: "connect", handle };
    }
    return null;
  }

  onPointerDown(e) {
    if (e.target.closest && e.target.closest(".editor, .float-panel, .first-run, .context-menu, .icon-btn, .fab, .brand")) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.chrome.closeContext();
    if (this.pointers.size === 2) {
      const pts = [...this.pointers.values()];
      this.camera.beginNav();
      this.pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        zoom: this.camera.zoom,
        cx: (pts[0].x + pts[1].x) / 2,
        cy: (pts[0].y + pts[1].y) / 2
      };
      this.live = {};
      return;
    }
    if (e.button === 1 || this.spaceDown) {
      this.camera.beginNav();
      this.live = { mode: "pan", x: e.clientX, y: e.clientY, moved: false };
      return;
    }
    if (e.button === 2) return;
    const thought = this.hitThought(e.clientX, e.clientY);
    const selected = this.selection.size === 1 ? this.thoughts.get([...this.selection][0]) : null;
    const handle = this.hitHandle(selected, e.clientX, e.clientY);
    if (handle && handle.type === "resize") {
      this.record("resize");
      this.live = {
        mode: "resize",
        id: selected.id,
        x: e.clientX,
        y: e.clientY,
        width: selected.width,
        height: selected.height,
        scale: selected.scale || 1,
        shift: e.shiftKey
      };
      return;
    }
    if (handle && handle.type === "connect") {
      this.live = {
        mode: "connect",
        id: selected.id,
        connect: { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY }
      };
      this.renderer.markDirty();
      return;
    }
    if (thought) {
      this.live = {
        mode: "maybe-drag",
        id: thought.id,
        x: e.clientX,
        y: e.clientY,
        ox: thought.x,
        oy: thought.y,
        additive: e.shiftKey,
        moved: false
      };
      this.longPressTimer = window.setTimeout(() => {
        if (this.live.mode === "maybe-drag" && !this.live.moved) {
          this.selectOnly(thought.id);
          this.openThoughtMenu(e.clientX, e.clientY, thought);
        }
      }, 520);
      return;
    }
    if (e.shiftKey) {
      this.live = { mode: "marquee", marquee: { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY } };
      this.renderer.markDirty();
      return;
    }
    this.lastEmptyX = e.clientX;
    this.lastEmptyY = e.clientY;
    this.camera.beginNav();
    this.live = { mode: "pan", x: e.clientX, y: e.clientY, moved: false, empty: true };
    this.longPressTimer = window.setTimeout(() => {
      if (this.live.mode === "pan" && !this.live.moved) this.openCanvasMenu(e.clientX, e.clientY);
    }, 520);
  }

  onPointerMove(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.pointers.size === 2) {
      const pts = [...this.pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const cx = (pts[0].x + pts[1].x) / 2;
      const cy = (pts[0].y + pts[1].y) / 2;
      this.camera.zoomAt(dist / this.pinch.dist, cx, cy, this.view);
      this.camera.panBy(cx - this.pinch.cx, cy - this.pinch.cy);
      this.pinch = { dist, zoom: this.camera.zoom, cx, cy };
      this.root.classList.add("is-navigating");
      return;
    }
    if (!this.live.mode) return;
    if (this.live.mode === "pan") {
      const dx = e.clientX - this.live.x;
      const dy = e.clientY - this.live.y;
      if (Math.hypot(dx, dy) > 3) {
        this.live.moved = true;
        this.camera.panBy(dx, dy);
        this.live.x = e.clientX;
        this.live.y = e.clientY;
        this.root.classList.add("is-navigating");
      }
      return;
    }
    if (this.live.mode === "maybe-drag" || this.live.mode === "drag") {
      const dx = e.clientX - this.live.x;
      const dy = e.clientY - this.live.y;
      if (this.live.mode === "maybe-drag" && Math.hypot(dx, dy) < 5) return;
      if (this.live.mode === "maybe-drag") {
        this.record("move");
        this.live.mode = "drag";
        if (!this.selection.has(this.live.id)) this.selectOnly(this.live.id);
        this.live.origins = {};
        const dragIds = this.selection.has(this.live.id) ? [...this.selection] : [this.live.id];
        for (const id of dragIds) {
          const item = this.thoughts.get(id);
          if (item) this.live.origins[id] = { x: item.x, y: item.y };
        }
      }
      this.live.moved = true;
      const thought = this.thoughts.get(this.live.id);
      if (!thought || thought.locked) return;
      const wx = dx / this.camera.zoom;
      const wy = dy / this.camera.zoom;
      const ids = this.live.origins ? Object.keys(this.live.origins) : [thought.id];
      for (const id of ids) {
        const item = this.thoughts.get(id);
        const origin = this.live.origins && this.live.origins[id];
        if (!item || item.locked || !origin) continue;
        item.x = origin.x + wx;
        item.y = origin.y + wy;
        item.updatedAt = now();
      }
      this.rebuildIndex();
      this.renderer.markDirty();
      return;
    }
    if (this.live.mode === "resize") {
      const thought = this.thoughts.get(this.live.id);
      if (!thought) return;
      const dx = (e.clientX - this.live.x) / this.camera.zoom;
      const dy = (e.clientY - this.live.y) / this.camera.zoom;
      let width = clamp(this.live.width + dx, MIN_WIDTH, MAX_SIZE);
      let height = clamp(this.live.height + dy, MIN_HEIGHT, MAX_SIZE);
      if (e.shiftKey || this.live.shift) {
        const ratio = this.live.width / this.live.height;
        height = clamp(width / ratio, MIN_HEIGHT, MAX_SIZE);
      }
      thought.width = width;
      thought.height = height;
      thought.updatedAt = now();
      this.renderer.markDirty();
      return;
    }
    if (this.live.mode === "connect") {
      this.live.connect.x1 = e.clientX;
      this.live.connect.y1 = e.clientY;
      const over = this.hitThought(e.clientX, e.clientY);
      this.highlightId = over && over.id !== this.live.id ? over.id : null;
      this.renderer.markDirty();
      return;
    }
    if (this.live.mode === "marquee") {
      this.live.marquee.x1 = e.clientX;
      this.live.marquee.y1 = e.clientY;
      this.renderer.markDirty();
    }
  }

  onPointerUp(e) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) {
      if (this.pinch) this.camera.commitNav();
      this.pinch = null;
    }
    clearTimeout(this.longPressTimer);
    this.root.classList.remove("is-navigating");
    const live = this.live;
    this.live = {};
    this.highlightId = null;
    if (!live.mode) {
      this.renderer.markDirty();
      return;
    }
    if (live.mode === "pan") {
      if (live.moved) this.camera.commitNav();
      else this.camera.navStart = null;
      if (!live.moved && live.empty) this.onEmptyClick();
      else this.saveSoon();
      return;
    }
    if (live.mode === "maybe-drag") {
      this.onThoughtClick(live.id, e);
      return;
    }
    if (live.mode === "drag" || live.mode === "resize") {
      this.rebuildIndex();
      this.persist();
      this.renderer.markDirty();
      return;
    }
    if (live.mode === "connect") {
      this.finishConnect(live, e);
      return;
    }
    if (live.mode === "marquee") {
      this.finishMarquee(live.marquee);
    }
  }

  onDoubleClick(e) {
    const cluster = this.renderer.hitCluster(e.clientX, e.clientY);
    if (cluster) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const thought of cluster.members) {
        minX = Math.min(minX, thought.x);
        minY = Math.min(minY, thought.y);
        maxX = Math.max(maxX, thought.x);
        maxY = Math.max(maxY, thought.y);
      }
      this.camera.fitBounds({ x: minX - 80, y: minY - 80, w: maxX - minX + 160, h: maxY - minY + 160 }, this.view, 80);
      return;
    }
    const thought = this.hitThought(e.clientX, e.clientY);
    if (thought) {
      this.selectOnly(thought.id);
      this.openEditor(thought.id);
      return;
    }
    const world = this.camera.screenToWorld(e.clientX, e.clientY, this.view);
    this.createThoughtAt(world.x, world.y, {}, true);
  }

  onThoughtClick(id, e) {
    if (e.shiftKey) {
      if (this.selection.has(id)) this.selection.delete(id);
      else this.selection.add(id);
      this.refreshRelated();
      this.renderer.markDirty();
      return;
    }
    this.selectOnly(id);
  }

  onEmptyClick() {
    if (this.editorId) this.closeEditor(true);
    this.clearSelection();
  }

  selectOnly(id) {
    this.selection = new Set([id]);
    this.selectedConnectionId = null;
    this.refreshRelated();
    this.renderer.markDirty();
  }

  clearSelection() {
    this.selection.clear();
    this.relatedIds.clear();
    this.selectedConnectionId = null;
    this.renderer.markDirty();
  }

  createThoughtAt(x, y, extra, open) {
    this.record("create");
    const thought = createThought({
      ...extra,
      x,
      y,
      color: extra.color || this.settings.defaultColor,
      fontSize: extra.fontSize || this.settings.defaultFontSize,
      demo: false
    });
    this.avoidOverlap(thought);
    this.thoughts.set(thought.id, thought);
    this.metadata.workspaceKind = this.metadata.workspaceKind === "demo" ? "user" : (this.metadata.workspaceKind || "user");
    this.rebuildIndex();
    this.selectOnly(thought.id);
    this.persist();
    if (open) this.openEditor(thought.id, true);
    this.renderer.markDirty();
    return thought;
  }

  avoidOverlap(thought) {
    let guard = 0;
    while (guard < 12 && this.activeThoughts().some((other) => other.id !== thought.id && Math.hypot(other.x - thought.x, other.y - thought.y) < 80)) {
      thought.x += 36;
      thought.y += 28;
      guard += 1;
    }
  }

  createAtCenter() {
    const world = this.camera.screenToWorld(this.view.width / 2, this.view.height / 2, this.view);
    this.createThoughtAt(world.x, world.y, {}, true);
  }

  openEditor(id, isNew) {
    const thought = this.thoughts.get(id);
    if (!thought) return;
    if (this.editorId && this.editorId !== id) this.closeEditor(true);
    this.editorId = id;
    this.editorIsNew = Boolean(isNew);
    thought.lastOpenedAt = now();
    thought.openCount = (thought.openCount || 0) + 1;
    this.chrome.openEditor(thought);
    this.saveSoon();
  }

  onEditorInput(e) {
    const thought = this.thoughts.get(this.editorId);
    if (!thought) return;
    const values = this.chrome.editorValues();
    thought.title = values.title;
    thought.content = values.content;
    if (e && e.target) {
      if (e.target.id === "more-font") thought.fontSize = Number(e.target.value) || thought.fontSize;
      if (e.target.id === "more-tags") thought.tags = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
      if (e.target.id === "more-url") thought.url = e.target.value.trim();
    }
    thought.updatedAt = now();
    this.renderer.markDirty();
    this.saveSoon();
  }

  closeEditor(save) {
    const thought = this.thoughts.get(this.editorId);
    if (thought && save) {
      const values = this.chrome.editorValues();
      thought.title = values.title;
      thought.content = values.content;
      thought.updatedAt = now();
      if (this.editorIsNew && thoughtIsBlank(thought)) {
        this.thoughts.delete(thought.id);
        this.connections = this.connections.filter((c) => c.sourceId !== thought.id && c.targetId !== thought.id);
        this.clearSelection();
      }
    }
    this.editorId = null;
    this.editorIsNew = false;
    this.chrome.closeEditor();
    this.rebuildIndex();
    this.persist();
    this.renderer.markDirty();
  }

  onEditorClick(e) {
    const thought = this.thoughts.get(this.editorId);
    if (!thought) return;
    if (e.target.id === "add-connection") {
      const others = this.activeThoughts().filter((t) => t.id !== thought.id);
      this.chrome.showConnectPicker(others);
      return;
    }
    const connect = e.target.closest("[data-connect]");
    if (connect) {
      this.addConnection(thought.id, connect.dataset.connect);
      this.chrome.renderEditorMeta(thought);
      document.getElementById("connect-picker").hidden = true;
      return;
    }
    const open = e.target.closest("[data-open]");
    if (open) {
      this.focusThought(open.dataset.open, true);
      return;
    }
    const remove = e.target.closest("[data-remove-connection]");
    if (remove) {
      this.record("disconnect");
      this.connections = this.connections.filter((c) => c.id !== remove.dataset.removeConnection);
      this.chrome.renderEditorMeta(thought);
      this.persist();
      this.renderer.markDirty();
      return;
    }
    const swatch = e.target.closest("[data-color]");
    if (swatch) {
      this.record("color");
      thought.color = swatch.dataset.color;
      thought.updatedAt = now();
      this.chrome.renderEditorMeta(thought);
      this.persist();
      this.renderer.markDirty();
      return;
    }
    if (e.target.id === "editor-image") this.chrome.pickImage();
    if (e.target.id === "editor-link") {
      const url = prompt("Attach a URL", thought.url || "https://");
      if (url != null) {
        thought.url = url.trim();
        thought.updatedAt = now();
        this.persist();
      }
    }
    if (e.target.id === "editor-fav") {
      thought.favorite = !thought.favorite;
      this.chrome.renderEditorMeta(thought);
      this.persist();
      this.renderer.markDirty();
    }
    if (e.target.id === "editor-more-btn") {
      const more = document.getElementById("editor-more");
      more.hidden = !more.hidden;
    }
    const more = e.target.closest("[data-more]");
    if (more) this.moreAction(more.dataset.more, thought);
    if (e.target.id === "more-font" || e.target.id === "more-tags" || e.target.id === "more-url") return;
  }

  moreAction(action, thought) {
    if (action === "duplicate") this.duplicateSelected();
    if (action === "important") {
      thought.important = !thought.important;
      this.persist();
    }
    if (action === "project") this.convertToProject(thought.id);
    if (action === "child") this.createChild(thought.id);
    if (action === "archive") {
      thought.archived = true;
      this.closeEditor(true);
      this.rebuildIndex();
      this.persist();
    }
    if (action === "trash") this.trashSelected();
    if (action === "resize") {
      const size = prompt("Width and height, e.g. 240x150. Leave blank to restore default.", `${Math.round(thought.width)}x${Math.round(thought.height)}`);
      if (size == null) return;
      if (!size.trim()) {
        thought.width = DEFAULT_WIDTH;
        thought.height = DEFAULT_HEIGHT;
        thought.scale = 1;
      } else {
        const [w, h] = size.toLowerCase().split("x").map(Number);
        if (w) thought.width = clamp(w, MIN_WIDTH, MAX_SIZE);
        if (h) thought.height = clamp(h, MIN_HEIGHT, MAX_SIZE);
      }
      this.persist();
      this.renderer.markDirty();
    }
  }

  addConnection(sourceId, targetId, extra) {
    if (!sourceId || !targetId || sourceId === targetId) return null;
    const directed = Boolean(extra && extra.directed);
    const key = connectionKey(sourceId, targetId, directed);
    const exists = this.connections.some((c) => connectionKey(c.sourceId, c.targetId, c.directed) === key);
    if (exists) {
      this.chrome.toast("Those thoughts are already connected.");
      return null;
    }
    this.record("connect");
    const connection = createConnection({ sourceId, targetId, ...(extra || {}) });
    this.connections.push(connection);
    this.persist();
    this.renderer.markDirty();
    return connection;
  }

  finishConnect(live, e) {
    const target = this.hitThought(e.clientX, e.clientY);
    if (target && target.id !== live.id) {
      this.addConnection(live.id, target.id);
      return;
    }
    const world = this.camera.screenToWorld(e.clientX, e.clientY, this.view);
    const created = this.createThoughtAt(world.x, world.y, {}, true);
    this.addConnection(live.id, created.id);
  }

  finishMarquee(marquee) {
    const x1 = Math.min(marquee.x0, marquee.x1);
    const y1 = Math.min(marquee.y0, marquee.y1);
    const x2 = Math.max(marquee.x0, marquee.x1);
    const y2 = Math.max(marquee.y0, marquee.y1);
    this.selection = new Set();
    for (const thought of this.activeThoughts()) {
      if (!this.isThoughtVisible(thought)) continue;
      const s = this.camera.worldToScreen(thought.x, thought.y, this.view);
      if (s.x >= x1 && s.x <= x2 && s.y >= y1 && s.y <= y2) this.selection.add(thought.id);
    }
    this.refreshRelated();
    this.renderer.markDirty();
  }

  onContextMenu(e) {
    e.preventDefault();
    const thought = this.hitThought(e.clientX, e.clientY);
    if (thought) {
      this.selectOnly(thought.id);
      this.openThoughtMenu(e.clientX, e.clientY, thought);
    } else {
      const connection = hitConnection(this.connections, e.clientX, e.clientY);
      if (connection) {
        this.selectedConnectionId = connection.id;
        this.chrome.openContext(e.clientX, e.clientY, [
          { label: "Edit connection", action: "edit-connection" },
          { label: "Remove connection", action: "remove-connection" }
        ]);
        this.renderer.markDirty();
        return;
      }
      this.openCanvasMenu(e.clientX, e.clientY);
    }
  }

  openThoughtMenu(x, y, thought) {
    this.chrome.openContext(x, y, [
      { label: "Edit", action: "edit" },
      { label: "Connect", action: "connect" },
      { label: "Create child", action: "child" },
      { label: "Change color", action: "color" },
      { label: "Resize", action: "resize" },
      { label: "Duplicate", action: "duplicate" },
      { label: thought.type === "project" ? "Expand / collapse project" : "Make project", action: "project" },
      { label: "Add to group", action: "group" },
      { label: thought.locked ? "Unlock position" : "Lock position", action: "lock" },
      { label: thought.favorite ? "Unfavorite" : "Favorite", action: "favorite" },
      { label: "Archive", action: "archive" },
      { label: "Move to trash", action: "trash" }
    ]);
  }

  openCanvasMenu(x, y) {
    this.lastEmptyX = x;
    this.lastEmptyY = y;
    this.chrome.openContext(x, y, [
      { label: "New thought", action: "new" },
      { label: "New project", action: "new-project" },
      { label: "Paste", action: "paste" },
      { label: "Fit all", action: "fit" },
      { label: "Return home", action: "home" },
      { label: "Canvas settings", action: "settings" }
    ]);
  }

  contextAction(action) {
    this.chrome.closeContext();
    const thought = this.selection.size === 1 ? this.thoughts.get([...this.selection][0]) : null;
    if (action === "edit" && thought) this.openEditor(thought.id);
    if (action === "connect" && thought) this.openEditor(thought.id);
    if (action === "child" && thought) this.createChild(thought.id);
    if (action === "color" && thought) this.cycleColor(thought);
    if (action === "resize" && thought) this.moreAction("resize", thought);
    if (action === "duplicate") this.duplicateSelected();
    if (action === "project" && thought) {
      if (thought.type === "project") {
        thought.collapsed = !thought.collapsed;
        this.persist();
        this.renderer.markDirty();
      } else this.convertToProject(thought.id);
    }
    if (action === "group") this.groupSelected();
    if (action === "lock" && thought) {
      thought.locked = !thought.locked;
      this.persist();
    }
    if (action === "favorite" && thought) {
      thought.favorite = !thought.favorite;
      this.persist();
      this.renderer.markDirty();
    }
    if (action === "archive" && thought) {
      thought.archived = true;
      this.clearSelection();
      this.rebuildIndex();
      this.persist();
    }
    if (action === "trash") this.trashSelected();
    if (action === "new") {
      const world = this.camera.screenToWorld(this.lastEmptyX || this.view.width / 2, this.lastEmptyY || this.view.height / 2, this.view);
      this.createThoughtAt(world.x, world.y, {}, true);
    }
    if (action === "new-project") {
      const world = this.camera.screenToWorld(this.lastEmptyX || this.view.width / 2, this.lastEmptyY || this.view.height / 2, this.view);
      const project = this.createThoughtAt(world.x, world.y, { type: "project", title: "New project" }, true);
      project.type = "project";
    }
    if (action === "paste") this.pasteClipboard();
    if (action === "fit") this.fitAll();
    if (action === "home") this.camera.returnHome();
    if (action === "settings") this.chrome.openSettings();
    if (action === "remove-connection" && this.selectedConnectionId) {
      this.record("disconnect");
      this.connections = this.connections.filter((c) => c.id !== this.selectedConnectionId);
      this.selectedConnectionId = null;
      this.persist();
      this.renderer.markDirty();
    }
    if (action === "edit-connection" && this.selectedConnectionId) {
      const connection = this.connections.find((c) => c.id === this.selectedConnectionId);
      if (!connection) return;
      const label = prompt("Connection label", connection.label || "");
      if (label != null) connection.label = label;
      const type = prompt("Type: related, parent, depends on, reference, custom", connection.type);
      if (type) connection.type = type;
      connection.directed = confirm("Make this connection directed?");
      this.persist();
      this.renderer.markDirty();
    }
  }

  cycleColor(thought) {
    const colors = ["#F5E6A8", "#CDE2CF", "#CEE1ED", "#DED5EF", "#EFCAC1", "#F2D8B7", "#EBCFD9", "#E8E5DC"];
    const i = Math.max(0, colors.indexOf(thought.color));
    thought.color = colors[(i + 1) % colors.length];
    this.persist();
    this.renderer.markDirty();
  }

  convertToProject(id) {
    const thought = this.thoughts.get(id);
    if (!thought) return;
    this.record("project");
    thought.type = "project";
    thought.collapsed = false;
    thought.updatedAt = now();
    this.persist();
    this.renderer.markDirty();
  }

  wouldCycle(childId, parentId) {
    let current = parentId;
    const seen = new Set();
    while (current) {
      if (current === childId) return true;
      if (seen.has(current)) return true;
      seen.add(current);
      const node = this.thoughts.get(current);
      current = node && node.parentId;
    }
    return false;
  }

  createChild(parentId) {
    const parent = this.thoughts.get(parentId);
    if (!parent) return;
    parent.type = "project";
    const child = this.createThoughtAt(parent.x + 220, parent.y + 40, { parentId }, true);
    if (this.wouldCycle(child.id, parentId)) child.parentId = null;
    else child.parentId = parentId;
    this.addConnection(parentId, child.id, { type: "parent", directed: true });
  }

  duplicateSelected() {
    if (!this.selection.size) return;
    this.record("duplicate");
    const created = [];
    for (const id of this.selection) {
      const thought = this.thoughts.get(id);
      if (!thought) continue;
      const copy = createThought({ ...thought, id: uid("thought"), x: thought.x + 36, y: thought.y + 36, demo: false });
      this.thoughts.set(copy.id, copy);
      created.push(copy.id);
    }
    this.selection = new Set(created);
    this.rebuildIndex();
    this.persist();
    this.renderer.markDirty();
  }

  trashSelected() {
    if (!this.selection.size) return;
    this.record("trash");
    for (const id of [...this.selection]) {
      const thought = this.thoughts.get(id);
      if (!thought) continue;
      const related = this.connections.filter((c) => c.sourceId === id || c.targetId === id);
      this.trash.push({ id: uid("trash"), thought, connections: related, deletedAt: now() });
      this.thoughts.delete(id);
      this.connections = this.connections.filter((c) => c.sourceId !== id && c.targetId !== id);
    }
    this.closeEditor(false);
    this.clearSelection();
    this.rebuildIndex();
    this.persist();
  }

  restoreTrash(trashId) {
    const index = this.trash.findIndex((item) => item.id === trashId);
    if (index < 0) return;
    const item = this.trash[index];
    this.record("restore");
    this.thoughts.set(item.thought.id, item.thought);
    for (const connection of item.connections || []) {
      if (this.thoughts.has(connection.sourceId) && this.thoughts.has(connection.targetId)) {
        this.connections.push(connection);
      }
    }
    this.trash.splice(index, 1);
    this.rebuildIndex();
    this.persist();
    this.chrome.showTrash(this.trash);
    this.renderer.markDirty();
  }

  groupSelected() {
    if (this.selection.size < 2) {
      this.chrome.toast("Select two or more thoughts to group.");
      return;
    }
    this.record("group");
    const name = prompt("Group name", "Group") || "Group";
    const group = createGroup({ name, memberIds: [...this.selection] });
    this.groups.set(group.id, group);
    for (const id of this.selection) {
      const thought = this.thoughts.get(id);
      if (thought) thought.groupId = group.id;
    }
    this.persist();
  }

  ungroupSelected() {
    this.record("ungroup");
    for (const id of this.selection) {
      const thought = this.thoughts.get(id);
      if (thought) thought.groupId = null;
    }
    this.persist();
  }

  alignSelected(axis) {
    const items = [...this.selection].map((id) => this.thoughts.get(id)).filter(Boolean);
    if (items.length < 2) return;
    this.record("align");
    if (axis === "h") {
      const y = items.reduce((s, t) => s + t.y, 0) / items.length;
      items.forEach((t) => { if (!t.locked) t.y = y; });
    } else {
      const x = items.reduce((s, t) => s + t.x, 0) / items.length;
      items.forEach((t) => { if (!t.locked) t.x = x; });
    }
    this.rebuildIndex();
    this.persist();
    this.renderer.markDirty();
  }

  distributeSelected() {
    const items = [...this.selection].map((id) => this.thoughts.get(id)).filter((t) => t && !t.locked);
    if (items.length < 3) return;
    this.record("distribute");
    items.sort((a, b) => a.x - b.x);
    const min = items[0].x;
    const max = items[items.length - 1].x;
    items.forEach((t, i) => {
      t.x = min + ((max - min) * i) / (items.length - 1);
    });
    this.rebuildIndex();
    this.persist();
    this.renderer.markDirty();
  }

  moveProjectWithChildren(id) {
    this.chrome.toast("Drag the project while children stay independent, or use group move from a multi-selection.");
    const parent = this.thoughts.get(id);
    if (!parent) return;
    const kids = this.activeThoughts().filter((t) => t.parentId === id);
    this.selection = new Set([id, ...kids.map((k) => k.id)]);
  }

  fitAll(record) {
    const thoughts = this.activeThoughts();
    if (!thoughts.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const thought of thoughts) {
      const b = thoughtBounds(thought);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    if (record !== false) this.camera.fitBounds({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }, this.view, 90);
    else {
      const bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
      const zoom = clamp(Math.min((this.view.width - 160) / Math.max(bounds.w, 80), (this.view.height - 160) / Math.max(bounds.h, 80)), 0.002, 10);
      this.camera.x = bounds.x + bounds.w / 2;
      this.camera.y = bounds.y + bounds.h / 2;
      this.camera.zoom = zoom;
      this.camera.emit();
    }
    this.saveSoon();
  }

  focusThought(id, open) {
    const thought = this.thoughts.get(id);
    if (!thought) return;
    let parentId = thought.parentId;
    while (parentId) {
      const parent = this.thoughts.get(parentId);
      if (parent) parent.collapsed = false;
      parentId = parent && parent.parentId;
    }
    this.camera.lookAt(thought.x, thought.y, Math.max(this.camera.zoom, 1));
    this.selectOnly(id);
    this.highlightId = id;
    this.chrome.closeSearch();
    this.needsFrame = true;
    this.renderer.markDirty();
    setTimeout(() => {
      this.highlightId = null;
      this.renderer.markDirty();
    }, 900);
    if (open) this.openEditor(id);
  }

  toggleSearch() {
    if (document.getElementById("search").hidden) this.chrome.openSearch();
    else this.chrome.closeSearch();
  }

  runSearch(query) {
    const q = String(query || "").trim().toLowerCase();
    const results = this.activeThoughts().filter((t) => this.matchesQuery(t, q)).slice(0, 40);
    this.chrome.renderSearch(results);
  }

  matchesQuery(thought, q) {
    if (!q) return true;
    const group = thought.groupId && this.groups.get(thought.groupId);
    const parent = thought.parentId && this.thoughts.get(thought.parentId);
    const hay = [
      thought.title,
      thought.content,
      thought.url,
      ...(thought.tags || []),
      group && group.name,
      parent && displayTitle(parent)
    ].join(" ").toLowerCase();
    return hay.includes(q);
  }

  toggleMenu() {
    this.chrome.toggleMenu();
  }

  menuAction(action) {
    if (action === "new") this.createAtCenter();
    if (action === "project") {
      const thought = this.createThoughtAt(this.camera.x, this.camera.y, { type: "project", title: "New project" }, true);
      thought.type = "project";
    }
    if (action === "combine") this.combineSelected();
    if (action === "rediscover") this.rediscover();
    if (action === "focus") this.toggleFocus();
    if (action === "layout") this.optionalLayout();
    if (action === "trash") this.chrome.showTrash(this.trash);
    if (action === "settings") this.chrome.openSettings();
    if (action === "shortcuts") this.chrome.toast("N new · Ctrl+F search · Ctrl+Z undo · Ctrl+S save · Delete trash · Space+drag pan");
    if (action === "export") exportWorkspaceJson(this.serialize());
    if (action === "export-selected") this.exportSelected(false);
    if (action === "export-project") this.exportSelected(true);
    if (action === "import-replace") this.chrome.pickFile("replace");
    if (action === "import-merge") this.chrome.pickFile("merge");
    if (action === "png") this.exportPng();
    if (action === "svg") this.exportSvg();
  }

  combineSelected() {
    const items = [...this.selection].map((id) => this.thoughts.get(id)).filter(Boolean);
    if (items.length < 2) {
      this.chrome.toast("Select two thoughts, then combine them.");
      return;
    }
    const content = items.map((t) => displayTitle(t) + ": " + (t.content || "")).join("\n\n");
    const x = items.reduce((s, t) => s + t.x, 0) / items.length;
    const y = items.reduce((s, t) => s + t.y, 0) / items.length;
    this.createThoughtAt(x, y - 40, { title: "Combined thoughts", content }, true);
  }

  rediscover() {
    const old = this.activeThoughts()
      .filter((t) => Date.now() - (t.lastOpenedAt || t.createdAt) > 21 * 86400000)
      .sort((a, b) => (a.lastOpenedAt || 0) - (b.lastOpenedAt || 0));
    this.chrome.showRediscover(old);
  }

  toggleFocus() {
    if (this.focusModeId) {
      this.focusModeId = null;
      this.camera.back();
      this.chrome.toast("Left focus mode.");
    } else if (this.selection.size === 1) {
      const id = [...this.selection][0];
      const thought = this.thoughts.get(id);
      this.focusModeId = id;
      this.camera.lookAt(thought.x, thought.y, 1.15);
      this.refreshRelated();
      this.chrome.toast("Focus mode. Unrelated thoughts are faded.");
    } else {
      this.chrome.toast("Select a thought first.");
    }
    this.renderer.markDirty();
  }

  optionalLayout() {
    const items = [...this.selection].map((id) => this.thoughts.get(id)).filter((t) => t && !t.locked);
    if (items.length < 2) {
      this.chrome.toast("Select thoughts to arrange.");
      return;
    }
    this.record("layout");
    const cx = items.reduce((s, t) => s + t.x, 0) / items.length;
    const cy = items.reduce((s, t) => s + t.y, 0) / items.length;
    items.forEach((thought, i) => {
      const angle = (Math.PI * 2 * i) / items.length;
      thought.x = cx + Math.cos(angle) * 220;
      thought.y = cy + Math.sin(angle) * 160;
    });
    this.rebuildIndex();
    this.persist();
    this.renderer.markDirty();
  }

  exportSelected(projectOnly) {
    let thoughts = [...this.selection].map((id) => this.thoughts.get(id)).filter(Boolean);
    if (projectOnly) {
      const project = thoughts.find((t) => t.type === "project") || thoughts[0];
      if (!project) return;
      const ids = new Set([project.id]);
      for (const thought of this.thoughts.values()) {
        if (thought.parentId && ids.has(thought.parentId)) ids.add(thought.id);
      }
      thoughts = [...this.thoughts.values()].filter((t) => ids.has(t.id) || t.parentId === project.id);
    }
    if (!thoughts.length) {
      this.chrome.toast("Select thoughts to export.");
      return;
    }
    const ids = new Set(thoughts.map((t) => t.id));
    exportWorkspaceJson({
      ...this.serialize(),
      thoughts,
      connections: this.connections.filter((c) => ids.has(c.sourceId) && ids.has(c.targetId))
    }, "doodlemind-selection.json");
  }

  exportPng() {
    this.renderer.draw(this);
    this.canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, "doodlemind-canvas.png");
    });
  }

  exportSvg() {
    const thoughts = this.activeThoughts();
    if (!thoughts.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const thought of thoughts) {
      const b = thoughtBounds(thought);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    const svg = exportMapSvg(thoughts, this.connections, { x: minX, y: minY, w: maxX - minX, h: maxY - minY });
    downloadBlob(new Blob([svg], { type: "image/svg+xml" }), "doodlemind-map.svg");
  }

  async onImportFile(file, mode) {
    if (!file) return;
    try {
      const data = JSON.parse(await readFileAsText(file));
      const check = validateImport(data);
      if (!check.ok) {
        this.chrome.toast(check.reason);
        return;
      }
      const incoming = normalizeImport(data);
      if (mode === "merge") {
        this.record("merge");
        const merged = mergeWorkspaces(this.serialize(), incoming);
        this.hydrate({ ...this.serialize(), ...merged, metadata: { ...this.metadata, workspaceKind: "user" } });
      } else {
        if (!confirm("Replace the current workspace with this backup?")) return;
        this.record("import");
        this.hydrate({
          ...incoming,
          settings: incoming.settings || this.settings,
          metadata: { ...this.metadata, workspaceKind: "user", demoDismissed: true }
        });
      }
      this.rebuildIndex();
      await this.persist();
      this.renderer.markDirty();
      this.chrome.toast("Backup loaded.");
    } catch (err) {
      this.chrome.toast("The backup could not be read.");
    }
  }

  async onImageFile(file) {
    const thought = this.thoughts.get(this.editorId);
    if (!file || !thought) return;
    if (file.size > 1_800_000) {
      this.chrome.toast("Please choose an image smaller than 1.8 MB.");
      return;
    }
    const dataUrl = await readFileAsDataUrl(file);
    if (!dataUrl.startsWith("data:image/")) {
      this.chrome.toast("That file is not an image.");
      return;
    }
    const attachment = { id: uid("attachment"), name: file.name, type: file.type, dataUrl };
    this.attachments.set(attachment.id, attachment);
    thought.imageId = attachment.id;
    thought.attachments = [...(thought.attachments || []), attachment.id];
    thought.updatedAt = now();
    await this.persist();
    this.renderer.markDirty();
  }

  updateSetting(name, value) {
    if (name === "connectionOpacity" || name === "defaultFontSize" || name === "animation") value = Number(value);
    this.settings[name] = value;
    this.applyTheme();
    this.persist();
    this.renderer.markDirty();
  }

  startEmpty() {
    this.record("empty");
    this.thoughts.clear();
    this.connections = [];
    this.groups.clear();
    this.trash = [];
    this.metadata.workspaceKind = "empty";
    this.metadata.demoDismissed = true;
    this.chrome.showFirstRun(false);
    this.camera.restore({ x: 0, y: 0, zoom: 1 });
    this.rebuildIndex();
    this.persist();
    this.renderer.markDirty();
  }

  keepDemo() {
    this.metadata.demoDismissed = true;
    this.chrome.showFirstRun(false);
    this.persist();
  }

  onKeyDown(e) {
    if (isTypingTarget(e.target)) {
      if (e.key === "Escape") {
        e.target.blur();
        if (this.editorId) this.closeEditor(true);
      }
      return;
    }
    if (e.code === "Space") {
      this.spaceDown = true;
      e.preventDefault();
    }
    if (e.key === "Escape") {
      if (this.editorId) this.closeEditor(true);
      this.chrome.closeSearch();
      this.chrome.closeMenu();
      this.chrome.closeSettings();
      this.chrome.closeContext();
      this.live = {};
      this.clearSelection();
      if (this.focusModeId) this.toggleFocus();
    }
    if ((e.key === "Delete" || e.key === "Backspace") && this.selection.size) {
      e.preventDefault();
      this.trashSelected();
    }
    if (isMod(e) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    }
    if (isMod(e) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      this.redo();
    }
    if (isMod(e) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      this.chrome.openSearch();
    }
    if (isMod(e) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      this.duplicateSelected();
    }
    if (isMod(e) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      this.persist();
      this.chrome.toast("Saved.");
    }
    if (!isMod(e) && e.key.toLowerCase() === "n") this.createAtCenter();
    if (e.key === "Backspace" && this.camera) {
      /* history navigation */
    }
    if (e.altKey && e.key === "ArrowLeft") this.goBack();
    if (e.altKey && e.key === "ArrowRight") this.goForward();
  }

  undo() {
    const entry = this.history.undo(this.snapshotHistory());
    if (entry) this.applyHistory(entry.state);
  }

  redo() {
    const entry = this.history.redo(this.snapshotHistory());
    if (entry) this.applyHistory(entry.state);
  }

  pasteClipboard() {
    if (!this.clipboard) {
      this.chrome.toast("Nothing to paste.");
      return;
    }
    this.record("paste");
    const copy = createThought({ ...this.clipboard, id: uid("thought"), x: this.camera.x, y: this.camera.y, demo: false });
    this.thoughts.set(copy.id, copy);
    this.rebuildIndex();
    this.persist();
  }

  afterDraw() {
    const thought = this.selection.size === 1 ? this.thoughts.get([...this.selection][0]) : null;
    if (thought && !this.clipboard) this.clipboard = thought;
    if (thought) this.clipboard = { ...thought };
  }

  async migratePayload(payload) {
    const migrated = migrateLegacyData(payload);
    const check = validateMigration(payload, migrated);
    return { migrated, check };
  }

  async seedPerformance(count) {
    this.record("perf");
    const cols = Math.ceil(Math.sqrt(count));
    for (let i = 0; i < count; i++) {
      const thought = createThought({
        id: "perf-" + i,
        title: "Perf " + i,
        content: "Temporary performance thought " + i,
        x: (i % cols) * 280,
        y: Math.floor(i / cols) * 180,
        color: ["#F5E6A8", "#CDE2CF", "#CEE1ED"][i % 3],
        tags: ["performance-temp"]
      });
      this.thoughts.set(thought.id, thought);
    }
    this.rebuildIndex();
    this.renderer.markDirty();
  }

  async clearPerformance() {
    for (const id of [...this.thoughts.keys()]) {
      if (String(id).startsWith("perf-")) this.thoughts.delete(id);
    }
    this.connections = this.connections.filter((c) => !String(c.sourceId).startsWith("perf-") && !String(c.targetId).startsWith("perf-"));
    this.rebuildIndex();
    this.renderer.markDirty();
    await this.persist();
  }
}

window.addEventListener("pointerdown", (e) => {
  const app = window.DoodleMind;
  if (!app) return;
}, true);
