# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

The static site for fandre.com (GitHub Pages, `CNAME` at root). No package.json, no bundler, no tests — plain HTML/CSS/vanilla JS, with a few Node scripts (ES modules, no dependencies) under `tree/build/` for encrypting data.

- `/` — the public landing page (`index.html`, `styles.css`, `script.js`).
- `/tree/` — a family-tree viewer. Gated by a passphrase.
- `/research/` — a genealogy research worklist. Same gate and passphrase as the tree.

**This repo is public.** Only encrypted payloads are committed (`tree/data.enc.json`, `tree/photos/*.enc`, `research/content.enc.json`). The plaintext (`tree/data.json`, `tree/*.ged`) is gitignored and must never be committed. Don't write family data, passphrases, or contact details into any tracked file.

## Running it locally

```bash
python3 -m http.server 8777
```

This is the `fandre-home` entry in `.claude/launch.json` (use `preview_start`). Opening the tree needs the family passphrase; ask the user rather than guessing or generating one.

## Architecture

**Encrypted-at-rest, decrypted in the browser.** `tree/data.enc.json` is AES-256-GCM with a PBKDF2-SHA256 key (600k iterations; the iteration count is read from the file). `tree/build/crypto.mjs` (Node webcrypto) and `crypto.subtle` in `tree.js` / `research.js` must stay in step. The unlocked passphrase is cached in `localStorage` under `fandre.tree.pass`, shared by `/tree/` and `/research/`, so one unlock covers both.

**Tree page split.**
- `tree/tree.js` owns the gate, decryption, the pedigree view, search, and the detail panel. It also draws the starfield background.
- `tree/views.js` (`window.FandreViews`) provides the fan and timeline views. It receives a narrow context via `FandreViews.init({...})` from `tree.js` (already-decrypted people plus a few formatters) and never touches the passphrase or the network. If it fails to load, the page degrades to the pedigree view alone. A former "cosmos" view was deliberately removed because it presented interpolated birth years as records — keep estimated values visibly distinguished from sourced ones.
- Photos are separate encrypted files in `tree/photos/`, fetched lazily when a person is on screen.
- `research/research.js` is a separate, smaller copy of the gate/starfield; it decrypts `research/content.enc.json` (an HTML fragment) into the page.

**Cache-busting stamps.** GitHub Pages serves JS/CSS with a ~10 minute max-age, but encrypted data is fetched no-store, so stale scripts could run against new data. `tree/build/stamp.mjs` rewrites `?v=<hash>` on asset URLs in the HTML. `encrypt.mjs` / `encrypt_page.mjs` call it with a hardcoded asset list per page — **when you add a new JS/CSS file to `tree/` or `research/`, add it to that list**, and after editing assets re-run the relevant encrypt script (or `stampAssets`) so the `?v=` hashes in `tree/index.html` and `research/index.html` update.

## Rebuilding data

Source data comes from a separate private repo (`../fandre-ged`, `tools/export_tree.py`). Full steps, photo naming rules, and passphrase-strength guidance are in `tree/build/README.md`. Short form:

```bash
python3 ../fandre-ged/tools/export_tree.py -o /tmp/tree-data.json
node tree/build/encrypt.mjs /tmp/tree-data.json tree/data.enc.json '<passphrase>'
node tree/build/encrypt_page.mjs <fragment.html> research/content.enc.json '<passphrase>'
node tree/build/add_photos.mjs <photo-dir> /tmp/tree-data.json '<passphrase>'   # then re-run encrypt.mjs
```

Use the same passphrase for every step or things won't open. Omitting it generates a new one (and prints it) — that would lock out existing links, so only do so deliberately.
