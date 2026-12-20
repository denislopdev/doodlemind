import { displayTitle } from "../data/model.js";
import { aggregateConnections, clusterThoughts } from "../spatial/clustering.js";
import { representationFor, shouldCluster, zoomLevelFromValue } from "../spatial/semantic.js";
import { clamp, thoughtBounds } from "../utils/helpers.js";

export class Renderer {
  constructor(canvas, cardsEl) {
    this.canvas = canvas;
    this.cardsEl = cardsEl;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.dirty = true;
    this.running = false;
    this.cardNodes = new Map();
    this.level = "normal";
    this.clusters = [];
    this.lastDraw = 0;
    this.fps = 60;
    this.frames = 0;
    this.fpsStamp = performance.now();
  }

  markDirty() {
    this.dirty = true;
    if (!this.running) this.loop();
  }

  loop() {
    this.running = true;
    const tick = (now) => {
      const app = this.app;
      let animating = false;
      if (app) animating = app.camera.tick(now) || app.needsFrame;
      if (this.dirty || animating) {
        this.draw(app);
        this.dirty = false;
      }
      this.frames += 1;
      if (now - this.fpsStamp > 500) {
        this.fps = (this.frames * 1000) / (now - this.fpsStamp);
        this.frames = 0;
        this.fpsStamp = now;
      }
      if (this.dirty || animating || (app && app.camera.anim)) {
        requestAnimationFrame(tick);
      } else {
        this.running = false;
      }
    };
    requestAnimationFrame(tick);
  }

  resize(view) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(1, Math.floor(view.width * dpr));
    const h = Math.max(1, Math.floor(view.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.style.width = view.width + "px";
      this.canvas.style.height = view.height + "px";
    }
    this.dpr = dpr;
  }

  draw(app) {
    if (!app) return;
    const view = app.view;
    this.resize(view);
    const ctx = this.ctx;
    const dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const theme = app.settings.theme === "dark" ? darkTheme() : paperTheme();
    ctx.fillStyle = theme.paper;
    ctx.fillRect(0, 0, view.width, view.height);
    if (app.settings.texture) drawTexture(ctx, view, theme);
    if (app.settings.grid) drawGrid(ctx, app, view, theme);

    const visible = app.visibleThoughts();
    this.level = app.settings.semanticZoom
      ? zoomLevelFromValue(app.camera.zoom, this.level)
      : (app.camera.zoom < 0.3 ? "node" : "normal");

    const clusterMode = shouldCluster(this.level, app.settings.semanticZoom);
    this.clusters = [];
    if (clusterMode) {
      this.clusters = clusterThoughts(visible, app.camera, view, {
        cell: this.level === "overview" ? 180 : 130
      });
      this.hideAllCards();
      if (app.settings.connections) this.drawClusterLinks(ctx, app, theme);
      this.drawClusters(ctx, app, theme);
    } else {
      if (app.settings.connections) this.drawConnections(ctx, app, visible, theme);
      this.drawThoughts(ctx, app, visible, theme);
    }
    this.drawInteraction(ctx, app, theme);
    app.afterDraw && app.afterDraw();
  }

  hideAllCards() {
    for (const node of this.cardNodes.values()) node.hidden = true;
  }

  drawThoughts(ctx, app, visible, theme) {
    const used = new Set();
    const selected = app.selection;
    for (const thought of visible) {
      const repr = representationFor(thought, app.camera.zoom, this.level, app.settings.semanticZoom);
      const screen = app.camera.worldToScreen(thought.x, thought.y, app.view);
      const w = thought.width * (thought.scale || 1) * app.camera.zoom;
      const h = thought.height * (thought.scale || 1) * app.camera.zoom;
      const faded = app.isFaded(thought);
      if (repr === "normal" || repr === "detailed") {
        const card = this.ensureCard(thought.id);
        used.add(thought.id);
        this.paintCard(card, thought, screen, w, h, repr, app, faded);
      } else {
        this.drawLodShape(ctx, thought, screen, w, h, repr, app, theme, faded);
      }
    }
    for (const [id, node] of this.cardNodes) {
      if (!used.has(id)) node.hidden = true;
    }
    if (selected.size) this.drawSelection(ctx, app, theme);
  }

  ensureCard(id) {
    let node = this.cardNodes.get(id);
    if (!node) {
      node = document.createElement("article");
      node.className = "thought-card";
      node.dataset.id = id;
      node.innerHTML = `<div class="thought-kicker"></div><h3 class="thought-title" dir="auto"></h3><p class="thought-preview" dir="auto"></p><img class="thought-image" alt="" hidden />`;
      this.cardsEl.appendChild(node);
      this.cardNodes.set(id, node);
    }
    node.hidden = false;
    return node;
  }

