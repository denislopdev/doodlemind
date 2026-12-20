import {
  autoTitle,
  COLORS,
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  now,
  sanitizeText,
  uid
} from "../utils/helpers.js";

export function createThought(partial) {
  const t = now();
  const content = sanitizeText(partial && (partial.content ?? partial.text) || "");
  const title = sanitizeText(partial && partial.title || "");
  return {
    id: (partial && partial.id) || uid("thought"),
    title,
    content,
    x: Number(partial && partial.x) || 0,
    y: Number(partial && partial.y) || 0,
    width: Number(partial && partial.width) || DEFAULT_WIDTH,
    height: Number(partial && partial.height) || DEFAULT_HEIGHT,
    scale: Number(partial && partial.scale) || 1,
    color: (partial && partial.color) || COLORS[0],
    fontSize: Number(partial && partial.fontSize) || 16,
    parentId: (partial && partial.parentId) || null,
    groupId: (partial && partial.groupId) || null,
    type: (partial && partial.type) || "thought",
    tags: Array.isArray(partial && partial.tags) ? partial.tags.map(sanitizeText) : [],
    attachments: Array.isArray(partial && partial.attachments) ? partial.attachments.slice() : [],
    url: sanitizeText(partial && partial.url || ""),
    imageId: (partial && partial.imageId) || null,
    favorite: Boolean(partial && partial.favorite),
    important: Boolean(partial && partial.important),
    locked: Boolean(partial && partial.locked),
    archived: Boolean(partial && partial.archived),
    collapsed: Boolean(partial && partial.collapsed),
    zIndex: Number(partial && partial.zIndex) || 0,
    demo: Boolean(partial && partial.demo),
    createdAt: Number(partial && partial.createdAt) || t,
    updatedAt: Number(partial && partial.updatedAt) || t,
    lastOpenedAt: Number(partial && partial.lastOpenedAt) || t,
    openCount: Number(partial && (partial.openCount ?? partial.visits)) || 0
  };
}

export function createConnection(partial) {
  return {
    id: (partial && partial.id) || uid("connection"),
    sourceId: partial.sourceId,
    targetId: partial.targetId,
    type: (partial && partial.type) || "related",
    label: sanitizeText(partial && partial.label || ""),
    color: (partial && partial.color) || "#8B8D83",
    directed: Boolean(partial && partial.directed),
    dashed: Boolean(partial && partial.dashed)
  };
}

export function createGroup(partial) {
  return {
    id: (partial && partial.id) || uid("group"),
    name: sanitizeText(partial && partial.name || "Group"),
    color: (partial && partial.color) || "#CDE2CF",
    description: sanitizeText(partial && partial.description || ""),
    memberIds: Array.isArray(partial && partial.memberIds) ? partial.memberIds.slice() : []
  };
}

export function displayTitle(thought) {
  return autoTitle(thought.title, thought.content);
}

export function thoughtIsBlank(thought) {
  return !String(thought.title || "").trim() && !String(thought.content || "").trim() && !thought.url && !thought.imageId;
}

export function connectionKey(a, b, directed) {
  if (directed) return a + ">" + b;
  return a < b ? a + ":" + b : b + ":" + a;
}

export function defaultSettings() {
  return {
    theme: "paper",
    texture: true,
    grid: true,
    connections: true,
    connectionOpacity: 0.85,
    animation: 1,
    defaultColor: COLORS[0],
    defaultFontSize: 16,
    semanticZoom: true,
    memoryMode: false,
    autosave: true
  };
}

export function serializeWorkspace(state) {
  return {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    thoughts: state.thoughts,
    connections: state.connections,
    groups: state.groups,
    attachments: state.attachments,
    settings: state.settings,
    camera: state.camera,
    trash: state.trash,
    metadata: state.metadata
  };
}
