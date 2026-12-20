import { COLORS, escapeHtml, formatDate, formatZoom } from "../utils/helpers.js";
import { displayTitle } from "../data/model.js";

export class Chrome {
  constructor(root, app) {
    this.root = root;
    this.app = app;
    this.els = {
      editor: root.querySelector("#editor"),
      search: root.querySelector("#search"),
      menu: root.querySelector("#menu"),
      settings: root.querySelector("#settings"),
      context: root.querySelector("#context"),
      toast: root.querySelector("#toast"),
      zoom: root.querySelector("#zoom-pct"),
      firstRun: root.querySelector("#first-run"),
      file: root.querySelector("#file-input"),
      image: root.querySelector("#image-input")
    };
    this.bind();
  }

  bind() {
    this.root.querySelector("#btn-search").addEventListener("click", () => this.app.toggleSearch());
    this.root.querySelector("#btn-menu").addEventListener("click", () => this.app.toggleMenu());
    this.root.querySelector("#btn-add").addEventListener("click", () => this.app.createAtCenter());
    this.root.querySelector("#btn-back").addEventListener("click", () => this.app.goBack());
    this.root.querySelector("#btn-forward").addEventListener("click", () => this.app.goForward());
    this.root.querySelector("#btn-zoom-in").addEventListener("click", () => this.app.zoomBy(1.18));
    this.root.querySelector("#btn-zoom-out").addEventListener("click", () => this.app.zoomBy(0.84));
    this.root.querySelector("#btn-fit").addEventListener("click", () => this.app.fitAll());
    this.root.querySelector("#btn-home").addEventListener("click", () => this.app.camera.returnHome());
    this.root.querySelector("#search-input").addEventListener("input", (e) => this.app.runSearch(e.target.value));
    this.root.querySelector("#search-close").addEventListener("click", () => this.closeSearch());
    this.root.querySelector("#menu-close").addEventListener("click", () => this.closeMenu());
    this.root.querySelector("#settings-close").addEventListener("click", () => this.closeSettings());
    this.root.querySelector("#editor-close").addEventListener("click", () => this.app.closeEditor(true));
    this.root.querySelector("#start-empty").addEventListener("click", () => this.app.startEmpty());
    this.root.querySelector("#keep-demo").addEventListener("click", () => this.app.keepDemo());
    this.els.file.addEventListener("change", (e) => this.app.onImportFile(e.target.files[0], e.target.dataset.mode));
    this.els.image.addEventListener("change", (e) => this.app.onImageFile(e.target.files[0]));
    this.root.querySelector("#menu").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (btn) this.app.menuAction(btn.dataset.action);
    });
    this.root.querySelector("#settings").addEventListener("change", (e) => {
      const field = e.target.closest("[data-setting]");
      if (field) this.app.updateSetting(field.dataset.setting, field.type === "checkbox" ? field.checked : field.value);
    });
    this.els.editor.addEventListener("input", (e) => this.app.onEditorInput(e));
    this.els.editor.addEventListener("click", (e) => this.app.onEditorClick(e));
    this.els.editor.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.els.search.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.els.menu.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.els.settings.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.els.context.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.els.context.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (btn) this.app.contextAction(btn.dataset.action);
    });
    document.addEventListener("pointerdown", (e) => {
      if (!e.target.closest("#context")) this.closeContext();
    });
  }

  toast(message) {
    this.els.toast.textContent = message;
    this.els.toast.classList.add("is-on");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.els.toast.classList.remove("is-on"), 3200);
  }

  setZoom(zoom) {
    this.els.zoom.textContent = formatZoom(zoom);
  }

  setNavHistory(canBack, canForward) {
    this.root.querySelector("#btn-back").disabled = !canBack;
    this.root.querySelector("#btn-forward").disabled = !canForward;
  }

  showFirstRun(show) {
    this.els.firstRun.hidden = !show;
  }

  openSearch() {
    this.els.search.hidden = false;
    const input = this.root.querySelector("#search-input");
    input.value = "";
    this.renderSearch([]);
    setTimeout(() => input.focus(), 20);
  }

  closeSearch() {
    this.els.search.hidden = true;
  }

  renderSearch(results) {
    const list = this.root.querySelector("#search-results");
    if (!results.length) {
      list.innerHTML = `<li class="muted">No matching thoughts.</li>`;
      return;
    }
    list.innerHTML = results.map((thought) => (
      `<li><button type="button" data-id="${escapeHtml(thought.id)}"><strong>${escapeHtml(displayTitle(thought))}</strong><span>${escapeHtml((thought.content || "").slice(0, 80))}</span></button></li>`
    )).join("");
    list.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => this.app.focusThought(btn.dataset.id, true));
    });
  }

  toggleMenu(open) {
    this.els.menu.hidden = open == null ? !this.els.menu.hidden : !open;
  }

  closeMenu() {
    this.els.menu.hidden = true;
  }

  openSettings() {
    this.els.settings.hidden = false;
    this.closeMenu();
    this.syncSettings();
  }

  closeSettings() {
    this.els.settings.hidden = true;
  }

  syncSettings() {
    const s = this.app.settings;
    const set = (name, value) => {
      const el = this.els.settings.querySelector(`[data-setting="${name}"]`);
      if (!el) return;
      if (el.type === "checkbox") el.checked = Boolean(value);
      else el.value = value;
    };
    set("theme", s.theme);
    set("texture", s.texture);
    set("grid", s.grid);
    set("connections", s.connections);
    set("connectionOpacity", s.connectionOpacity);
    set("animation", s.animation);
    set("defaultColor", s.defaultColor);
    set("defaultFontSize", s.defaultFontSize);
    set("semanticZoom", s.semanticZoom);
    set("memoryMode", s.memoryMode);
    this.root.querySelector("#autosave-status").textContent = this.app.saveStatus;
  }

  openEditor(thought) {
    this.els.editor.hidden = false;
    this.root.querySelector("#editor-title").value = thought.title || "";
    this.root.querySelector("#editor-content").value = thought.content || "";
    this.root.querySelector("#editor-title").setAttribute("dir", "auto");
    this.root.querySelector("#editor-content").setAttribute("dir", "auto");
    this.renderEditorMeta(thought);
    this.placeEditor(thought);
    const mobile = window.innerWidth < 760;
    this.els.editor.classList.toggle("is-sheet", mobile);
    const blank = !String(thought.title || "").trim() && !String(thought.content || "").trim();
    const target = blank ? this.root.querySelector("#editor-content") : this.root.querySelector("#editor-title");
    target.focus();
  }

  placeEditor(thought) {
    if (window.innerWidth < 760) {
      this.els.editor.style.left = "";
      this.els.editor.style.top = "";
      return;
    }
    const screen = this.app.camera.worldToScreen(thought.x, thought.y, this.app.view);
    const w = 480;
    const h = Math.min(560, window.innerHeight - 24);
    let left = screen.x + 40;
    let top = screen.y - 40;
    left = Math.max(12, Math.min(left, window.innerWidth - w - 12));
    top = Math.max(12, Math.min(top, window.innerHeight - h - 12));
    this.els.editor.style.left = left + "px";
    this.els.editor.style.top = top + "px";
  }

  closeEditor() {
    this.els.editor.hidden = true;
    this.root.querySelector("#editor-more").hidden = true;
    this.root.querySelector("#connect-picker").hidden = true;
  }

  renderEditorMeta(thought) {
    const related = this.app.relatedOf(thought.id);
    this.root.querySelector("#editor-connections").innerHTML = related.length
      ? related.map((row) => `<li><button type="button" data-open="${escapeHtml(row.thought.id)}">${escapeHtml(displayTitle(row.thought))}</button><button type="button" class="linkish" data-remove-connection="${escapeHtml(row.connection.id)}">Remove</button></li>`).join("")
      : `<li class="muted">No connections yet.</li>`;
    this.root.querySelector("#editor-colors").innerHTML = COLORS.map((color) => (
      `<button type="button" class="swatch${thought.color === color ? " is-on" : ""}" data-color="${color}" style="background:${color}" aria-label="Color ${color}"></button>`
    )).join("");
    this.root.querySelector("#editor-dates").textContent =
      `Created ${formatDate(thought.createdAt)} · Updated ${formatDate(thought.updatedAt)}`;
    this.root.querySelector("#editor-fav").classList.toggle("is-on", thought.favorite);
    this.root.querySelector("#more-tags").value = (thought.tags || []).join(", ");
    this.root.querySelector("#more-font").value = thought.fontSize || 16;
    this.root.querySelector("#more-url").value = thought.url || "";
  }

  openContext(x, y, items) {
    const menu = this.els.context;
    menu.hidden = false;
    menu.innerHTML = items.map((item) => (
      item.sep ? `<hr />` : `<button type="button" data-action="${item.action}">${escapeHtml(item.label)}</button>`
    )).join("");
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.min(x, window.innerWidth - 220) + "px";
    menu.style.top = Math.min(y, window.innerHeight - 280) + "px";
  }

  closeContext() {
    this.els.context.hidden = true;
  }

  editorValues() {
    return {
      title: this.root.querySelector("#editor-title").value,
      content: this.root.querySelector("#editor-content").value
    };
  }

  pickFile(mode) {
    this.els.file.dataset.mode = mode;
    this.els.file.value = "";
    this.els.file.click();
  }

  pickImage() {
    this.els.image.value = "";
    this.els.image.click();
  }

  showConnectPicker(thoughts) {
    const box = this.root.querySelector("#connect-picker");
    box.hidden = false;
    const input = this.root.querySelector("#connect-search");
    input.value = "";
    this.renderConnectResults(thoughts);
    input.oninput = () => {
      const q = input.value.trim().toLowerCase();
      this.renderConnectResults(thoughts.filter((t) => this.app.matchesQuery(t, q)));
    };
    setTimeout(() => input.focus(), 20);
  }

  renderConnectResults(thoughts) {
    const list = this.root.querySelector("#connect-results");
    list.innerHTML = thoughts.slice(0, 40).map((thought) => (
      `<li><button type="button" data-connect="${escapeHtml(thought.id)}">${escapeHtml(displayTitle(thought))}</button></li>`
    )).join("") || `<li class="muted">No thoughts found.</li>`;
  }

  showRediscover(thoughts) {
    this.openSearch();
    this.root.querySelector("#search-input").placeholder = "Rediscover old thoughts";
    this.renderSearch(thoughts);
  }

  showTrash(items) {
    this.toggleMenu(true);
    const box = this.root.querySelector("#trash-list");
    box.innerHTML = items.length
      ? items.map((item) => `<li><button type="button" data-restore="${escapeHtml(item.id)}">${escapeHtml(displayTitle(item.thought))}</button></li>`).join("")
      : `<li class="muted">Trash is empty.</li>`;
    box.querySelectorAll("[data-restore]").forEach((btn) => {
      btn.addEventListener("click", () => this.app.restoreTrash(btn.dataset.restore));
    });
  }
}