  paintCard(card, thought, screen, w, h, repr, app, faded) {
    card.style.width = Math.max(48, w) + "px";
    card.style.height = Math.max(36, h) + "px";
    card.style.transform = `translate(${screen.x - w / 2}px, ${screen.y - h / 2}px)`;
    card.style.background = thought.color;
    card.style.opacity = faded ? "0.38" : memoryOpacity(thought, app);
    card.style.fontSize = Math.max(11, (thought.fontSize || 16) * Math.min(app.camera.zoom, 1.25)) + "px";
    card.classList.toggle("is-selected", app.selection.has(thought.id));
    card.classList.toggle("is-related", app.relatedIds.has(thought.id));
    card.classList.toggle("is-project", thought.type === "project");
    card.classList.toggle("is-favorite", thought.favorite);
    card.classList.toggle("is-locked", thought.locked);
    card.classList.toggle("is-highlight", app.highlightId === thought.id);
    card.querySelector(".thought-kicker").textContent = thought.type === "project"
      ? (thought.collapsed ? "project · collapsed" : "project")
      : (thought.favorite ? "favorite" : "");
    card.querySelector(".thought-title").textContent = displayTitle(thought);
    const preview = card.querySelector(".thought-preview");
    if (repr === "detailed") {
      preview.hidden = false;
      preview.textContent = thought.content || "";
    } else {
      preview.hidden = false;
      preview.textContent = thought.content || "";
    }
    const img = card.querySelector(".thought-image");
    const attachment = thought.imageId && app.attachments.get(thought.imageId);
    if (attachment && attachment.dataUrl && repr === "detailed") {
      img.hidden = false;
      img.src = attachment.dataUrl;
    } else {
      img.hidden = true;
      img.removeAttribute("src");
    }
  }

