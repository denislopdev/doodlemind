import {
  downloadBlob,
  sanitizeText,
  SCHEMA_VERSION,
  uid
} from "../utils/helpers.js";
import { createConnection, createGroup, createThought, serializeWorkspace } from "./model.js";

export function exportWorkspaceJson(state, filename) {
  const payload = serializeWorkspace(state);
  payload.schemaVersion = SCHEMA_VERSION;
  payload.exportedAt = new Date().toISOString();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  downloadBlob(blob, filename || ("doodlemind-backup-" + new Date().toISOString().slice(0, 10) + ".json"));
  return payload;
}

export function validateImport(data) {
  if (!data || typeof data !== "object") return { ok: false, reason: "The file is not a DoodleMind backup." };
  const thoughts = data.thoughts || data.notes;
  if (!Array.isArray(thoughts)) return { ok: false, reason: "The backup does not contain thoughts." };
  return { ok: true };
}

function cleanThought(raw) {
  return createThought({
    ...raw,
    title: sanitizeText(raw.title || ""),
    content: sanitizeText(raw.content || raw.text || ""),
    url: sanitizeText(raw.url || ""),
    tags: Array.isArray(raw.tags) ? raw.tags.map(sanitizeText) : []
  });
}

export function normalizeImport(data) {
  const thoughts = (data.thoughts || data.notes || []).map(cleanThought);
  const connections = (data.connections || data.links || []).map((row) => createConnection({
    id: row.id,
    sourceId: row.sourceId || row.a,
    targetId: row.targetId || row.b,
    type: row.type || "related",
    label: sanitizeText(row.label || row.reason || ""),
    color: row.color || "#8B8D83",
    directed: Boolean(row.directed),
    dashed: Boolean(row.dashed)
  })).filter((c) => c.sourceId && c.targetId && c.sourceId !== c.targetId);
  const groups = (data.groups || []).map((g) => createGroup(g));
  return {
    thoughts,
    connections,
    groups,
    attachments: Array.isArray(data.attachments) ? data.attachments : [],
    trash: Array.isArray(data.trash) ? data.trash : [],
    settings: data.settings || null,
    camera: data.camera || null,
    metadata: data.metadata || {}
  };
}

export function mergeWorkspaces(current, incoming) {
  const used = new Set(current.thoughts.map((t) => t.id));
  const idMap = new Map();
  const thoughts = current.thoughts.slice();
  for (const thought of incoming.thoughts) {
    let id = thought.id;
    if (used.has(id)) {
      id = uid("thought");
    }
    idMap.set(thought.id, id);
    used.add(id);
    thoughts.push({ ...thought, id, demo: false });
  }
  for (const thought of thoughts) {
    if (thought.parentId && idMap.has(thought.parentId)) thought.parentId = idMap.get(thought.parentId);
    if (thought.groupId && incoming.groups.some((g) => g.id === thought.groupId)) {
      // remapped below
    }
  }
  const groupMap = new Map();
  const groups = current.groups.slice();
  const usedGroups = new Set(groups.map((g) => g.id));
  for (const group of incoming.groups) {
    let id = group.id;
    if (usedGroups.has(id)) id = uid("group");
    groupMap.set(group.id, id);
    usedGroups.add(id);
    groups.push({
      ...group,
      id,
      memberIds: (group.memberIds || []).map((mid) => idMap.get(mid) || mid)
    });
  }
  for (const thought of thoughts) {
    if (thought.groupId && groupMap.has(thought.groupId)) thought.groupId = groupMap.get(thought.groupId);
  }
  const connections = current.connections.slice();
  const seen = new Set(connections.map((c) => pairKey(c)));
  for (const connection of incoming.connections) {
    const sourceId = idMap.get(connection.sourceId) || connection.sourceId;
    const targetId = idMap.get(connection.targetId) || connection.targetId;
    if (!thoughts.some((t) => t.id === sourceId) || !thoughts.some((t) => t.id === targetId)) continue;
    const next = { ...connection, id: uid("connection"), sourceId, targetId };
    const key = pairKey(next);
    if (seen.has(key)) continue;
    seen.add(key);
    connections.push(next);
  }
  return {
    thoughts,
    connections,
    groups,
    attachments: [...(current.attachments || []), ...(incoming.attachments || [])],
    trash: current.trash || []
  };
}

function pairKey(c) {
  const a = c.sourceId;
  const b = c.targetId;
  return (c.directed ? a + ">" + b : (a < b ? a + ":" + b : b + ":" + a)) + ":" + (c.type || "related");
}

export function exportMapSvg(thoughts, connections, bounds) {
  const pad = 80;
  const minX = bounds.x - pad;
  const minY = bounds.y - pad;
  const width = Math.max(200, bounds.w + pad * 2);
  const height = Math.max(200, bounds.h + pad * 2);
  const byId = new Map(thoughts.map((t) => [t.id, t]));
  let body = `<rect width="100%" height="100%" fill="#F7F5EF"/>`;
  for (const connection of connections) {
    const a = byId.get(connection.sourceId);
    const b = byId.get(connection.targetId);
    if (!a || !b) continue;
    body += `<path d="M ${a.x - minX} ${a.y - minY} Q ${(a.x + b.x) / 2 - minX} ${(a.y + b.y) / 2 - minY - 24} ${b.x - minX} ${b.y - minY}" fill="none" stroke="${connection.color || "#8B8D83"}" stroke-width="1.4"/>`;
  }
  for (const thought of thoughts) {
    const w = thought.width * (thought.scale || 1);
    const h = thought.height * (thought.scale || 1);
    const x = thought.x - w / 2 - minX;
    const y = thought.y - h / 2 - minY;
    const title = escapeXml(thought.title || thought.content || "Thought");
    body += `<rect x="${x}" y="${y}" rx="18" ry="18" width="${w}" height="${h}" fill="${thought.color || "#F5E6A8"}" stroke="#8B8D83"/>`;
    body += `<text x="${x + 14}" y="${y + 28}" font-size="16" fill="#30332F">${title}</text>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
