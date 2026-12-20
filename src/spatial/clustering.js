import { displayTitle } from "../data/model.js";
import { hashString } from "../utils/helpers.js";

function cellKey(x, y) {
  return x + ":" + y;
}

export function clusterThoughts(thoughts, camera, view, options) {
  const cell = (options && options.cell) || 140;
  const nested = !(options && options.nested === false);
  const buckets = new Map();

  for (const thought of thoughts) {
    const sx = (thought.x - camera.x) * camera.zoom + view.width / 2;
    const sy = (thought.y - camera.y) * camera.zoom + view.height / 2;
    const cx = Math.floor(sx / cell);
    const cy = Math.floor(sy / cell);
    const key = cellKey(cx, cy);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ thought, sx, sy, cx, cy });
  }

  let clusters = [...buckets.entries()].map(([key, members]) => summarize(key, members));

  if (nested) {
    clusters = mergeNearby(clusters, cell * 1.15);
    if (camera.zoom < 0.02) clusters = mergeNearby(clusters, cell * 1.8);
  }

  return clusters.sort((a, b) => b.count - a.count);
}

function summarize(key, members) {
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const ids = [];
  const titles = [];
  const colors = new Map();
  for (const row of members) {
    x += row.thought.x;
    y += row.thought.y;
    sx += row.sx;
    sy += row.sy;
    ids.push(row.thought.id);
    titles.push(displayTitle(row.thought));
    const color = row.thought.color || "#E8E5DC";
    colors.set(color, (colors.get(color) || 0) + 1);
  }
  ids.sort();
  const count = members.length;
  const name = representativeName(members, titles);
  let bestColor = "#E8E5DC";
  let best = 0;
  for (const [color, n] of colors) {
    if (n > best) {
      best = n;
      bestColor = color;
    }
  }
  return {
    id: "cluster-" + hashString(ids.join("|")).toString(16),
    key,
    ids,
    count,
    name,
    color: bestColor,
    x: x / count,
    y: y / count,
    sx: sx / count,
    sy: sy / count,
    members: members.map((m) => m.thought)
  };
}

function representativeName(members, titles) {
  const tags = new Map();
  for (const row of members) {
    for (const tag of row.thought.tags || []) {
      tags.set(tag, (tags.get(tag) || 0) + 1);
    }
    if (row.thought.type === "project") {
      const title = displayTitle(row.thought);
      tags.set(title, (tags.get(title) || 0) + 3);
    }
  }
  let best = "";
  let n = 0;
  for (const [tag, count] of tags) {
    if (count > n) {
      best = tag;
      n = count;
    }
  }
  if (best) return best;
  const first = titles.find(Boolean) || "Thoughts";
  return first.length > 18 ? first.slice(0, 16) + "…" : first;
}

function mergeNearby(clusters, radius) {
  const used = new Set();
  const merged = [];
  for (let i = 0; i < clusters.length; i++) {
    if (used.has(i)) continue;
    const group = [clusters[i]];
    used.add(i);
    for (let j = i + 1; j < clusters.length; j++) {
      if (used.has(j)) continue;
      const a = clusters[i];
      const b = clusters[j];
      if (Math.hypot(a.sx - b.sx, a.sy - b.sy) < radius) {
        group.push(b);
        used.add(j);
      }
    }
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }
    const members = [];
    for (const cluster of group) {
      for (const thought of cluster.members) {
        members.push({ thought, sx: cluster.sx, sy: cluster.sy });
      }
    }
    const rebuilt = summarize(group.map((g) => g.key).join("+"), members.map((m) => ({
      thought: m.thought,
      sx: (m.thought._sx != null ? m.thought._sx : m.sx),
      sy: (m.thought._sy != null ? m.thought._sy : m.sy)
    })));
    // Recompute screen centroid from members using existing cluster screens as fallback.
    let sx = 0;
    let sy = 0;
    for (const cluster of group) {
      sx += cluster.sx * cluster.count;
      sy += cluster.sy * cluster.count;
    }
    rebuilt.sx = sx / rebuilt.count;
    rebuilt.sy = sy / rebuilt.count;
    merged.push(rebuilt);
  }
  return merged;
}

export function aggregateConnections(connections, clusters) {
  const owner = new Map();
  for (const cluster of clusters) {
    for (const id of cluster.ids) owner.set(id, cluster.id);
  }
  const byId = new Map(clusters.map((c) => [c.id, c]));
  const seen = new Map();
  for (const connection of connections) {
    const a = owner.get(connection.sourceId);
    const b = owner.get(connection.targetId);
    if (!a || !b || a === b) continue;
    const key = a < b ? a + ":" + b : b + ":" + a;
    const row = seen.get(key) || { source: byId.get(a), target: byId.get(b), count: 0 };
    row.count += 1;
    seen.set(key, row);
  }
  return [...seen.values()];
}
