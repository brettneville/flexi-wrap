/**
 * v1.3 - Attach photos + enrich details via iframe custom report HTML
 *
 * Backward-compatible usage:
 *   node flexmls-attach-photos-by-iframe-report.js listings_all.json listings_all_with_photos.json
 *
 * Optional usage with share link:
 *   node flexmls-attach-photos-by-iframe-report.js "<share_url>" listings_all.json listings_all_with_photos.json
 *
 * Dev mode:
 *   DEV_LIMIT=10 node flexmls-attach-photos-by-iframe-report.js listings_all.json listings_all_with_photos.json
 *
 * Adds:
 *   - listing.photos (hi-res urls using cdn.photos + -o.jpg)
 *   - listing.photos_fallback (original cdn0-3 urls from report)
 *   - listing.details_raw (label -> value map, cleaned)
 *   - listing.details (normalized subset)
 *   - listing.rooms (array, cleaned)
 */

const fs = require("fs");
const axios = require("axios");
const pLimitImport = require("p-limit");
const pLimit = pLimitImport.default || pLimitImport;
const puppeteer = require("puppeteer");
const cheerio = require("cheerio");

const CHROME_PATH = process.env.FLEXIWRAP_CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH || null;

// ✅ Dev limiter (optional)
const DEV_LIMIT = process.env.DEV_LIMIT ? parseInt(process.env.DEV_LIMIT, 10) : null;

// ---------- CLI parsing (backward compatible) ----------
const arg2 = process.argv[2];
const arg3 = process.argv[3];
const arg4 = process.argv[4];

const SHARE_URL = (arg2 && /^https?:\/\//i.test(arg2)) ? arg2 : null;
const IN_FILE   = SHARE_URL ? (arg3 || "listings_all.json") : (arg2 || "listings_all.json");
const OUT_FILE  = SHARE_URL ? (arg4 || "listings_all_with_photos.json") : (arg3 || "listings_all_with_photos.json");

// If user didn’t pass SHARE_URL, try to fall back to a constant (your prior working behavior).
const FALLBACK_SHARE_URL = "https://link.flexmls.com/1wppodyxlfmi,7";
const EFFECTIVE_SHARE_URL = SHARE_URL || FALLBACK_SHARE_URL;

// ---------- IFRAME TEMPLATE ----------
const IFRAME_TEMPLATE =
  "https://link.flexmls.com/cgi-bin/mainmenu.cgi" +
  "?cmd=url+reports/dispatcher/display_custom_report.html" +
  "&wait_var=5&please_wait_override=Y&report_grid=&report_title=&fontsize=&spacing=&auto_print_report=&allow_linkbar=N" +
  "&s_supp=N&report=c,20151112212142431747000000,wysr&linkbar_toggle=&report_type=public&buscardselect=generic" +
  "&override_copyright=system&qcount=1" +
  "&c1={C1}" +
  "&tech_id=x%2720191009150834395078000000%27" +
  "&ma_tech_id=x%2720150918160742258811000000%27" +
  "&pubwebflag=true" +
  "&bas_link_tech_id=20251230211739065178000000" +
  "&publicversion=true&ups=undefined&fromshare=false&srch_rs=true";

const CONCURRENCY = 6;
const SAVE_EVERY = 50;
const TIMEOUT_MS = 45000;

// ---------- helpers ----------
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function uniq(arr) { return Array.from(new Set(arr)); }

function isSparkAny(url) {
  return /^https:\/\/cdn\d?\.photos\.sparkplatform\.com\/ncr\/\d{26}\.jpg/i.test(url);
}

function extractSparkId(url) {
  const m = String(url || "").match(/\/ncr\/(\d{26})\.jpg/i);
  return m ? m[1] : null;
}

function toHiResFromId(id) {
  return `https://cdn.photos.sparkplatform.com/ncr/${id}-o.jpg`;
}

function buildC1(techId) {
  // c1=x'LIST_TECH_ID' (encoded for URL context)
  return `x%27${encodeURIComponent(techId)}%27`;
}

async function getCookieHeaderFromShare(shareUrl) {
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: CHROME_PATH || undefined,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage();
  await page.goto(shareUrl, { waitUntil: "networkidle2", timeout: 60000 });
  await sleep(5000);
  const cookies = await page.cookies();
  await browser.close();
  return cookies.map(c => `${c.name}=${c.value}`).join("; ");
}

// ---------- v1.3: robust text cleaning + deep clean ----------
function cleanText(s) {
  return String(s || "")
    // 1) If replacement char is BETWEEN letters, it’s almost always an apostrophe
    .replace(/([A-Za-z])�([A-Za-z])/g, "$1'$2")

    // 2) Common mojibake sequences
    .replace(/â€”/g, "—")
    .replace(/â€“/g, "–")
    .replace(/â€˜|â€™/g, "'")
    .replace(/â€œ|â€�/g, '"')
    .replace(/â€¦/g, "…")

    // 3) Any remaining replacement char, treat as em dash
    .replace(/�/g, "—")

    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s+\n/g, "\n")
    .replace(/\n\s+/g, "\n")
    .trim();
}

