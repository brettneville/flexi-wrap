# FlexiWrap Server Setup (VPS)

These notes are tuned for Ubuntu 22.04+ on either ARM (aarch64) or x86_64.

## 1) Prereqs

- Node.js 20+
- npm 10+
- Chromium/Chrome available on the server

On Ubuntu (snap Chromium):

```bash
sudo apt update
sudo apt install -y snapd
sudo snap install chromium
```

## 2) Install

```bash
git clone <your-repo-url>
cd flexi-wrap/scraper
cp config.example.json config.json
nano config.json
npm ci
npm run full
```

Outputs land in `scraper/output/`.

## 3) Cron schedule (example)

Run every 8 hours:

```bash
crontab -e
```

Add:

```cron
0 */8 * * * cd /path/to/flexi-wrap/scraper && /usr/bin/npm run full >> ./logs/cron.log 2>&1
```

## 4) Chromium path

On snap installs the path is commonly:
- `/snap/bin/chromium`

Set `chromePath` in `scraper/config.json`.
