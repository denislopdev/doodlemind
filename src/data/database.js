import { SCHEMA_VERSION } from "../utils/helpers.js";

const DB_NAME = "doodlemind";
const DB_VERSION = 2;
const STORES = [
  "thoughts",
  "connections",
  "groups",
  "attachments",
  "settings",
  "camera",
  "trash",
  "metadata"
];

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: name === "settings" || name === "camera" || name === "metadata" ? "id" : "id" });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB could not be opened"));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

function requestToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class Database {
  constructor() {
    this.db = null;
    this.lastError = null;
  }

  async open() {
    this.db = await openDb();
    return this.db;
  }

  async getAll(store) {
    const tx = this.db.transaction(store, "readonly");
    return requestToPromise(tx.objectStore(store).getAll());
  }

  async get(store, id) {
    const tx = this.db.transaction(store, "readonly");
    return requestToPromise(tx.objectStore(store).get(id));
  }

  async put(store, value) {
    const tx = this.db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    await txDone(tx);
  }

  async putMany(store, values) {
    const tx = this.db.transaction(store, "readwrite");
    const os = tx.objectStore(store);
    for (const value of values) os.put(value);
    await txDone(tx);
  }

  async delete(store, id) {
    const tx = this.db.transaction(store, "readwrite");
    tx.objectStore(store).delete(id);
    await txDone(tx);
  }

  async clear(store) {
    const tx = this.db.transaction(store, "readwrite");
    tx.objectStore(store).clear();
    await txDone(tx);
  }

  async replaceAll(payload) {
    const tx = this.db.transaction(STORES, "readwrite");
    for (const store of STORES) tx.objectStore(store).clear();
    for (const thought of payload.thoughts || []) tx.objectStore("thoughts").put(thought);
    for (const connection of payload.connections || []) tx.objectStore("connections").put(connection);
    for (const group of payload.groups || []) tx.objectStore("groups").put(group);
    for (const attachment of payload.attachments || []) tx.objectStore("attachments").put(attachment);
    for (const item of payload.trash || []) tx.objectStore("trash").put(item);
    tx.objectStore("settings").put({ id: "app", ...(payload.settings || {}) });
    tx.objectStore("camera").put({ id: "main", ...(payload.camera || { x: 0, y: 0, zoom: 1 }) });
    tx.objectStore("metadata").put({
      id: "app",
      schemaVersion: SCHEMA_VERSION,
      ...(payload.metadata || {})
    });
    await txDone(tx);
  }

  async loadWorkspace() {
    const [thoughts, connections, groups, attachments, trash, settings, camera, metadata] = await Promise.all([
      this.getAll("thoughts"),
      this.getAll("connections"),
      this.getAll("groups"),
      this.getAll("attachments"),
      this.getAll("trash"),
      this.get("settings", "app"),
      this.get("camera", "main"),
      this.get("metadata", "app")
    ]);
    return {
      thoughts,
      connections,
      groups,
      attachments,
      trash,
      settings: settings || null,
      camera: camera || null,
      metadata: metadata || null
    };
  }

  async saveWorkspace(state) {
    try {
      await this.replaceAll(state);
      this.lastError = null;
      return { ok: true };
    } catch (err) {
      this.lastError = err;
      const quota = err && (err.name === "QuotaExceededError" || err.code === 22);
      return {
        ok: false,
        quota,
        message: quota
          ? "The browser is out of storage space. Export a backup, then remove unused images or thoughts."
          : "DoodleMind could not save to this browser. Your latest changes may not persist."
      };
    }
  }
}

export { DB_NAME, DB_VERSION };
