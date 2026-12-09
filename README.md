# Pocket Ledger

A personal expense tracker. Plain HTML, CSS and JavaScript, with no build step and no dependencies.

## Files

- `index.html`: page structure
- `style.css`: all styling, with light and dark themes
- `script.js`: all behavior (add, edit, delete, filters, charts, budget, currency)

## Run it in VS Code

1. Open this folder with File > Open Folder.
2. Install the "Live Server" extension.
3. Right-click `index.html` and choose "Open with Live Server".

No extension? Open a terminal in this folder and run `python -m http.server 8000`,
then visit http://localhost:8000. Double-clicking `index.html` also works.

## Where your data is saved

Expenses and settings are saved in your browser's localStorage on this device.
Use the same address each time (for example always http://127.0.0.1:5500), because a
different address or browser starts with empty data. Clearing site data removes them.

## Notes

- Fonts load from Google Fonts and fall back to system fonts offline.
- The "Export all as CSV" button only appears inside the Claude viewer.

Built with plain HTML, CSS and JavaScript.
