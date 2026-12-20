import {
  COLORS,
  LEGACY_BACKUP_KEY,
  LEGACY_KEY,
  SCHEMA_VERSION,
  now
} from "../utils/helpers.js";
import { createConnection, createThought, defaultSettings } from "./model.js";

const WASH_TO_COLOR = {
  "#f0c2a0": "#F2D8B7",
  "#b7d0b0": "#CDE2CF",
  "#f0d48a": "#F5E6A8",
  "#e7b0b4": "#EBCFD9",
  "#b7cfe0": "#CEE1ED",
  "#d2c0e0": "#DED5EF",
  "#b9ddd0": "#CDE2CF",
  "#c9d7b8": "#CDE2CF",
  "#e8a090": "#EFCAC1",
  "#c9c4ea": "#DED5EF",
  "#e6d3a4": "#F2D8B7",
  "#f7edd6": "#E8E5DC"
};

function colorFromLegacy(note, index) {
  const wash = String(note.wash || "").toLowerCase();
  if (WASH_TO_COLOR[wash]) return WASH_TO_COLOR[wash];
  if (note.wash && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(note.wash)) return note.wash;
  return COLORS[index % COLORS.length];
}

export function readLegacyPayload() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.notes)) return null;
    return data;
  } catch {
    return null;
  }
}

export function keepLegacyCopy() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return false;
    if (!localStorage.getItem(LEGACY_BACKUP_KEY)) {
      localStorage.setItem(LEGACY_BACKUP_KEY, raw);
    }
    return true;
  } catch {
    return false;
  }
}

export function convertLegacyCamera(camera) {
  if (!camera) return { x: 0, y: 0, zoom: 1 };
  const zoom = Number(camera.zoom) || 1;
  // Legacy camera offsets were screen pixels from the viewport center.
  return {
    x: -(Number(camera.x) || 0) / zoom,
    y: -(Number(camera.y) || 0) / zoom,
    zoom
  };
}

export function migrateLegacyData(legacy) {
  const notes = Array.isArray(legacy && legacy.notes) ? legacy.notes : [];
  const links = Array.isArray(legacy && legacy.links) ? legacy.links : [];
  const thoughts = [];
  const byOldId = new Map();
  const projectMembers = [];

  notes.forEach((note, index) => {
    if (!note || !note.id) return;
    const thought = createThought({
      id: String(note.id),
      title: note.title || "",
      content: note.text || note.content || "",
      x: Number(note.x) || 0,
      y: Number(note.y) || 0,
      width: note.kind === "project" ? 260 : 240,
      height: note.kind === "project" ? 160 : 150,
      color: colorFromLegacy(note, index),
      type: note.kind === "project" ? "project" : "thought",
      createdAt: Number(note.createdAt) || now(),
      updatedAt: Number(note.updatedAt) || Number(note.createdAt) || now(),
      lastOpenedAt: Number(note.lastOpenedAt) || Number(note.createdAt) || now(),
      openCount: Number(note.visits) || 0,
      tags: note.themeLabel ? [note.themeLabel] : [],
      locked: Boolean(note.pinned),
      archived: Boolean(note.archived)
    });
    thoughts.push(thought);
    byOldId.set(thought.id, thought);
    if (note.kind === "project" && Array.isArray(note.memberIds)) {
      projectMembers.push({ projectId: thought.id, memberIds: note.memberIds.map(String) });
    }
  });

  for (const row of projectMembers) {
    const project = byOldId.get(row.projectId);
    if (project) project.collapsed = false;
    for (const memberId of row.memberIds) {
      const child = byOldId.get(memberId);
      if (child && child.id !== row.projectId && !child.parentId) {
        child.parentId = row.projectId;
      }
    }
  }

  const connections = [];
  const seen = new Set();
  for (const link of links) {
    const a = String(link.a || link.sourceId || "");
    const b = String(link.b || link.targetId || "");
    if (!a || !b || a === b) continue;
    if (!byOldId.has(a) || !byOldId.has(b)) continue;
    const key = a < b ? a + ":" + b : b + ":" + a;
    if (seen.has(key)) continue;
    seen.add(key);
    connections.push(createConnection({
      sourceId: a,
      targetId: b,
      type: "related",
      label: link.reason || "",
      color: "#8B8D83",
      directed: false
    }));
  }

  return {
    thoughts,
    connections,
    groups: [],
    attachments: [],
    trash: [],
    settings: defaultSettings(),
    camera: convertLegacyCamera(legacy && legacy.camera),
    metadata: {
      schemaVersion: SCHEMA_VERSION,
      migratedFrom: LEGACY_KEY,
      migratedAt: now(),
      legacyNoteCount: notes.length,
      legacyLinkCount: links.length,
      workspaceKind: thoughts.length ? "user" : "empty",
      demoDismissed: true
    }
  };
}

export function validateMigration(legacy, migrated) {
  if (!legacy || !Array.isArray(legacy.notes)) {
    return { ok: false, reason: "Legacy payload missing notes" };
  }
  const sourceIds = new Set(legacy.notes.filter((n) => n && n.id).map((n) => String(n.id)));
  const migratedIds = new Set((migrated.thoughts || []).map((t) => t.id));
  for (const id of sourceIds) {
    if (!migratedIds.has(id)) {
      return { ok: false, reason: "Missing migrated thought " + id };
    }
  }
  for (const thought of migrated.thoughts) {
    const original = legacy.notes.find((n) => String(n.id) === thought.id);
    if (!original) continue;
    const content = original.text || original.content || "";
    if (String(thought.content) !== String(content)) {
      return { ok: false, reason: "Content changed for " + thought.id };
    }
    if (Number(original.x) && thought.x !== Number(original.x)) {
      return { ok: false, reason: "Position x changed for " + thought.id };
    }
    if (Number(original.y) && thought.y !== Number(original.y)) {
      return { ok: false, reason: "Position y changed for " + thought.id };
    }
  }
  const legacyPairs = new Set();
  for (const link of legacy.links || []) {
    const a = String(link.a || "");
    const b = String(link.b || "");
    if (!a || !b || a === b) continue;
    if (!sourceIds.has(a) || !sourceIds.has(b)) continue;
    legacyPairs.add(a < b ? a + ":" + b : b + ":" + a);
  }
  const migratedPairs = new Set(
    (migrated.connections || []).map((c) =>
      c.sourceId < c.targetId ? c.sourceId + ":" + c.targetId : c.targetId + ":" + c.sourceId
    )
  );
  for (const pair of legacyPairs) {
    if (!migratedPairs.has(pair)) {
      return { ok: false, reason: "Missing connection " + pair };
    }
  }
  return { ok: true, thoughtCount: migrated.thoughts.length, connectionCount: migrated.connections.length };
}

export function shouldMigrate(metadata, existingThoughts) {
  if (metadata && metadata.migratedFrom === LEGACY_KEY && metadata.migrationOk) return false;
  const legacy = readLegacyPayload();
  if (!legacy) return false;
  if (existingThoughts && existingThoughts.length && metadata && metadata.workspaceKind === "user" && metadata.schemaVersion === SCHEMA_VERSION) {
    return false;
  }
  return true;
}
