# DoodleMind

An infinite 2D canvas for personal thoughts. Place a thought anywhere, connect it to anything, zoom out until groups become a map of your knowledge, and come back later.

Open the canvas: https://denislopdev.github.io/doodlemind/

## What it does

- Infinite pan and zoom on a paper canvas. Thought positions stay in world coordinates.
- Create thoughts by double-clicking empty canvas, pressing the `+` button, or pressing `N`.
- Single-click to select, double-click to edit. Drag a thought to move only that thought.
- Resize thoughts, draw connections, nest projects, search, and focus on one idea.
- Semantic zoom: cards become compact shapes, nodes, then clusters as you zoom out.
- Saves locally in IndexedDB. Existing `localStorage` diaries (`doodlemind-diary-v1`) are migrated and a recoverable copy is kept.
- No account, server, or API key.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `N` | New thought at the center of the view |
| Double-click empty canvas | New thought at that point |
| Double-click a thought | Open the editor |
| Drag empty canvas | Pan |
| Space + drag, or middle mouse | Pan |
| Mouse wheel | Zoom around the cursor |
| `Ctrl/Cmd + F` | Search |
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` or `Ctrl/Cmd + Y` | Redo |
| `Ctrl/Cmd + D` | Duplicate selected thought |
| `Ctrl/Cmd + S` | Save immediately |
| `Delete` / `Backspace` | Move selected thoughts to trash |
| `Esc` | Close popups and clear selection |
| `Shift + click` | Add or remove from selection |
| `Shift + drag` empty canvas | Selection rectangle |
| `Alt + Left` / `Alt + Right` | Camera history back / forward |

## Backup and restore

Open the menu, then **Backup & Restore**.

- Export the whole workspace as JSON.
- Import a backup to replace the current workspace, after confirmation.
- Merge an imported workspace. Conflicting IDs are given new IDs.
- Export selected thoughts, a selected project, the visible canvas as PNG, or the map as SVG.
- Deleted thoughts go to Trash and can be restored with their connections.

Local browser storage is not a permanent backup and does not sync across devices. Export JSON if the notes matter.

## Run locally

Serve this folder as static files. ES modules need HTTP, not `file://`.

```bash
python3 -m http.server 8765
```

Then open `http://127.0.0.1:8765/`.

## Deploy

GitHub Pages deploys the repository root from `main` through `.github/workflows/pages.yml`. Asset paths are relative, so the app works at `/doodlemind/`.

Do not commit personal diary exports or browser storage dumps.
