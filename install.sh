#!/usr/bin/env bash
set -euo pipefail

# FlexiWrap installer (VPS)
#
# What this does:
# - Checks for Node + npm
# - Checks for Chromium/Chrome
# - Installs npm deps for the scraper
# - Creates scraper/config.json if it doesn't exist
# - Optional: sets up cron to run the scraper on a schedule

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRAPER_DIR="$ROOT_DIR/scraper"

say() {
  echo -e "\n[FlexiWrap] $*"
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1
}

say "Starting installer in: $ROOT_DIR"

if ! need_cmd node; then
  say "❌ Node.js is not installed (node not found)."
  say "Install Node 20+ and re-run. On Ubuntu, one option is NodeSource:"
  say "  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -"
  say "  sudo apt-get install -y nodejs"
  exit 1
fi

if ! need_cmd npm; then
  say "❌ npm is not installed (npm not found)."
  exit 1
fi

NODE_V=$(node -v || true)
NPM_V=$(npm -v || true)
say "✅ Node: $NODE_V"
say "✅ npm:  $NPM_V"

# Chromium detection (snap or apt)
CHROME_PATH=""
if need_cmd chromium; then
  CHROME_PATH=$(command -v chromium)
elif need_cmd chromium-browser; then
  CHROME_PATH=$(command -v chromium-browser)
elif need_cmd google-chrome; then
  CHROME_PATH=$(command -v google-chrome)
fi

if [[ -z "$CHROME_PATH" ]]; then
  say "⚠️ Could not find Chromium/Chrome on PATH."
  say "FlexiWrap can still work, but Puppeteer needs a browser."
  say "On Ubuntu, you can install Chromium (snap):"
  say "  sudo snap install chromium"
  say "After installing, re-run this installer."
  exit 1
fi

say "✅ Found browser: $CHROME_PATH"

cd "$SCRAPER_DIR"

if [[ ! -f config.json ]]; then
  say "Creating scraper/config.json from config.example.json"
  cp config.example.json config.json
  # Best-effort: set chromePath if present in example
  if grep -q '"chromePath"' config.json; then
    # macOS sed vs GNU sed compatibility
    if sed --version >/dev/null 2>&1; then
      sed -i "s#\"chromePath\": \".*\"#\"chromePath\": \"$CHROME_PATH\"#" config.json
    else
      sed -i '' "s#\"chromePath\": \".*\"#\"chromePath\": \"$CHROME_PATH\"#" config.json
    fi
  fi
  say "⚠️ Edit scraper/config.json and set your shareUrl before running."
else
  say "config.json already exists (leaving as-is)."
fi

say "Installing scraper dependencies (npm ci)…"
npm ci

say "Test run (DEV_LIMIT=10)…"
DEV_LIMIT=10 npm run full || true

say "Installer complete."

cat <<EOF

Next steps:
  1) Edit: $SCRAPER_DIR/config.json
     - set shareUrl to your Flexmls share link

  2) Run a full scrape:
     cd $SCRAPER_DIR
     npm run full

Optional: schedule it (every 8 hours):
  crontab -e
  Add:
    0 */8 * * * cd $SCRAPER_DIR && npm run full >> $SCRAPER_DIR/logs/cron.log 2>&1
EOF
