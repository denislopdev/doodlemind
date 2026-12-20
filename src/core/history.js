import { clone } from "../utils/helpers.js";

export class HistoryManager {
  constructor(limit) {
    this.limit = limit || 80;
    this.undoStack = [];
    this.redoStack = [];
    this.locked = false;
  }

  capture(label, state) {
    if (this.locked) return;
    this.undoStack.push({ label, state: clone(state) });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo(current) {
    if (!this.undoStack.length) return null;
    const entry = this.undoStack.pop();
    this.redoStack.push({ label: entry.label, state: clone(current) });
    return entry;
  }

  redo(current) {
    if (!this.redoStack.length) return null;
    const entry = this.redoStack.pop();
    this.undoStack.push({ label: entry.label, state: clone(current) });
    return entry;
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
  }
}
