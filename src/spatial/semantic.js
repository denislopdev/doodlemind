const LEVELS = [
  { id: "overview", max: 0.02 },
  { id: "cluster", max: 0.10 },
  { id: "node", max: 0.30 },
  { id: "compact", max: 0.70 },
  { id: "normal", max: 1.50 },
  { id: "detailed", max: Infinity }
];

export function zoomLevelFromValue(zoom, previous) {
  const z = zoom;
  if (!previous) {
    for (const level of LEVELS) {
      if (z < level.max) return level.id;
    }
    return "detailed";
  }
  const hysteresis = 0.12;
  const current = LEVELS.find((l) => l.id === previous) || LEVELS[4];
  const idx = LEVELS.indexOf(current);
  if (idx < LEVELS.length - 1) {
    const up = current.max * (1 + hysteresis);
    if (z >= up) {
      for (let i = idx + 1; i < LEVELS.length; i++) {
        if (z < LEVELS[i].max * (i === LEVELS.length - 1 ? 1 : 1 + hysteresis) || i === LEVELS.length - 1) {
          if (z < LEVELS[i].max || i === LEVELS.length - 1) return LEVELS[i].id;
        }
      }
    }
  }
  if (idx > 0) {
    const down = LEVELS[idx - 1].max * (1 - hysteresis);
    if (z < down) {
      for (let i = idx - 1; i >= 0; i--) {
        if (z < LEVELS[i].max || i === 0) return LEVELS[i].id;
      }
    }
  }
  return previous;
}

export function projectedSize(thought, zoom) {
  const w = (thought.width || 240) * (thought.scale || 1) * zoom;
  const h = (thought.height || 150) * (thought.scale || 1) * zoom;
  return { w, h, area: w * h };
}

export function representationFor(thought, zoom, level, enabled) {
  if (!enabled) return zoom >= 0.7 ? "normal" : zoom >= 0.3 ? "compact" : "node";
  const size = projectedSize(thought, zoom);
  if (level === "overview" || level === "cluster") return "hidden";
  if (size.w < 18 || size.h < 14) return "node";
  if (size.w < 72 || level === "node") return "node";
  if (size.w < 140 || level === "compact") return "compact";
  if (level === "detailed" && size.w > 180) return "detailed";
  return "normal";
}

export function shouldCluster(level, enabled) {
  if (!enabled) return false;
  return level === "cluster" || level === "overview";
}
