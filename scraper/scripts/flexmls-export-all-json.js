/**
 * Flexmls Share Link → Export ALL Listings as JSON
 *
 * Usage:
 *   node flexmls-export-all-json.js "https://link.flexmls.com/1wppodyxlfmi,7" listings_all.json
 *
 * Dev mode (limit requests/results):
 *   DEV_LIMIT=10 node flexmls-export-all-json.js "https://link.flexmls.com/1wppodyxlfmi,7" listings_all.json
 *
 * What it does:
 * 1) Opens the share link with Puppeteer
 * 2) Captures the POST payload used for cmd=srv+srch_rs/allsearch.html
 * 3) Captures cookies needed to replay requests
 * 4) Replays the request with paging bindex/eindex until all listings are fetched (or DEV_LIMIT)
 * 5) Writes a clean JSON array to disk
 */

const fs = require("fs");
const puppeteer = require("puppeteer");
const axios = require("axios");
const qs = require("qs");

const CHROME_PATH = process.env.FLEXIWRAP_CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH || null;

const SHARE_URL = process.argv[2];
const OUT_FILE = process.argv[3] || "listings_all.json";

// ✅ Dev limiter (optional)
const DEV_LIMIT = process.env.DEV_LIMIT ? parseInt(process.env.DEV_LIMIT, 10) : null;

if (!SHARE_URL) {
  console.error('Missing URL.\nExample: node flexmls-export-all-json.js "https://link.flexmls.com/xxxx,7" listings_all.json');
  process.exit(1);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

(async () => {
  // 1) Open share link and capture the paging POST payload
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: CHROME_PATH || undefined,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });

  let pagingPostData = null;

  page.on("request", (req) => {
    const url = req.url();
    const rt = req.resourceType();
    if (rt !== "xhr" && rt !== "fetch") return;

    if (!url.includes("mainmenu-compress.cgi")) return;

    const pd = req.postData() || "";
    if (
      pd.includes("cmd=srv+srch_rs%2Fallsearch.html") ||
      pd.includes("cmd=srv+srch_rs/allsearch.html")
    ) {
      pagingPostData = pd;
    }
  });

  console.log("Loading share page...");
  await page.goto(SHARE_URL, { waitUntil: "networkidle2", timeout: 60000 });

  // Give time for the allsearch request to fire
  await sleep(9000);

  const cookies = await page.cookies();
  await browser.close();

  if (!pagingPostData) {
    console.error("❌ Could not capture paging POST payload for allsearch.html. Try increasing the wait time.");
    process.exit(1);
  }

  // Cookie header
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");

  // Parse captured POST string into object
  const baseParams = qs.parse(pagingPostData);

  const endpoint = "https://link.flexmls.com/cgi-bin/mainmenu-compress.cgi";

  // Determine page size
  const pageSize = parseInt(baseParams.howmanytoshow || "100", 10);

  console.log(`Captured paging request. Page size: ${pageSize}`);

  // Axios client
  const client = axios.create({
    timeout: 60000,
    headers: {
      "User-Agent": "Mozilla/5.0",
      "Accept": "*/*",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "Cookie": cookieHeader,
      "Origin": "https://link.flexmls.com",
      "Referer": SHARE_URL,
    },
  });

  // 2) Fetch first page to get total listings count
  baseParams.bindex = "1";
  baseParams.eindex = String(pageSize);

  console.log("Fetching first page to get total count...");
  const firstRes = await client.post(endpoint, qs.stringify(baseParams));

  let firstJson;
  try {
    firstJson = typeof firstRes.data === "string" ? JSON.parse(firstRes.data) : firstRes.data;
  } catch (e) {
    console.error("❌ First response was not valid JSON. Sample:");
    console.error(String(firstRes.data).slice(0, 500));
    process.exit(1);
  }

  const totalReported =
    firstJson?.setupData?.counts?.results_totallistings ||
    firstJson?.setupData?.counts?.current_grid_totallistings;

  if (!totalReported) {
    console.error("❌ Could not read total listing count from response JSON.");
    console.log("Keys:", Object.keys(firstJson || {}));
    process.exit(1);
  }

  // ✅ Apply dev limit to *how far we page*
  const totalToFetch = DEV_LIMIT ? Math.min(totalReported, DEV_LIMIT) : totalReported;

  console.log(`✅ Total listings reported by server: ${totalReported}`);
  if (DEV_LIMIT) console.log(`🧪 DEV_LIMIT active: will fetch up to ${totalToFetch} listings`);

  // 3) Collect listings into a map (dedupe by list_nbr)
  const listingMap = new Map();

  function ingest(json) {
    const arr = json?.listingData?.listings;
    if (!Array.isArray(arr)) return 0;

    let count = 0;

    for (const row of arr) {
      if (DEV_LIMIT && listingMap.size >= DEV_LIMIT) break;

      const key = row?.list_nbr ? String(row.list_nbr) : row?.tech_id ? String(row.tech_id) : null;
      if (!key) continue;

      listingMap.set(key, row);
      count++;
    }

    return count;
  }

  ingest(firstJson);
  console.log(`Collected ${listingMap.size} listings so far...`);

  // If dev limit satisfied, stop early
  if (DEV_LIMIT && listingMap.size >= DEV_LIMIT) {
    const finalEarly = Array.from(listingMap.values()).slice(0, DEV_LIMIT);
    fs.writeFileSync(OUT_FILE, JSON.stringify(finalEarly, null, 2), "utf8");
    console.log(`✅ DEV_LIMIT satisfied. Wrote ${OUT_FILE} with ${finalEarly.length} listings`);
    return;
  }

  // 4) Fetch remaining pages (bounded by totalToFetch)
  for (let start = 1 + pageSize; start <= totalToFetch; start += pageSize) {
    const end = Math.min(totalToFetch, start + pageSize - 1);

    baseParams.bindex = String(start);
    baseParams.eindex = String(end);
    baseParams.direction = "down";
    baseParams.selind = "1";

    console.log(`Fetching ${start}-${end}...`);

    const res = await client.post(endpoint, qs.stringify(baseParams));
    let json;
    try {
      json = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    } catch (e) {
      console.warn("⚠️ Skipping page due to JSON parse failure. Sample:", String(res.data).slice(0, 200));
      continue;
    }

    const added = ingest(json);
    console.log(`  -> got ${added} rows; unique total now ${listingMap.size}`);

    if (DEV_LIMIT && listingMap.size >= DEV_LIMIT) break;

    // light throttle
    await sleep(200);
  }

  let final = Array.from(listingMap.values());
  if (DEV_LIMIT) final = final.slice(0, DEV_LIMIT);

  fs.writeFileSync(OUT_FILE, JSON.stringify(final, null, 2), "utf8");
  console.log(`✅ Wrote ${OUT_FILE} with ${final.length} unique listings`);
})();
