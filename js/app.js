(function () {
  const STORAGE_KEY = "doodlemind-diary-v1";
  const DAY = 24 * 60 * 60 * 1000;
  const S = window.DoodleSemantics;

  const stage = document.getElementById("stage");
  const world = document.getElementById("world");
  const linksSvg = document.getElementById("links");
  const notesEl = document.getElementById("notes");
  const clustersEl = document.getElementById("clusters");
  const graphCanvas = document.getElementById("graph");
  const composer = document.getElementById("composer");
  const thoughtInput = document.getElementById("thought");
  const whisperEl = document.getElementById("whisper");
  const pencilEl = document.getElementById("pencil");
  const panel = document.getElementById("panel");
  const forgottenBox = document.getElementById("forgotten");
  const hintEl = document.getElementById("hint");

  const state = {
    notes: [],
    links: [],
    camera: { x: 0, y: 0, zoom: 1 },
    mode: "map",
    selectedId: null,
    combineFrom: null,
    combining: false,
    draggingNote: null,
    panning: false,
    panStart: null,
    pointers: new Map(),
    pinch: null,
    whisperTimer: 0,
    graph: {
      yaw: 0.4,
      pitch: 0.25,
      dist: 640,
      dragging: false,
      lastX: 0,
      lastY: 0,
      startX: 0,
      startY: 0,
      hoverId: null
    }
  };

  function uid() {
    return "n" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function now() {
    return Date.now();
  }

  function daysAgo(n) {
    return now() - n * DAY;
  }

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashId(id) {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function whisper(text) {
    whisperEl.textContent = text;
    whisperEl.classList.add("is-on");
    clearTimeout(state.whisperTimer);
    state.whisperTimer = setTimeout(() => whisperEl.classList.remove("is-on"), 4200);
  }

  function save() {
    const payload = {
      notes: state.notes,
      links: state.links,
      camera: state.camera,
      savedAt: now()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.notes)) return false;
      state.notes = data.notes;
      state.links = Array.isArray(data.links) ? data.links : [];
      if (data.camera) state.camera = { ...state.camera, ...data.camera };
      return state.notes.length > 0;
    } catch (err) {
      return false;
    }
  }

  function seedDiary() {
    const samples = [
      { text: "Sunday: the bread finally cracked open the right way.", days: 2 },
      { text: "I want quieter mornings. Coffee on the balcony before the day starts.", days: 1 },
      { text: "Call mom this weekend and ask about the garden tomatoes.", days: 3 },
      { text: "The balcony plants need water, and I still want tomatoes this summer.", days: 4 },
      { text: "Sketch a small weekend project: a wooden shelf by the window.", days: 5 },
      { text: "Feeling scattered. Writing things down so they stop circling.", days: 1 },
      { text: "March note: learn three songs on the guitar before summer.", days: 86 },
      { text: "Old scrap: practice guitar for twenty minutes after dinner.", days: 70 }
    ];
    state.notes = samples.map((sample, i) => makeNote(sample.text, {
      createdAt: daysAgo(sample.days),
      lastOpenedAt: daysAgo(sample.days),
      seedIndex: i
    }));
    rebuildLinks();
    layoutClusters(true);
    save();
  }

  function makeNote(text, extra) {
    const analysis = S.analyze(text);
    const createdAt = extra && extra.createdAt ? extra.createdAt : now();
    return {
      id: uid(),
      text: text.trim(),
      kind: extra && extra.kind ? extra.kind : "thought",
      title: extra && extra.title ? extra.title : "",
      memberIds: extra && extra.memberIds ? extra.memberIds : [],
      keywords: analysis.keywords,
      themes: analysis.themes,
      theme: analysis.theme,
      themeLabel: analysis.themeLabel,
      wash: analysis.wash,
      x: extra && extra.x != null ? extra.x : 0,
      y: extra && extra.y != null ? extra.y : 0,
      tilt: extra && extra.tilt != null ? extra.tilt : (Math.random() * 4 - 2),
      createdAt,
      lastOpenedAt: extra && extra.lastOpenedAt ? extra.lastOpenedAt : createdAt,
      visits: extra && extra.visits ? extra.visits : 0
    };
  }

  function isForgotten(note) {
    return now() - (note.lastOpenedAt || note.createdAt) > 21 * DAY;
  }

  function noteById(id) {
    return state.notes.find((n) => n.id === id);
  }

  function rebuildLinks() {
    const links = [];
    const seen = new Set();
    for (const note of state.notes) {
      const related = S.findRelated(note, state.notes, 4);
      for (const row of related) {
        const a = note.id < row.other.id ? note.id : row.other.id;
        const b = note.id < row.other.id ? row.other.id : note.id;
        const key = a + ":" + b;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({
          a,
          b,
          reason: S.linkReason(note, row.other, row.shared),
          score: row.score
        });
      }
    }
    state.links = links;
  }

  function relatedOf(id) {
    return state.links
      .filter((link) => link.a === id || link.b === id)
      .map((link) => {
        const otherId = link.a === id ? link.b : link.a;
        return { note: noteById(otherId), reason: link.reason, score: link.score };
      })
      .filter((row) => row.note);
  }

  function themeGroups() {
    const groups = new Map();
    for (const note of state.notes) {
      const key = note.theme || "misc";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(note);
    }
    return [...groups.entries()].map(([theme, members]) => ({
      theme,
      members,
      label: S.THEME_LABEL[theme] || S.THEME_LABEL.misc
    }));
  }

  function layoutClusters(instant) {
    const clusters = themeGroups();
    const radius = Math.max(300, 180 + clusters.length * 28);
    clusters.forEach((cluster, i) => {
      const angle = (Math.PI * 2 * i) / Math.max(clusters.length, 1) - Math.PI / 2;
      const cx = Math.cos(angle) * radius;
      const cy = Math.sin(angle) * radius * 0.72;
      const cols = Math.max(1, Math.ceil(Math.sqrt(cluster.members.length)));
      cluster.members.forEach((note, j) => {
        if (note.pinned) return;
        const col = j % cols;
        const row = Math.floor(j / cols);
        const tx = cx + (col - (cols - 1) / 2) * 292;
        const ty = cy + (row - (Math.ceil(cluster.members.length / cols) - 1) / 2) * 186;
        if (instant || (note.x === 0 && note.y === 0)) {
          note.x = tx;
          note.y = ty;
        } else {
          note.tx = tx;
          note.ty = ty;
        }
      });
    });
    separateNotes();
  }

  function separateNotes() {
    for (let step = 0; step < 28; step++) {
      for (let i = 0; i < state.notes.length; i++) {
        for (let j = i + 1; j < state.notes.length; j++) {
          const a = state.notes[i];
          const b = state.notes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const overlapX = 268 - Math.abs(dx);
          const overlapY = 172 - Math.abs(dy);
          if (overlapX > 0 && overlapY > 0) {
            if (overlapX < overlapY) {
              const push = (overlapX / 2 + 2) * (dx < 0 ? -1 : 1);
              if (!a.pinned) a.x -= push;
              if (!b.pinned) b.x += push;
            } else {
              const push = (overlapY / 2 + 2) * (dy < 0 ? -1 : 1);
              if (!a.pinned) a.y -= push;
              if (!b.pinned) b.y += push;
            }
          }
        }
      }
    }
  }

  function fitView() {
    if (!state.notes.length) return;
    const padX = 180;
    const padY = 130;
    const minX = Math.min(...state.notes.map((n) => n.x)) - padX;
    const maxX = Math.max(...state.notes.map((n) => n.x)) + padX;
    const minY = Math.min(...state.notes.map((n) => n.y)) - padY;
    const maxY = Math.max(...state.notes.map((n) => n.y)) + padY;
    const narrow = stage.clientWidth < 760;
    const zoom = clamp(
      Math.min(
        (stage.clientWidth - (narrow ? 24 : 80)) / (maxX - minX),
        (stage.clientHeight - (narrow ? 360 : 340)) / (maxY - minY)
      ),
      narrow ? 0.32 : 0.55,
      1.12
    );
    state.camera.zoom = zoom;
    state.camera.x = -((minX + maxX) / 2) * zoom;
    state.camera.y = -((minY + maxY) / 2) * zoom - (narrow ? 36 : 108);
    applyCamera();
  }

  function placeNearRelated(note) {
    const related = S.findRelated(note, state.notes.filter((n) => n.id !== note.id), 3);
    if (!related.length) {
      const angle = Math.random() * Math.PI * 2;
      note.x = Math.cos(angle) * 160;
      note.y = Math.sin(angle) * 120;
      return;
    }
    let x = 0;
    let y = 0;
    let w = 0;
    for (const row of related) {
      x += row.other.x * row.score;
      y += row.other.y * row.score;
      w += row.score;
    }
    note.x = x / w + (Math.random() * 80 - 40);
    note.y = y / w + 130 + Math.random() * 30;
  }

  function applyCamera() {
    const { x, y, zoom } = state.camera;
    const cx = stage.clientWidth / 2;
    const cy = stage.clientHeight / 2;
    world.style.transform = `translate(${cx + x}px, ${cy + y}px) scale(${zoom})`;
  }

  function screenToWorld(sx, sy) {
    const rect = stage.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    return {
      x: (sx - rect.left - cx - state.camera.x) / state.camera.zoom,
      y: (sy - rect.top - cy - state.camera.y) / state.camera.zoom
    };
  }

  function worldToScreen(x, y) {
    const rect = stage.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2 + state.camera.x + x * state.camera.zoom,
      y: rect.top + rect.height / 2 + state.camera.y + y * state.camera.zoom
    };
  }

  function wobbleRect(w, h, seed) {
    const rnd = mulberry32(seed);
    const j = () => (rnd() - 0.5) * 4.2;
    const r = 16;
    const pts = [];
    const push = (x, y) => pts.push([x + j(), y + j()]);
    push(r, 2);
    push(w * 0.33, 1);
    push(w * 0.66, 3);
    push(w - r, 2);
    push(w - 2, r);
    push(w - 1, h * 0.5);
    push(w - 3, h - r);
    push(w - r, h - 2);
    push(w * 0.6, h - 1);
    push(w * 0.28, h - 3);
    push(r, h - 2);
    push(2, h - r);
    push(1, h * 0.48);
    push(3, r);
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const mx = (prev[0] + cur[0]) / 2;
      const my = (prev[1] + cur[1]) / 2;
      d += ` Q ${prev[0].toFixed(1)} ${prev[1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    d += " Z";
    return d;
  }

  function renderNotes(animateIds) {
    const drawing = new Set(animateIds || []);
    notesEl.innerHTML = "";
    for (const note of state.notes) {
      const card = document.createElement("article");
      card.className = "note" + (note.kind === "project" ? " is-project" : "");
      if (drawing.has(note.id)) card.classList.add("is-drawing");
      if (note.id === state.selectedId) card.classList.add("is-selected");
      if (isForgotten(note)) card.classList.add("is-forgotten");
      if (state.selectedId && relatedOf(state.selectedId).some((r) => r.note.id === note.id)) {
        card.classList.add("is-related");
      }
      card.dataset.id = note.id;
      card.style.left = note.x + "px";
      card.style.top = note.y + "px";
      card.style.setProperty("--tilt", note.tilt + "deg");
      card.style.setProperty("--wash", note.wash);

      const w = note.kind === "project" ? 250 : 228;
      const h = Math.max(118, 78 + Math.ceil(note.text.length / 28) * 22);
      card.style.minHeight = h + "px";

      const path = wobbleRect(w, h, hashId(note.id));
      card.innerHTML = `
        <span class="note-tape"></span>
        <svg class="note-frame" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
          <path class="note-wash" d="${path}"></path>
          <path class="note-stroke ghost" d="${path}"></path>
          <path class="note-stroke ink" d="${path}"></path>
        </svg>
        <div class="note-body">
          <p class="note-kicker">${note.kind === "project" ? "project · " : ""}${note.themeLabel}</p>
          <p class="note-text"></p>
        </div>
      `;
      card.querySelector(".note-text").textContent = note.kind === "project" && note.title
        ? note.title + " — " + note.text
        : note.text;
      notesEl.appendChild(card);

      if (drawing.has(note.id)) animateCard(card);
    }
    renderClusters();
    renderLinks(animateIds);
  }

  function renderClusters() {
    const clusters = themeGroups();
    clustersEl.innerHTML = "";
    for (const cluster of clusters) {
      if (!cluster.members.length) continue;
      const cx = cluster.members.reduce((s, n) => s + n.x, 0) / cluster.members.length;
      const top = Math.min(...cluster.members.map((n) => n.y));
      const label = document.createElement("div");
      label.className = "cluster-label";
      label.textContent = cluster.label;
      label.style.left = cx + "px";
      label.style.top = top - 108 + "px";
      clustersEl.appendChild(label);
    }
  }

  function cardEdge(note, toward) {
    const w = (note.kind === "project" ? 250 : 228) / 2;
    const h = 70;
    const dx = toward.x - note.x;
    const dy = toward.y - note.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: note.x + (dx / len) * w * 0.92,
      y: note.y + (dy / len) * h
    };
  }

  function linkGeometry(link, index) {
    const a = noteById(link.a);
    const b = noteById(link.b);
    if (!a || !b) return null;
    const p1 = cardEdge(a, b);
    const p2 = cardEdge(b, a);
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const bend = ((index % 2 === 0 ? 1 : -1) * (18 + (index % 5) * 4));
    const cx = mx + (-dy / len) * bend;
    const cy = my + (dx / len) * bend;
    return { a, b, p1, p2, cx, cy };
  }

  function renderLinks(freshIds) {
    const fresh = new Set(freshIds || []);
    const ox = 4000;
    const oy = 4000;
    let html = "";
    state.links.forEach((link, index) => {
      const geo = linkGeometry(link, index);
      if (!geo) return;
      const isFresh = fresh.has(link.a) || fresh.has(link.b);
      const showLabel = isFresh || link.a === state.selectedId || link.b === state.selectedId || state.camera.zoom >= 0.95;
      const d = `M ${geo.p1.x + ox} ${geo.p1.y + oy} Q ${geo.cx + ox} ${geo.cy + oy} ${geo.p2.x + ox} ${geo.p2.y + oy}`;
      const ang = Math.atan2(geo.p2.y - geo.cy, geo.p2.x - geo.cx);
      const ax = geo.p2.x + ox;
      const ay = geo.p2.y + oy;
      const a1x = ax - Math.cos(ang - 0.4) * 12;
      const a1y = ay - Math.sin(ang - 0.4) * 12;
      const a2x = ax - Math.cos(ang + 0.4) * 12;
      const a2y = ay - Math.sin(ang + 0.4) * 12;
      html += `<path class="link-path${isFresh ? " is-fresh" : ""}" data-link="${link.a}:${link.b}" d="${d}"></path>`;
      html += `<path class="link-arrow" d="M ${a1x} ${a1y} L ${ax} ${ay} L ${a2x} ${a2y}"></path>`;
      if (showLabel) html += `<text class="link-label" x="${geo.cx + ox}" y="${geo.cy + oy - 6}" text-anchor="middle">${escapeXml(link.reason)}</text>`;
    });
    linksSvg.innerHTML = html;
    if (fresh.size) animateFreshLinks();
  }

  function escapeXml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function animateCard(card) {
    const stroke = card.querySelector(".note-stroke.ink");
    if (!stroke) return;
    const len = stroke.getTotalLength();
    stroke.style.strokeDasharray = String(len);
    stroke.style.strokeDashoffset = String(len);
    const start = performance.now();
    const duration = 700;
    function frame(t) {
      const p = clamp((t - start) / duration, 0, 1);
      stroke.style.strokeDashoffset = String(len * (1 - p));
      const pt = stroke.getPointAtLength(len * p);
      const svg = card.querySelector(".note-frame");
      const box = svg.getBoundingClientRect();
      const vb = svg.viewBox.baseVal;
      pencilEl.hidden = false;
      pencilEl.style.left = box.left + (pt.x / vb.width) * box.width + "px";
      pencilEl.style.top = box.top + (pt.y / vb.height) * box.height + "px";
      if (p < 1) requestAnimationFrame(frame);
      else {
        card.classList.remove("is-drawing");
        pencilEl.hidden = true;
      }
    }
    requestAnimationFrame(frame);
  }

  function animateFreshLinks() {
    const paths = [...linksSvg.querySelectorAll(".link-path.is-fresh")];
    paths.forEach((path, i) => {
      const len = path.getTotalLength();
      path.style.strokeDasharray = String(len);
      path.style.strokeDashoffset = String(len);
      const start = performance.now() + 400 + i * 160;
      function frame(t) {
        if (t < start) {
          requestAnimationFrame(frame);
          return;
        }
        const p = clamp((t - start) / 520, 0, 1);
        path.style.strokeDashoffset = String(len * (1 - p));
        if (p < 1) requestAnimationFrame(frame);
        else path.style.strokeDasharray = "";
      }
      requestAnimationFrame(frame);
    });
  }

  function setMode(mode) {
    state.mode = mode;
    const mapBtn = document.getElementById("btn-map");
    const graphBtn = document.getElementById("btn-graph");
    mapBtn.classList.toggle("is-on", mode === "map");
    graphBtn.classList.toggle("is-on", mode === "graph");
    mapBtn.setAttribute("aria-pressed", mode === "map" ? "true" : "false");
    graphBtn.setAttribute("aria-pressed", mode === "graph" ? "true" : "false");
    stage.classList.toggle("is-graph", mode === "graph");
    world.hidden = mode !== "map";
    graphCanvas.hidden = mode !== "graph";
    hintEl.textContent = mode === "map"
      ? "Drag the paper to wander. Pinch or scroll to zoom."
      : "The graph turns on its own. Drag to look around.";
    if (mode === "graph") resizeGraph();
  }

  function openNote(id, remember) {
    const note = noteById(id);
    if (!note) return;
    state.selectedId = id;
    if (remember !== false) {
      note.lastOpenedAt = now();
      note.visits = (note.visits || 0) + 1;
      save();
    }
    panel.hidden = false;
    forgottenBox.hidden = true;
    document.getElementById("panel-kicker").textContent = note.kind === "project" ? "project" : note.themeLabel;
    document.getElementById("panel-title").textContent = note.kind === "project" && note.title ? note.title : "A kept thought";
    document.getElementById("panel-body").textContent = note.text;
    const when = new Date(note.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    document.getElementById("panel-meta").textContent = isForgotten(note)
      ? `Kept ${when}. This page has been quiet.`
      : `Kept ${when}.`;
    const box = document.getElementById("panel-links");
    const related = relatedOf(id);
    box.innerHTML = related.length
      ? related.map((row) => `<button type="button" data-open="${row.note.id}">${escapeXml(row.note.text)} <small>(${escapeXml(row.reason)})</small></button>`).join("")
      : "<p class='panel-meta'>No nearby pages yet.</p>";
    renderNotes();
    if (state.mode === "map" && remember !== false) panTo(note.x, note.y);
  }

  function closePanel() {
    panel.hidden = true;
    state.selectedId = null;
    renderNotes();
  }

  function panTo(x, y) {
    state.camera.x = -x * state.camera.zoom;
    state.camera.y = -y * state.camera.zoom + 20;
    applyCamera();
    save();
  }

  function addThought(text) {
    const clean = text.trim();
    if (!clean) return;
    const note = makeNote(clean);
    placeNearRelated(note);
    state.notes.push(note);
    const before = new Set(state.links.map((l) => l.a + ":" + l.b));
    rebuildLinks();
    layoutClusters(false);
    settleTargets();
    separateNotes();
    const fresh = state.links.filter((l) => !before.has(l.a + ":" + l.b) && (l.a === note.id || l.b === note.id));
    save();
    composer.classList.add("is-docked");
    thoughtInput.value = "";
    renderNotes([note.id]);
    fitView();
    const related = relatedOf(note.id);
    if (related.length) {
      whisper(`I found ${related.length} nearby page${related.length === 1 ? "" : "s"} and drew the links.`);
    } else {
      whisper("A new page, with no close cousins yet.");
    }
    openNote(note.id, false);
    return { note, fresh, related };
  }

  function settleTargets() {
    for (const note of state.notes) {
      if (note.tx != null) {
        note.x = note.x * 0.35 + note.tx * 0.65;
        note.y = note.y * 0.35 + note.ty * 0.65;
        delete note.tx;
        delete note.ty;
      }
    }
  }

  function startCombine(fromId) {
    state.combining = true;
    state.combineFrom = fromId || state.selectedId;
    whisper(state.combineFrom ? "Tap another page to weave them together." : "Tap two pages, one after the other.");
  }

  function finishCombine(otherId) {
    let a = noteById(state.combineFrom);
    const b = noteById(otherId);
    if (!b) return;
    if (!a) {
      state.combineFrom = otherId;
      whisper("Now tap the second page.");
      return;
    }
    if (a.id === b.id) return;
    const woven = makeNote(S.combineText(a, b), {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2 - 40,
      kind: "thought"
    });
    state.notes.push(woven);
    rebuildLinks();
    save();
    state.combining = false;
    state.combineFrom = null;
    renderNotes([woven.id]);
    whisper("Two thoughts are now one page.");
    openNote(woven.id, false);
  }

  function makeProject(id) {
    const note = noteById(id);
    if (!note) return;
    const related = relatedOf(id).map((r) => r.note.id);
    const project = makeNote(note.text, {
      kind: "project",
      title: S.projectTitle(note),
      memberIds: [note.id, ...related.slice(0, 4)],
      x: note.x + 40,
      y: note.y - 150
    });
    state.notes.push(project);
    rebuildLinks();
    save();
    renderNotes([project.id]);
    whisper("A project page is pinned beside this thought.");
    openNote(project.id, false);
  }

  function eraseNote(id) {
    state.notes = state.notes.filter((n) => n.id !== id);
    rebuildLinks();
    save();
    closePanel();
    renderNotes();
    whisper("That page is gone.");
  }

  function showForgotten() {
    const items = state.notes
      .filter(isForgotten)
      .sort((a, b) => (a.lastOpenedAt || 0) - (b.lastOpenedAt || 0));
    const list = document.getElementById("forgotten-list");
    list.innerHTML = items.length
      ? items.map((note) => `<li><button type="button" data-open="${note.id}">${escapeXml(note.text)}</button></li>`).join("")
      : "<li>No quiet pages right now.</li>";
    forgottenBox.hidden = false;
    panel.hidden = true;
  }

  function resizeGraph() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    graphCanvas.width = Math.floor(stage.clientWidth * dpr);
    graphCanvas.height = Math.floor(stage.clientHeight * dpr);
    graphCanvas.style.width = stage.clientWidth + "px";
    graphCanvas.style.height = stage.clientHeight + "px";
  }

  function project3(note, nodes) {
    const p = nodes.get(note.id);
    const cy = Math.cos(state.graph.yaw);
    const sy = Math.sin(state.graph.yaw);
    const cp = Math.cos(state.graph.pitch);
    const sp = Math.sin(state.graph.pitch);
    let x = p.x * cy - p.z * sy;
    let z = p.x * sy + p.z * cy;
    let y = p.y * cp - z * sp;
    z = p.y * sp + z * cp;
    const f = state.graph.dist / (state.graph.dist + z + 420);
    const view = Math.min(stage.clientWidth, stage.clientHeight) / 430;
    return {
      x: stage.clientWidth / 2 + x * f * view,
      y: stage.clientHeight / 2 + y * f * view - 36,
      z,
      f: f * view,
      note
    };
  }

  function layoutGraphNodes() {
    const nodes = new Map();
    const clusters = themeGroups();
    clusters.forEach((cluster, ci) => {
      const golden = Math.PI * (3 - Math.sqrt(5));
      const ring = 250;
      const cx = Math.cos((ci / Math.max(clusters.length, 1)) * Math.PI * 2) * ring;
      const cz = Math.sin((ci / Math.max(clusters.length, 1)) * Math.PI * 2) * ring;
      const cy = Math.sin(ci * 1.7) * 70;
      cluster.members.forEach((note, i) => {
        const t = (i + 0.5) / Math.max(cluster.members.length, 1);
        const y = 1 - t * 2;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = golden * (i + 1) + ci;
        const spread = 96 + cluster.members.length * 26;
        nodes.set(note.id, {
          x: cx + Math.cos(theta) * r * spread,
          y: cy + y * spread * 1.28,
          z: cz + Math.sin(theta) * r * spread
        });
      });
    });
    return nodes;
  }

  function drawGraph() {
    if (state.mode !== "graph") return;
    const ctx = graphCanvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, stage.clientWidth, stage.clientHeight);
    if (!state.graph.dragging) state.graph.yaw += 0.0045;

    const nodes = layoutGraphNodes();
    const projected = state.notes.map((note) => project3(note, nodes)).sort((a, b) => b.z - a.z);

    ctx.save();
    ctx.strokeStyle = "rgba(90, 70, 40, 0.12)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(stage.clientWidth / 2, stage.clientHeight / 2 + 70, 280, 78, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.lineCap = "round";
    for (const link of state.links) {
      const a = projected.find((p) => p.note.id === link.a);
      const b = projected.find((p) => p.note.id === link.b);
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.strokeStyle = "rgba(74, 60, 82, 0.5)";
      ctx.lineWidth = 1.6;
      const mx = (a.x + b.x) / 2 + 10;
      const my = (a.y + b.y) / 2 - 14;
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();
    }

    const nodesDrawn = [];
    for (const p of projected) {
      const r = (p.note.kind === "project" ? 22 : 17) * Math.max(p.f, 0.75);
      ctx.beginPath();
      ctx.fillStyle = p.note.wash;
      ctx.strokeStyle = p.note.id === state.selectedId ? "#5a3060" : "#3a3228";
      ctx.lineWidth = p.note.id === state.selectedId ? 2.8 : 2;
      ctx.ellipse(p.x, p.y, r * 1.18, r, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = "rgba(58,50,40,0.32)";
      ctx.ellipse(p.x + 1.6, p.y + 1.8, r * 1.18, r, -0.15, 0, Math.PI * 2);
      ctx.stroke();
      nodesDrawn.push({ p, r });
    }

    const labels = nodesDrawn.map(({ p, r }) => {
      const raw = p.note.title || p.note.text;
      const text = raw.length > 22 ? raw.slice(0, 21) + "…" : raw;
      ctx.font = `${Math.max(13, 15 * Math.min(p.f, 1.1))}px "Patrick Hand", cursive`;
      const w = ctx.measureText(text).width;
      const h = 18;
      const side = p.x < stage.clientWidth / 2 ? -1 : 1;
      return {
        p,
        r,
        text,
        w,
        h,
        x: side < 0 ? p.x - r - 10 - w : p.x + r + 10,
        y: p.y - h / 2
      };
    });

    const overlaps = (a, b, pad) =>
      !(a.x + a.w + pad < b.x || b.x + b.w + pad < a.x || a.y + a.h + pad < b.y || b.y + b.h + pad < a.y);

    for (let step = 0; step < 80; step++) {
      for (let i = 0; i < labels.length; i++) {
        const a = labels[i];
        for (const node of nodesDrawn) {
          const box = {
            x: node.p.x - node.r * 1.45,
            y: node.p.y - node.r * 1.25,
            w: node.r * 2.9,
            h: node.r * 2.6
          };
          if (!overlaps(a, box, 8)) continue;
          const acx = a.x + a.w / 2;
          const acy = a.y + a.h / 2;
          let dx = acx - node.p.x;
          let dy = acy - node.p.y;
          if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) {
            dx = a.p.x < stage.clientWidth / 2 ? -1 : 1;
            dy = 0.3;
          }
          const dist = Math.hypot(dx, dy) || 1;
          a.x += (dx / dist) * 4.4;
          a.y += (dy / dist) * 4.4;
        }
        for (let j = i + 1; j < labels.length; j++) {
          const b = labels[j];
          if (!overlaps(a, b, 10)) continue;
          const dx = a.x + a.w / 2 - (b.x + b.w / 2) || 0.4;
          const dy = a.y + a.h / 2 - (b.y + b.h / 2) || 0.4;
          const dist = Math.hypot(dx, dy) || 1;
          a.x += (dx / dist) * 3.4;
          a.y += (dy / dist) * 3.4;
          b.x -= (dx / dist) * 3.4;
          b.y -= (dy / dist) * 3.4;
        }
        a.x = clamp(a.x, 12, stage.clientWidth - a.w - 12);
        a.y = clamp(a.y, 86, stage.clientHeight - 168);
      }
    }

    for (const label of labels) {
      const cx = label.x + label.w / 2;
      const cy = label.y + label.h / 2;
      const dist = Math.hypot(cx - label.p.x, cy - label.p.y);
      if (dist > label.r + 18) {
        ctx.beginPath();
        ctx.strokeStyle = "rgba(90, 70, 50, 0.35)";
        ctx.lineWidth = 1;
        ctx.moveTo(label.p.x, label.p.y);
        ctx.lineTo(cx, label.y);
        ctx.stroke();
      }
      ctx.font = `${Math.max(13, 15 * Math.min(label.p.f, 1.1))}px "Patrick Hand", cursive`;
      ctx.textAlign = "left";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(243, 230, 200, 0.96)";
      ctx.strokeText(label.text, label.x, label.y + 12);
      ctx.fillStyle = "#3a3228";
      ctx.fillText(label.text, label.x, label.y + 12);
    }
    state.graph.projected = projected;
  }

  function graphLoop() {
    drawGraph();
    requestAnimationFrame(graphLoop);
  }

  function hitGraph(sx, sy) {
    const rect = graphCanvas.getBoundingClientRect();
    const x = sx - rect.left;
    const y = sy - rect.top;
    const list = state.graph.projected || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      if (Math.hypot(p.x - x, p.y - y) < 22) return p.note.id;
    }
    return null;
  }

  function onPointerDown(e) {
    if (e.target.closest(".composer, .panel, .forgotten, .topbar, .zoom-rail, .ink-btn")) return;
    stage.setPointerCapture?.(e.pointerId);
    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (state.pointers.size === 2) {
      const pts = [...state.pointers.values()];
      state.pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        zoom: state.camera.zoom
      };
      state.panning = false;
      return;
    }
    if (state.mode === "graph") {
      state.graph.dragging = true;
      state.graph.lastX = e.clientX;
      state.graph.lastY = e.clientY;
      state.graph.startX = e.clientX;
      state.graph.startY = e.clientY;
      return;
    }
    const noteEl = e.target.closest(".note");
    if (noteEl) {
      const note = noteById(noteEl.dataset.id);
      state.draggingNote = {
        id: note.id,
        dx: e.clientX,
        dy: e.clientY,
        ox: note.x,
        oy: note.y,
        moved: false
      };
      return;
    }
    state.panning = true;
    stage.classList.add("is-panning");
    state.panStart = { x: e.clientX, y: e.clientY, cx: state.camera.x, cy: state.camera.y };
  }

  function onPointerMove(e) {
    if (state.pointers.has(e.pointerId)) {
      state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (state.pinch && state.pointers.size === 2) {
      const pts = [...state.pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      state.camera.zoom = clamp(state.pinch.zoom * (dist / state.pinch.dist), 0.35, 2.4);
      applyCamera();
      return;
    }
    if (state.mode === "graph" && state.graph.dragging) {
      state.graph.yaw += (e.clientX - state.graph.lastX) * 0.008;
      state.graph.pitch = clamp(state.graph.pitch + (e.clientY - state.graph.lastY) * 0.008, -1.1, 1.1);
      state.graph.lastX = e.clientX;
      state.graph.lastY = e.clientY;
      return;
    }
    if (state.draggingNote) {
      const note = noteById(state.draggingNote.id);
      const dx = (e.clientX - state.draggingNote.dx) / state.camera.zoom;
      const dy = (e.clientY - state.draggingNote.dy) / state.camera.zoom;
      if (Math.hypot(e.clientX - state.draggingNote.dx, e.clientY - state.draggingNote.dy) > 4) {
        state.draggingNote.moved = true;
        note.x = state.draggingNote.ox + dx;
        note.y = state.draggingNote.oy + dy;
        note.pinned = true;
        const card = notesEl.querySelector(`[data-id="${note.id}"]`);
        if (card) {
          card.style.left = note.x + "px";
          card.style.top = note.y + "px";
        }
        renderLinks();
        renderClusters();
      }
      return;
    }
    if (state.panning && state.panStart) {
      state.camera.x = state.panStart.cx + (e.clientX - state.panStart.x);
      state.camera.y = state.panStart.cy + (e.clientY - state.panStart.y);
      applyCamera();
    }
  }

  function onPointerUp(e) {
    state.pointers.delete(e.pointerId);
    if (state.pointers.size < 2) state.pinch = null;
    if (state.mode === "graph" && state.graph.dragging) {
      const moved = Math.hypot(e.clientX - state.graph.startX, e.clientY - state.graph.startY);
      state.graph.dragging = false;
      if (moved < 5) {
        const id = hitGraph(e.clientX, e.clientY);
        if (id) openNote(id);
      }
      return;
    }
    if (state.draggingNote) {
      const drag = state.draggingNote;
      state.draggingNote = null;
      if (!drag.moved) {
        if (state.combining) finishCombine(drag.id);
        else openNote(drag.id);
      } else {
        save();
      }
      return;
    }
    if (state.panning) {
      state.panning = false;
      stage.classList.remove("is-panning");
      save();
    }
  }

  function onWheel(e) {
    e.preventDefault();
    if (state.mode === "graph") {
      state.graph.dist = clamp(state.graph.dist + e.deltaY * 0.4, 280, 980);
      return;
    }
    const factor = e.deltaY > 0 ? 0.92 : 1.08;
    state.camera.zoom = clamp(state.camera.zoom * factor, 0.35, 2.4);
    applyCamera();
    save();
  }

  function bind() {
    document.getElementById("composer").addEventListener("submit", (e) => {
      e.preventDefault();
      addThought(thoughtInput.value);
    });
    thoughtInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        addThought(thoughtInput.value);
      }
    });
    document.getElementById("btn-map").addEventListener("click", () => setMode("map"));
    document.getElementById("btn-graph").addEventListener("click", () => setMode("graph"));
    document.getElementById("btn-combine").addEventListener("click", () => startCombine(state.selectedId));
    document.getElementById("btn-forgotten").addEventListener("click", showForgotten);
    document.getElementById("btn-zoom-in").addEventListener("click", () => {
      if (state.mode === "graph") state.graph.dist = clamp(state.graph.dist - 50, 280, 980);
      else {
        state.camera.zoom = clamp(state.camera.zoom * 1.15, 0.35, 2.4);
        applyCamera();
        save();
      }
    });
    document.getElementById("btn-zoom-out").addEventListener("click", () => {
      if (state.mode === "graph") state.graph.dist = clamp(state.graph.dist + 50, 280, 980);
      else {
        state.camera.zoom = clamp(state.camera.zoom * 0.87, 0.35, 2.4);
        applyCamera();
        save();
      }
    });
    document.getElementById("btn-home").addEventListener("click", () => {
      fitView();
      save();
    });
    document.getElementById("panel-close").addEventListener("click", closePanel);
    document.getElementById("forgotten-close").addEventListener("click", () => {
      forgottenBox.hidden = true;
    });
    document.getElementById("act-project").addEventListener("click", () => {
      if (state.selectedId) makeProject(state.selectedId);
    });
    document.getElementById("act-combine").addEventListener("click", () => startCombine(state.selectedId));
    document.getElementById("act-remember").addEventListener("click", () => {
      const note = noteById(state.selectedId);
      if (!note) return;
      note.lastOpenedAt = now();
      save();
      renderNotes();
      openNote(note.id, false);
      whisper("This page is awake again.");
    });
    document.getElementById("act-erase").addEventListener("click", () => {
      if (state.selectedId) eraseNote(state.selectedId);
    });
    panel.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-open]");
      if (btn) openNote(btn.dataset.open);
    });
    forgottenBox.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-open]");
      if (!btn) return;
      forgottenBox.hidden = true;
      setMode("map");
      openNote(btn.dataset.open);
    });

    stage.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    stage.addEventListener("wheel", onWheel, { passive: false });
    let lastSize = { w: stage.clientWidth, h: stage.clientHeight };
    window.addEventListener("resize", () => {
      const dw = Math.abs(stage.clientWidth - lastSize.w);
      const dh = Math.abs(stage.clientHeight - lastSize.h);
      lastSize = { w: stage.clientWidth, h: stage.clientHeight };
      if (state.mode === "map" && (dw > 80 || dh > 80)) fitView();
      else applyCamera();
      resizeGraph();
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closePanel();
        forgottenBox.hidden = true;
        state.combining = false;
      }
    });
  }

  function boot() {
    bind();
    const restored = load();
    if (!restored) seedDiary();
    else rebuildLinks();
    if (state.notes.length) composer.classList.add("is-docked");
    fitView();
    renderNotes();
    resizeGraph();
    graphLoop();
    if (restored) whisper("Your diary is still here.");
    else whisper("A few earlier pages are already on the desk.");
  }

  boot();

  window.DoodleMind = {
    addThought,
    setMode,
    state,
    relatedOf
  };
})();