function deepCleanStrings(value) {
  if (typeof value === "string") return cleanText(value);
  if (Array.isArray(value)) return value.map(deepCleanStrings);
  if (value && typeof value === "object") {
    for (const k of Object.keys(value)) {
      value[k] = deepCleanStrings(value[k]);
    }
  }
  return value;
}

function normalizeLabel(label) {
  return cleanText(label).replace(/\s*:\s*$/, "").trim();
}

// ---------- v1.3: photo extraction (hi-res + fallback) ----------
function extractPhotosFromHtml(html) {
  const matches = html.match(/https:\/\/cdn\d?\.photos\.sparkplatform\.com\/ncr\/\d{26}\.jpg/gi) || [];
  const fallback = uniq(matches).filter(isSparkAny);

  const ids = uniq(fallback.map(extractSparkId).filter(Boolean));
  const hiRes = ids.map(toHiResFromId);

  return { hiRes, fallback };
}

// ---------- v1.3: split crammed detail blocks into separate fields ----------
function splitCrammedValueIntoFields(details) {
  const keys = Object.keys(details);

  for (const key of keys) {
    const raw = details[key];
    if (!raw || typeof raw !== "string") continue;
    if (!raw.includes("\n")) continue;

    const lines = raw.split("\n").map(l => cleanText(l)).filter(Boolean);
    if (lines.length < 3) continue;

    const hasLabelLines = lines.some(l => /:\s*$/.test(l) || /^[^:]{2,60}:\s+/.test(l));
    if (!hasLabelLines) continue;

    const firstValue = lines.shift();
    details[key] = firstValue;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      const inline = line.match(/^([^:]{2,80}):\s*(.+)$/);
      if (inline) {
        const lbl = normalizeLabel(inline[1]);
        const val = cleanText(inline[2]);
        if (lbl && val) details[lbl] = val;
        continue;
      }

      if (/:$/.test(line)) {
        const lbl = normalizeLabel(line);
        const next = lines[i + 1] ? cleanText(lines[i + 1]) : "";
        if (lbl && next) details[lbl] = next;
        i++;
        continue;
      }
    }
  }

  return details;
}

