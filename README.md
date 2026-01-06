# FlexiWrap

FlexiWrap is a two-part system:

1) **Scraper** (Node.js): pulls listing data from a Flexmls share link and writes a JSON feed.
2) **WordPress plugin**: reads that JSON feed and serves pretty listing URLs (listings, subdivision pages, and listing detail pages).

This repository is being built in stages. Right now Stage 0–1 are in place: repo structure + a server-ready scraper orchestrator.

## Repo layout

```
flexi-wrap/
├── scraper/               # Node scraper (share link -> JSON)
├── wordpress-plugin/      # WordPress plugin (coming next)
└── docs/                  # Setup notes
```

## Quick start (scraper)

1. Copy config:

```bash
cd scraper
cp config.example.json config.json
```

2. Edit `config.json` and set:
- `shareUrl`
- `chromePath` (on Ubuntu snap installs, `/snap/bin/chromium`)

3. Install deps and run a test:

```bash
npm ci
npm run dev
```

4. Run full pipeline:

```bash
npm run full
```

Outputs will be written in `scraper/output/`.

## Notes

- The scraper intentionally uses **system Chromium** when available (better for ARM and VPS installs).
- The WordPress plugin will be designed to **consume JSON** (no massive CPT/meta imports).