  drawLodShape(ctx, thought, screen, w, h, repr, app, theme, faded) {
    ctx.save();
    ctx.globalAlpha = (faded ? 0.35 : 1) * memoryOpacity(thought, app);
    if (repr === "node") {
      const r = Math.max(7, Math.min(22, 10 + (thought.important ? 6 : 0) + (thought.type === "project" ? 4 : 0)));
      ctx.beginPath();
      ctx.fillStyle = thought.color;
      ctx.strokeStyle = app.selection.has(thought.id) ? theme.ink : "rgba(48,51,47,0.28)";
      ctx.lineWidth = app.selection.has(thought.id) ? 2 : 1;
      ctx.arc(screen.x, screen.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (r > 12 && app.camera.zoom > 0.12) {
        ctx.fillStyle = theme.ink;
        ctx.font = "12px 'Noto Sans', sans-serif";
        ctx.textAlign = "center";
        const title = displayTitle(thought);
        ctx.fillText(title.length > 16 ? title.slice(0, 15) + "…" : title, screen.x, screen.y + r + 14);
      }
    } else {
      const ww = Math.max(36, Math.min(w, 160));
      const hh = Math.max(22, Math.min(h, 48));
      roundRect(ctx, screen.x - ww / 2, screen.y - hh / 2, ww, hh, 12);
      ctx.fillStyle = thought.color;
      ctx.fill();
      ctx.strokeStyle = app.selection.has(thought.id) ? theme.ink : "rgba(48,51,47,0.22)";
      ctx.stroke();
      ctx.fillStyle = theme.ink;
      ctx.font = "13px 'Caveat', 'Noto Sans Hebrew', 'Noto Sans', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const title = displayTitle(thought);
      const fitted = ellipsizeToWidth(ctx, title, Math.max(8, ww - 20));
      ctx.save();
      roundRect(ctx, screen.x - ww / 2, screen.y - hh / 2, ww, hh, 12);
      ctx.clip();
      ctx.fillText(fitted, screen.x, screen.y);
      ctx.restore();
    }
    ctx.restore();
  }

  drawConnections(ctx, app, visible, theme) {
    const ids = new Set(visible.map((t) => t.id));
    ctx.save();
    ctx.lineCap = "round";
    ctx.globalAlpha = app.settings.connectionOpacity;
    for (const connection of app.connections) {
      const a = app.thoughts.get(connection.sourceId);
      const b = app.thoughts.get(connection.targetId);
      if (!a || !b) continue;
      if (!ids.has(a.id) && !ids.has(b.id)) continue;
      if (!app.isThoughtVisible(a) || !app.isThoughtVisible(b)) continue;
      const selected = app.selection.has(a.id) || app.selection.has(b.id) || app.selectedConnectionId === connection.id;
      const faded = app.selection.size && !selected;
      this.strokeConnection(ctx, app, a, b, connection, selected, faded, theme);
    }
    ctx.restore();
  }

  strokeConnection(ctx, app, a, b, connection, selected, faded, theme) {
    const p1 = edgePoint(a, b, app);
    const p2 = edgePoint(b, a, app);
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const bend = Math.min(28, 10 + len * 0.04);
    const cx = mx + (-dy / len) * bend;
    const cy = my + (dx / len) * bend;
    ctx.beginPath();
    ctx.globalAlpha = faded ? app.settings.connectionOpacity * 0.28 : app.settings.connectionOpacity;
    ctx.strokeStyle = selected ? theme.ink : (connection.color || theme.line);
    ctx.lineWidth = selected ? 2.1 : 1.25;
    if (connection.dashed) ctx.setLineDash([5, 5]);
    else ctx.setLineDash([]);
    ctx.moveTo(p1.x, p1.y);
    ctx.quadraticCurveTo(cx, cy, p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (connection.directed) {
      const ang = Math.atan2(p2.y - cy, p2.x - cx);
      ctx.beginPath();
      ctx.moveTo(p2.x, p2.y);
      ctx.lineTo(p2.x - Math.cos(ang - 0.4) * 9, p2.y - Math.sin(ang - 0.4) * 9);
      ctx.moveTo(p2.x, p2.y);
      ctx.lineTo(p2.x - Math.cos(ang + 0.4) * 9, p2.y - Math.sin(ang + 0.4) * 9);
      ctx.stroke();
    }
    if (selected && connection.label) {
      ctx.fillStyle = theme.ink;
      ctx.font = "12px 'Patrick Hand', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(connection.label, cx, cy - 6);
    }
    connection._hit = { p1, p2, cx, cy };
  }

  drawClusterLinks(ctx, app, theme) {
    const links = aggregateConnections(app.connections, this.clusters);
    ctx.save();
    ctx.strokeStyle = theme.line;
    ctx.globalAlpha = app.settings.connectionOpacity * 0.8;
    ctx.lineWidth = 1.2;
    for (const link of links) {
      if (!link.source || !link.target) continue;
      ctx.beginPath();
      ctx.moveTo(link.source.sx, link.source.sy);
      const mx = (link.source.sx + link.target.sx) / 2;
      const my = (link.source.sy + link.target.sy) / 2 - 16;
      ctx.quadraticCurveTo(mx, my, link.target.sx, link.target.sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawClusters(ctx, app, theme) {
    for (const cluster of this.clusters) {
      const r = clamp(18 + Math.sqrt(cluster.count) * 7, 22, 64);
      ctx.beginPath();
      ctx.fillStyle = cluster.color;
      ctx.strokeStyle = "rgba(48,51,47,0.28)";
      ctx.lineWidth = 1.2;
      ctx.arc(cluster.sx, cluster.sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.ink;
      ctx.textAlign = "center";
      ctx.font = "600 13px 'Noto Sans', sans-serif";
      ctx.fillText(String(cluster.count), cluster.sx, cluster.sy + 4);
      ctx.font = "15px 'Caveat', 'Noto Sans', sans-serif";
      ctx.fillText(cluster.name, cluster.sx, cluster.sy - r - 8);
      cluster.r = r;
    }
  }

  drawSelection(ctx, app, theme) {
    if (app.selection.size !== 1) {
      for (const id of app.selection) {
        const thought = app.thoughts.get(id);
        if (!thought) continue;
        const b = screenBounds(thought, app);
        ctx.strokeStyle = theme.ink;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6);
      }
      return;
    }
    const thought = app.thoughts.get([...app.selection][0]);
    if (!thought || app.camera.zoom < 0.18) return;
    const b = screenBounds(thought, app);
    ctx.save();
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
    const handles = resizeHandles(b);
    ctx.fillStyle = "#fff";
    for (const handle of handles) {
      ctx.beginPath();
      ctx.rect(handle.x - 4, handle.y - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
    }
    const connectors = connectionHandles(b);
    ctx.fillStyle = theme.paper;
    for (const handle of connectors) {
      ctx.beginPath();
      ctx.arc(handle.x, handle.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawInteraction(ctx, app, theme) {
    const live = app.live;
    if (live.marquee) {
      const m = live.marquee;
      ctx.save();
      ctx.strokeStyle = theme.ink;
      ctx.fillStyle = "rgba(48,51,47,0.06)";
      ctx.lineWidth = 1;
      const x = Math.min(m.x0, m.x1);
      const y = Math.min(m.y0, m.y1);
      ctx.fillRect(x, y, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
      ctx.strokeRect(x, y, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
      ctx.restore();
    }
    if (live.connect) {
      ctx.save();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(live.connect.x0, live.connect.y0);
      ctx.quadraticCurveTo((live.connect.x0 + live.connect.x1) / 2, live.connect.y0 - 20, live.connect.x1, live.connect.y1);
      ctx.stroke();
      ctx.restore();
    }
  }

  hitCluster(sx, sy) {
    for (const cluster of this.clusters) {
      if (Math.hypot(cluster.sx - sx, cluster.sy - sy) <= (cluster.r || 24) + 4) return cluster;
    }
    return null;
  }
}

function paperTheme() {
  return { paper: "#F7F5EF", ink: "#30332F", line: "#8B8D83", grid: "rgba(90, 92, 84, 0.16)" };
}

function darkTheme() {
  return { paper: "#1d1f1c", ink: "#eceae3", line: "#9aa094", grid: "rgba(220, 220, 210, 0.12)" };
}

function drawTexture(ctx, view, theme) {
  ctx.save();
  ctx.globalAlpha = 0.045;
  ctx.fillStyle = theme.ink;
  for (let i = 0; i < 80; i++) {
    const x = (i * 97) % view.width;
    const y = (i * 53) % view.height;
    ctx.fillRect(x, y, 1.2, 1.2);
  }
  ctx.restore();
}

function drawGrid(ctx, app, view, theme) {
  const zoom = app.camera.zoom;
  let step = 48;
  while (step * zoom < 18) step *= 2;
  while (step * zoom > 72) step /= 2;
  const origin = app.camera.worldToScreen(0, 0, view);
  const startX = origin.x % (step * zoom);
  const startY = origin.y % (step * zoom);
  ctx.save();
  ctx.fillStyle = theme.grid;
  for (let x = startX; x < view.width; x += step * zoom) {
    for (let y = startY; y < view.height; y += step * zoom) {
      ctx.fillRect(x, y, 1.15, 1.15);
    }
  }
  ctx.restore();
}

function memoryOpacity(thought, app) {
  if (!app.settings.memoryMode) return thought.archived ? 0.55 : 1;
  if (thought.favorite) return 1;
  const ageDays = (Date.now() - (thought.lastOpenedAt || thought.createdAt)) / 86400000;
  const recency = clamp(1 - ageDays / 90, 0.45, 1);
  const visits = clamp(0.7 + (thought.openCount || 0) * 0.04, 0.7, 1);
  return Math.min(recency, visits);
}

function ellipsizeToWidth(ctx, text, maxWidth) {
  const value = String(text || "");
  if (maxWidth <= 0) return "";
  if (ctx.measureText(value).width <= maxWidth) return value;
  const ellipsis = "…";
  if (ctx.measureText(ellipsis).width > maxWidth) return "";
  let low = 0;
  let high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = value.slice(0, mid).trimEnd() + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return low <= 0 ? ellipsis : value.slice(0, low).trimEnd() + ellipsis;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function screenBounds(thought, app) {
  const b = thoughtBounds(thought);
  const tl = app.camera.worldToScreen(b.x, b.y, app.view);
  return { x: tl.x, y: tl.y, w: b.w * app.camera.zoom, h: b.h * app.camera.zoom };
}

export function resizeHandles(b) {
  const xs = [b.x, b.x + b.w / 2, b.x + b.w];
  const ys = [b.y, b.y + b.h / 2, b.y + b.h];
  const handles = [];
  for (const y of ys) {
    for (const x of xs) {
      if (x === xs[1] && y === ys[1]) continue;
      handles.push({ x, y });
    }
  }
  return handles;
}

export function connectionHandles(b) {
  const gap = 14;
  return [
    { x: b.x + b.w / 2, y: b.y - gap, side: "n" },
    { x: b.x + b.w + gap, y: b.y + b.h / 2, side: "e" },
    { x: b.x + b.w / 2, y: b.y + b.h + gap, side: "s" },
    { x: b.x - gap, y: b.y + b.h / 2, side: "w" }
  ];
}

export function edgePoint(from, to, app) {
  const b = screenBounds(from, app);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const target = app.camera.worldToScreen(to.x, to.y, app.view);
  const dx = target.x - cx;
  const dy = target.y - cy;
  const hw = Math.max(8, b.w / 2);
  const hh = Math.max(8, b.h / 2);
  const scale = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh, 0.0001);
  return { x: cx + dx * scale, y: cy + dy * scale };
}

export function hitConnection(connections, sx, sy) {
  for (let i = connections.length - 1; i >= 0; i--) {
    const c = connections[i];
    if (!c._hit) continue;
    const { p1, p2, cx, cy } = c._hit;
    for (let t = 0; t <= 1; t += 0.08) {
      const x = (1 - t) * (1 - t) * p1.x + 2 * (1 - t) * t * cx + t * t * p2.x;
      const y = (1 - t) * (1 - t) * p1.y + 2 * (1 - t) * t * cy + t * t * p2.y;
      if (Math.hypot(x - sx, y - sy) < 7) return c;
    }
  }
  return null;
}