// ---------- v1.3: DETAILS RAW CLEANUP (remove CSS/JS noise + header artifacts) ----------
function shouldDropDetailsKey(key, val) {
  const k = String(key || "").trim();
  const v = String(val || "").trim();

  if (!k) return true;

  // Drop obvious CSS/JS/config-ish keys
  const badKeyPatterns = [
    /^\./,                 // .class { ... }
    /^@media/i,
    /{.*}/,                // contains braces
    /function\s*\(/i,
    /^\s*body\s*\{/i,
    /^\s*table\s*\{/i,
    /^\s*tr\s*\{/i,
    /^\s*td\s*\{/i,
    /^\s*span\s*\{/i,
    /^\s*div\s*\{/i,
    /^\s*ul\s*\{/i,
    /^\s*li\s*\{/i,
    /^resizable$/i,
    /^buttons$/i,
    /^title$/i,
    /^"close"$/i,
  ];

  if (badKeyPatterns.some(rx => rx.test(k))) return true;

  // Drop keys that are clearly not “fields”
  const badLiteralKeys = new Set([
    "body{font-size",
    "TABLE{font-size",
    "TR{font-size",
    "TD{font-size",
    "P{font-size",
    "SPAN{font-size",
    "LI{font-size",
    "UL{font-size",
    "DIV{font-size",
    ".noprint {visibility",
    "@media print { .noprintdiv { visibility",
    ".allphotos { display",
    ".allphotos li { flex-grow",
    ".allphotos img { max-height",
    ".allphotos li",
  ]);

  for (const bad of badLiteralKeys) {
    if (k.startsWith(bad)) return true;
  }

  // Drop “header artifact” pairs (from room table parsing collisions)
  // Example: "Level" => "Length", "Length" => "Width", "Width" => "Remarks"
  if ((k === "Level" && v === "Length") ||
      (k === "Length" && v === "Width") ||
      (k === "Width" && v === "Remarks")) return true;

  // Drop "Room Name" raw blob since we store rooms[] separately
  if (k === "Room Name") return true;

  // Drop suspiciously long “key” (usually copied CSS chunk)
  if (k.length > 80) return true;

  // Drop anything that looks like CSS in the value
  if (v.includes("{") && v.includes("}") && v.length < 2000) return true;

  return false;
}

function cleanDetailsRaw(detailsRaw) {
  const out = {};
  for (const [k, v] of Object.entries(detailsRaw || {})) {
    const kk = cleanText(k);
    const vv = cleanText(v);

    if (shouldDropDetailsKey(kk, vv)) continue;

    // Also drop “key == value” for nonsense duplicates (common in noisy extracts)
    if (kk === vv && kk.length > 40) continue;

    out[kk] = vv;
  }
  return out;
}

// ---------- v1.3: details extraction ----------
function parseDetailsRawFromHtml(html) {
  const $ = cheerio.load(html);
  const details = {};

  // A) Table cell pattern: <td><b>Label:</b></td><td>Value</td>
  $("td").each((i, td) => {
    const $td = $(td);
    const strong = $td.find("b, strong").first();
    if (!strong.length) return;

    const labelMaybe = normalizeLabel(strong.text());
    if (!labelMaybe || labelMaybe.length < 2) return;

    const tdText = cleanText($td.text());
    const tdTextNoLabel = cleanText(tdText.replace(strong.text(), ""));
    let value = tdTextNoLabel;

    if (!value) {
      const next = $td.next("td");
      if (next.length) value = cleanText(next.text());
    }

    if (labelMaybe && value && value !== ":") {
      if (
        !details[labelMaybe] ||
        (details[labelMaybe] && String(details[labelMaybe]).length < String(value).length)
      ) {
        details[labelMaybe] = value;
      }
    }
  });

  // B) Fallback: scan visible text lines for "Label: Value" (short lines only)
  const bodyText = cleanText($("body").text());
  const lines = bodyText.split("\n").map(l => l.trim()).filter(Boolean);

  for (const line of lines) {
    if (line.length > 220) continue;

    const m = line.match(/^([^:]{2,60}):\s*(.+)$/);
    if (!m) continue;

    const label = normalizeLabel(m[1]);
    const value = cleanText(m[2]);

    if (!label || !value) continue;

    if (/^(marketing\/public remarks|remarks)$/i.test(label)) continue;

    if (!details[label]) details[label] = value;
  }

  // ✅ Split “crammed” values into real fields
  const split = splitCrammedValueIntoFields(details);

  // ✅ Clean out junk keys we don’t want in details_raw
  return cleanDetailsRaw(split);
}

// ---------- v1.3: rooms extraction + header removal ----------
function isRoomsHeaderRow(row) {
  const name = (row.name || "").trim().toLowerCase();
  const level = (row.level || "").trim().toLowerCase();
  const length = (row.length || "").trim().toLowerCase();
  const width = (row.width || "").trim().toLowerCase();
  const remarks = (row.remarks || "").trim().toLowerCase();

  // Matches typical header row repeated inside td cells
  const headerHit =
    (name === "room name" && level === "level") ||
    (name === "room name" && length === "length") ||
    (name === "room name" && width === "width") ||
    (name === "room name" && remarks === "remarks") ||
    (name === "room name" && level === "level" && length === "length" && width === "width");

  // Sometimes it’s split weirdly
  const headerWeird =
    (name === "room name" && level === "level") ||
    (name === "room name" && (length === "length" || width === "width" || remarks === "remarks"));

  return headerHit || headerWeird;
}

function parseRoomsFromHtml(html) {
  const $ = cheerio.load(html);

  const rooms = [];
  const headerMatchers = ["room name", "level", "length", "width", "remarks"];

  const tables = $("table").toArray();
  for (const t of tables) {
    const $t = $(t);
    const headerText = cleanText($t.find("tr").first().text()).toLowerCase();

    const hits = headerMatchers.filter(h => headerText.includes(h)).length;
    if (hits < 3) continue;

    $t.find("tr").slice(1).each((_, tr) => {
      const tds = $(tr).find("td").toArray().map(td => cleanText($(td).text()));
      if (!tds.length) return;

      const [name, level, length, width, remarks] = tds;

      if (!name || name.length < 2) return;
      if (!level && !length && !width && !remarks) return;

      const row = {
        name: name || "",
        level: level || "",
        length: length || "",
        width: width || "",
        remarks: remarks || ""
      };

      // ✅ Remove header rows
      if (isRoomsHeaderRow(row)) return;

      rooms.push(row);
    });

    if (rooms.length) break;
  }

  // ✅ final cleanup: remove any remaining “Room Name” rows, duplicates
  const cleaned = rooms.filter(r => (r.name || "").trim().toLowerCase() !== "room name");

  const seen = new Set();
  const uniqRooms = [];
  for (const r of cleaned) {
    const key = [
      (r.name || "").trim(),
      (r.level || "").trim(),
      (r.length || "").trim(),
      (r.width || "").trim(),
      (r.remarks || "").trim(),
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    uniqRooms.push(r);
  }

  return uniqRooms;
}

function normalizeDetails(detailsRaw) {
  const get = (...labels) => {
    for (const l of labels) {
      if (detailsRaw[l] !== undefined && detailsRaw[l] !== null && String(detailsRaw[l]).trim() !== "") {
        return String(detailsRaw[l]).trim();
      }
    }
    return "";
  };

  return {
    sub_type: get("Sub-Type", "Sub Type", "SubType"),
    county: get("County"),
    location_type: get("Location Type", "Location: Type"),
    subdivision: get("Subdivision"),
    secondary_subdivision: get("Secondary Subdivision"),
    city_limits: get("City Limits"),
    marketing_city: get("Marketing City"),
    elementary_school: get("Elem. School", "Elementary School", "Elem School"),
    middle_school: get("Middle School"),
    high_school: get("High School"),
    year_built: get("Year Built"),
    zoning: get("Zoning"),
    lot_acres: get("Lot Acres", "Acres"),
    lot_dimensions: get("Lot Dim", "Lot Dimensions"),
    sqft_heated_primary: get("SqFt - Heated (Primary)", "SqFt Heated (Primary)", "SqFt Heated"),
    waterfront: get("Waterfront"),
    new_construction: get("New Construction"),
    hoa: get("HOA"),
    sign_on_property: get("Sign on Property", "Sign On Property"),
    tax_assessed_value: get("Tax Assessed Value"),
    pid: get("PID"),
    tax_identifier: get("Tax Identifier"),
    deed_book: get("Deed Book"),
    deed_page: get("Deed Page"),
    plat_book: get("Plat Book"),
    plat_page: get("Plat Page"),
    total_real_estate_property_taxes: get("Total Real Estate Property Taxes", "Total Real Estate Property Taxes:"),
    tax_year: get("Tax Year"),
    lot_number: get("Lot #", "Lot #:", "Lot Number"),
  };
}

// ---------- main ----------
(async () => {
  if (!fs.existsSync(IN_FILE)) {
    console.error("Missing input file:", IN_FILE);
    process.exit(1);
  }

  let listings = JSON.parse(fs.readFileSync(IN_FILE, "utf8"));

  // ✅ Optional dev limit to reduce load while building
  if (DEV_LIMIT && Array.isArray(listings)) {
    console.log(`🧪 DEV_LIMIT active: processing first ${DEV_LIMIT} listings`);
    listings = listings.slice(0, DEV_LIMIT);
  }

  // ✅ Clean any existing text fields
  listings = deepCleanStrings(listings);

  // Resume if output exists
  if (fs.existsSync(OUT_FILE)) {
    try {
      const existing = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
      if (Array.isArray(existing) && existing.length === listings.length) {
        listings = existing;
        console.log("✅ Resume mode: loaded existing output.");
      }
    } catch {}
  }

  console.log("Getting cookies from share link...");
  const cookieHeader = await getCookieHeaderFromShare(EFFECTIVE_SHARE_URL);

  const client = axios.create({
    timeout: TIMEOUT_MS,
    headers: {
      "User-Agent": "Mozilla/5.0",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Cookie": cookieHeader,
      "Referer": EFFECTIVE_SHARE_URL,
    },
  });

  const limit = pLimit(CONCURRENCY);

  let completed = 0;
  let updated = 0;

  const tasks = listings.map((listing) => limit(async () => {
    completed++;

    const techId = listing.tech_id;
    if (!techId) return;

    const hasPhotos = Array.isArray(listing.photos) && listing.photos.length > 0;
    const hasDetails = listing.details_raw && Object.keys(listing.details_raw).length > 5;

    if (hasPhotos && hasDetails) return;

    const c1 = buildC1(techId);
    const url = IFRAME_TEMPLATE.replace("{C1}", c1);

    try {
      const res = await client.get(url);
      const html = res.data || "";

      // Photos (hi-res + fallback)
      const { hiRes, fallback } = extractPhotosFromHtml(html);
      if (!hasPhotos) listing.photos = hiRes;
      listing.photos_fallback = fallback;

      // Details (raw + normalized)
      const detailsRaw = parseDetailsRawFromHtml(html);
      listing.details_raw = detailsRaw;
      listing.details = normalizeDetails(detailsRaw);

      // Rooms
      const rooms = parseRoomsFromHtml(html);
      listing.rooms = rooms;

      // ✅ Ensure any new fields are also cleaned
      deepCleanStrings(listing);

      updated++;

      if (updated % 10 === 0) {
        console.log(
          `Updated: ${updated} | Progress: ${completed}/${listings.length} | photos=${(listing.photos||[]).length} | details=${Object.keys(detailsRaw).length} | rooms=${(listing.rooms||[]).length}`
        );
      }

      if (updated % SAVE_EVERY === 0) {
        fs.writeFileSync(OUT_FILE, JSON.stringify(listings, null, 2), "utf8");
        console.log(`💾 Saved partial output at updated=${updated}`);
      }
    } catch (e) {
      listing.photos = listing.photos || [];
      listing.photos_fallback = listing.photos_fallback || [];
      listing.details_raw = listing.details_raw || {};
      listing.details = listing.details || {};
      listing.rooms = listing.rooms || [];
      listing.enrich_error = `${e?.response?.status || ""} ${e?.message || "request failed"}`.trim();
      console.log(`⚠️ Error on ${techId}: ${listing.enrich_error}`);
    }
  }));

  await Promise.all(tasks);

  fs.writeFileSync(OUT_FILE, JSON.stringify(listings, null, 2), "utf8");
  console.log(`✅ Done. Wrote ${OUT_FILE} | Updated listings: ${updated}/${listings.length}`);
})();
