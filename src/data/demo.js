import { COLORS } from "../utils/helpers.js";
import { createConnection, createGroup, createThought } from "./model.js";

export function createDemoWorkspace() {
  const t = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const thoughts = [
    createThought({ id: "demo-home", title: "Home", content: "A quiet center for the rest of the map.", x: 0, y: 0, width: 280, height: 160, color: COLORS[7], type: "project", tags: ["home"], important: true, demo: true, createdAt: t - 40 * day }),
    createThought({ id: "demo-kitchen-1", title: "Sunday bread", content: "The loaf finally cracked open the right way.", x: -620, y: -280, color: COLORS[5], tags: ["kitchen"], demo: true, createdAt: t - 2 * day }),
    createThought({ id: "demo-kitchen-2", title: "Quieter mornings", content: "Coffee on the balcony before the day starts.", x: -500, y: -160, color: COLORS[0], tags: ["kitchen"], demo: true, createdAt: t - 1 * day }),
    createThought({ id: "demo-kitchen-3", title: "Tomato soup", content: "Save the roasted tomatoes from the balcony for soup.", x: -700, y: -120, color: COLORS[5], tags: ["kitchen"], demo: true }),
    createThought({ id: "demo-garden-1", title: "Balcony plants", content: "The balcony plants need water. I still want tomatoes this summer.", x: -560, y: 220, color: COLORS[1], tags: ["garden"], demo: true }),
    createThought({ id: "demo-garden-2", title: "Call mom", content: "Call mom this weekend and ask about the garden tomatoes.", x: -420, y: 300, color: COLORS[6], tags: ["people"], demo: true }),
    createThought({ id: "demo-make-1", title: "Window shelf", content: "Sketch a small weekend project: a wooden shelf by the window.", x: 520, y: -260, width: 300, height: 180, color: COLORS[3], tags: ["making"], demo: true, important: true }),
    createThought({ id: "demo-make-2", title: "Weekend tools", content: "Sand the leftover oak and oil it before building the shelf.", x: 680, y: -140, color: COLORS[3], tags: ["making"], demo: true }),
    createThought({ id: "demo-music-1", title: "Three songs", content: "March note: learn three songs on the guitar before summer.", x: 480, y: 280, color: COLORS[2], tags: ["music"], demo: true, lastOpenedAt: t - 86 * day, createdAt: t - 90 * day }),
    createThought({ id: "demo-music-2", title: "Evening practice", content: "Practice guitar for twenty minutes after dinner.", x: 640, y: 360, color: COLORS[2], tags: ["music"], demo: true, lastOpenedAt: t - 70 * day, createdAt: t - 80 * day }),
    createThought({ id: "demo-feel", title: "Scattered thoughts", content: "Feeling scattered. Writing things down so they stop circling.", x: -40, y: 340, color: COLORS[4], tags: ["feelings"], demo: true }),
    createThought({ id: "demo-cutmark", title: "CUTMARK", content: "A small shop for stickers, decals, and careful packaging.", x: 1180, y: -40, width: 320, height: 190, color: COLORS[0], type: "project", tags: ["business", "CUTMARK"], demo: true, important: true }),
    createThought({ id: "demo-etsy", title: "Etsy", content: "Listings, photos, and the first reviews.", x: 1420, y: -160, color: COLORS[5], type: "project", parentId: "demo-cutmark", tags: ["CUTMARK", "Etsy"], demo: true }),
    createThought({ id: "demo-stickers", title: "Sticker Packs", content: "A pack of quiet paper stickers for notebooks.", x: 1640, y: -240, color: COLORS[0], parentId: "demo-etsy", tags: ["Etsy"], demo: true }),
    createThought({ id: "demo-decals", title: "Custom Decals", content: "Vinyl decals cut to a customer's drawing.", x: 1660, y: -80, color: COLORS[5], parentId: "demo-etsy", tags: ["Etsy"], demo: true }),
    createThought({ id: "demo-customers", title: "Customers", content: "People who wrote back after the first orders.", x: 1400, y: 80, color: COLORS[6], type: "project", parentId: "demo-cutmark", tags: ["CUTMARK"], demo: true }),
    createThought({ id: "demo-mkt", title: "Marketing", content: "Where the shop is seen: Instagram, a simple site, local friends.", x: 1180, y: 220, color: COLORS[3], type: "project", parentId: "demo-cutmark", tags: ["CUTMARK"], demo: true }),
    createThought({ id: "demo-hebrew", title: "רעיון", content: "לשמור מחשבה בעברית על המפה.", x: -180, y: -420, color: COLORS[2], tags: ["language"], demo: true }),
    createThought({ id: "demo-russian", title: "Мысль", content: "Записать тихую мысль по-русски и вернуться к ней позже.", x: 80, y: -430, color: COLORS[1], tags: ["language"], demo: true })
  ];

  const connections = [
    createConnection({ id: "demo-c1", sourceId: "demo-kitchen-1", targetId: "demo-kitchen-2", type: "related" }),
    createConnection({ id: "demo-c2", sourceId: "demo-kitchen-2", targetId: "demo-garden-1", type: "related" }),
    createConnection({ id: "demo-c3", sourceId: "demo-garden-1", targetId: "demo-garden-2", type: "related" }),
    createConnection({ id: "demo-c4", sourceId: "demo-make-1", targetId: "demo-make-2", type: "depends on", directed: true }),
    createConnection({ id: "demo-c5", sourceId: "demo-music-1", targetId: "demo-music-2", type: "related" }),
    createConnection({ id: "demo-c6", sourceId: "demo-home", targetId: "demo-feel", type: "related" }),
    createConnection({ id: "demo-c7", sourceId: "demo-cutmark", targetId: "demo-etsy", type: "parent", directed: true }),
    createConnection({ id: "demo-c8", sourceId: "demo-etsy", targetId: "demo-stickers", type: "parent", directed: true }),
    createConnection({ id: "demo-c9", sourceId: "demo-etsy", targetId: "demo-decals", type: "parent", directed: true }),
    createConnection({ id: "demo-c10", sourceId: "demo-cutmark", targetId: "demo-home", type: "reference" }),
    createConnection({ id: "demo-c11", sourceId: "demo-hebrew", targetId: "demo-russian", type: "related" })
  ];

  const groups = [
    createGroup({ id: "demo-g-kitchen", name: "Kitchen", color: COLORS[5], memberIds: ["demo-kitchen-1", "demo-kitchen-2", "demo-kitchen-3"] }),
    createGroup({ id: "demo-g-music", name: "Music", color: COLORS[2], memberIds: ["demo-music-1", "demo-music-2"] })
  ];

  for (const thought of thoughts) {
    const group = groups.find((g) => g.memberIds.includes(thought.id));
    if (group) thought.groupId = group.id;
  }

  return { thoughts, connections, groups };
}
