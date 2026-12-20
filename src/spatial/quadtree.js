export class Quadtree {
  constructor(bounds, capacity, depth) {
    this.bounds = bounds;
    this.capacity = capacity || 8;
    this.depth = depth || 0;
    this.items = [];
    this.nodes = null;
  }

  clear() {
    this.items = [];
    this.nodes = null;
  }

  insert(item) {
    if (!this.contains(item)) return false;
    if (!this.nodes && (this.items.length < this.capacity || this.depth > 12)) {
      this.items.push(item);
      return true;
    }
    if (!this.nodes) this.split();
    for (const node of this.nodes) {
      if (node.insert(item)) return true;
    }
    this.items.push(item);
    return true;
  }

  split() {
    const { x, y, w, h } = this.bounds;
    const hw = w / 2;
    const hh = h / 2;
    this.nodes = [
      new Quadtree({ x, y, w: hw, h: hh }, this.capacity, this.depth + 1),
      new Quadtree({ x: x + hw, y, w: hw, h: hh }, this.capacity, this.depth + 1),
      new Quadtree({ x, y: y + hh, w: hw, h: hh }, this.capacity, this.depth + 1),
      new Quadtree({ x: x + hw, y: y + hh, w: hw, h: hh }, this.capacity, this.depth + 1)
    ];
    const current = this.items;
    this.items = [];
    for (const item of current) this.insert(item);
  }

  contains(item) {
    const b = this.bounds;
    return item.x >= b.x && item.x <= b.x + b.w && item.y >= b.y && item.y <= b.y + b.h;
  }

  intersects(range) {
    const b = this.bounds;
    return !(range.x > b.x + b.w || range.x + range.w < b.x || range.y > b.y + b.h || range.y + range.h < b.y);
  }

  query(range, out) {
    const list = out || [];
    if (!this.intersects(range)) return list;
    for (const item of this.items) {
      if (item.x >= range.x && item.x <= range.x + range.w && item.y >= range.y && item.y <= range.y + range.h) {
        list.push(item);
      }
    }
    if (this.nodes) {
      for (const node of this.nodes) node.query(range, list);
    }
    return list;
  }
}

export function buildThoughtIndex(thoughts) {
  if (!thoughts.length) {
    return new Quadtree({ x: -2000, y: -2000, w: 4000, h: 4000 });
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const thought of thoughts) {
    minX = Math.min(minX, thought.x);
    minY = Math.min(minY, thought.y);
    maxX = Math.max(maxX, thought.x);
    maxY = Math.max(maxY, thought.y);
  }
  const pad = 800;
  const tree = new Quadtree({
    x: minX - pad,
    y: minY - pad,
    w: Math.max(400, maxX - minX + pad * 2),
    h: Math.max(400, maxY - minY + pad * 2)
  });
  for (const thought of thoughts) tree.insert(thought);
  return tree;
}
