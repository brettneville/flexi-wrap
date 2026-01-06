#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

function nowIso() {
  return new Date().toISOString();
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function safeIntFromPrice(s) {
  // "1,429,000" -> 1429000
  const n = String(s || '').replace(/[^0-9]/g, '');
  return n ? parseInt(n, 10) : null;
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .trim()
    .replace(/&/g, 'and')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function buildAddressSlug(listing) {
  const street = listing?.shortaddress || [listing?.house_nbr, listing?.streetname, listing?.streetsuffix]
    .filter(Boolean)
    .join(' ')
    .trim();
  const city = listing?.city;
  const state = listing?.state;
  const zip = listing?.zip;
  return slugify([street, city, state, zip].filter(Boolean).join(' '));
}

function getSubdivisionRaw(listing) {
  return (
    listing?.details?.subdivision ||
    listing?.subdivision ||
    ''
  );
}

function extractPhotoObjects(photos) {
  // Input photos are hi-res URLs, ex:
  // https://cdn.photos.sparkplatform.com/ncr/20240930125507371328000000-o.jpg
  // Output objects with id, original, resize template
  const out = [];
  for (const url of Array.isArray(photos) ? photos : []) {
    const m = String(url).match(/https:\/\/cdn\.photos\.sparkplatform\.com\/(\w+)\/(\d{26})-o\.jpg/i);
    if (!m) continue;
    const cdn = m[1];
    const id = m[2];
    out.push({
      id,
      cdn,
      original: `https://cdn.photos.sparkplatform.com/${cdn}/${id}-o.jpg`,
      resize_template: `https://cdn.resize.sparkplatform.com/${cdn}/{w}x{h}/true/${id}-o.jpg`
    });
  }
  // Deduplicate by id
  const seen = new Set();
  return out.filter(p => (seen.has(p.id) ? false : (seen.add(p.id), true)));
}

function fingerprintListing(listing) {
  // Lightweight change detector for future incremental updates.
  // This is not used to skip enrichment yet, but it is stored.
  const parts = {
    list_nbr: listing?.list_nbr || null,
    status: listing?.status || null,
    list_price: listing?.list_price || null,
    total_br: listing?.total_br || null,
    total_bath: listing?.total_bath || null,
    sqft: listing?.details?.sqft_heated_primary || listing?.sqft_heated_primary || null,
    mod_timestamp: listing?.mod_timestamp || null,
    subdivision: getSubdivisionRaw(listing) || null
  };
  return crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex');
}

function normalizeListings(listings) {
  const out = [];
  for (const l of Array.isArray(listings) ? listings : []) {
    const mlsId = l?.list_nbr ? String(l.list_nbr) : null;
    const subdivisionRaw = getSubdivisionRaw(l);
    const subdivisionKey = subdivisionRaw ? slugify(subdivisionRaw) : '';

    const photosBest = Array.isArray(l?.photos) ? l.photos : [];

    const normalized = {
      ...l,
      mls_id: mlsId,
      list_price_num: safeIntFromPrice(l?.list_price),
      address_slug: buildAddressSlug(l),
      subdivision_raw: subdivisionRaw || '',
      subdivision_key: subdivisionKey,
      photos_objects: extractPhotoObjects(photosBest),
      flexiwrap_fingerprint: fingerprintListing(l),
      flexiwrap_updated_at: nowIso()
    };

    out.push(normalized);
  }
  return out;
}

function runNodeScript(scriptPath, args, envOverrides) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      stdio: 'inherit',
      env: { ...process.env, ...envOverrides }
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve();
      reject(new Error(`${path.basename(scriptPath)} exited with code ${code}`));
    });
  });
}

function parseArgs(argv) {
  const out = { mode: 'full' };
  for (const a of argv.slice(2)) {
    if (a === '--full') out.mode = 'full';
    if (a === '--incremental') out.mode = 'incremental';
    if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

(async () => {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log('FlexiWrap Scraper\n\nUsage:\n  node run.js --full\n  node run.js --incremental\n\nConfig:\n  Copy scraper/config.example.json to scraper/config.json and edit shareUrl.\n');
    process.exit(0);
  }

  const configPath = process.env.FLEXIWRAP_CONFIG || path.join(__dirname, 'config.json');
  const examplePath = path.join(__dirname, 'config.example.json');

  if (!fs.existsSync(configPath)) {
    console.error(`Missing config.json at: ${configPath}`);
    console.error(`Copy ${examplePath} to ${configPath} and edit shareUrl.`);
    process.exit(1);
  }

  const config = readJson(configPath);
  const shareUrl = config.shareUrl;
  if (!shareUrl) {
    console.error('config.json is missing shareUrl');
    process.exit(1);
  }

  const outputDir = path.resolve(__dirname, config.outputDir || './output');
  const logsDir = path.resolve(__dirname, config.logsDir || './logs');
  const stateDir = path.resolve(__dirname, config.stateDir || './state');

  ensureDir(outputDir);
  ensureDir(logsDir);
  ensureDir(stateDir);

  const exportFile = config.exportFile || 'listings_all.json';
  const finalFile = config.finalFile || 'listings_all_with_photos.json';
  const tmpSuffix = config.tmpSuffix || '.next';

  const exportPath = path.join(outputDir, exportFile);
  const finalPath = path.join(outputDir, finalFile);
  const finalNextPath = path.join(outputDir, finalFile + tmpSuffix);

  const runId = nowIso().replace(/[:.]/g, '-');
  const runSummaryPath = path.join(logsDir, `run-${runId}.json`);

  const envOverrides = {
    FLEXIWRAP_CHROME_PATH: config.chromePath || '',
    DEV_LIMIT: config.devLimit ? String(config.devLimit) : (process.env.DEV_LIMIT || '')
  };

  const startedAt = nowIso();
  const summary = {
    run_id: runId,
    mode: args.mode,
    started_at: startedAt,
    share_url: shareUrl,
    export_path: exportPath,
    final_path: finalPath,
    ok: false,
    error: null,
    counts: {
      exported: 0,
      final: 0
    }
  };

  try {
    // NOTE: Incremental is a staged feature.
    // For now, it runs a full pipeline but records fingerprints for future diffing.
    if (args.mode === 'incremental') {
      console.log('\n[FlexiWrap] Incremental mode is not yet selective; running a full refresh for now.\n');
    }

    // 1) Export
    console.log(`\n[FlexiWrap] Exporting listings -> ${exportPath}\n`);
    await runNodeScript(path.join(__dirname, 'scripts', 'flexmls-export-all-json.js'), [shareUrl, exportPath], envOverrides);

    const exported = readJson(exportPath);
    summary.counts.exported = Array.isArray(exported) ? exported.length : 0;

    // 2) Enrich
    console.log(`\n[FlexiWrap] Enriching details/photos -> ${finalNextPath}\n`);
    await runNodeScript(
      path.join(__dirname, 'scripts', 'flexmls-attach-photos-by-iframe-report.js'),
      [shareUrl, exportPath, finalNextPath],
      envOverrides
    );

    let finalListings = readJson(finalNextPath);
    summary.counts.final = Array.isArray(finalListings) ? finalListings.length : 0;

    // 3) Normalize
    console.log(`\n[FlexiWrap] Normalizing output fields...\n`);
    finalListings = normalizeListings(finalListings);
    writeJson(finalNextPath, finalListings);

    // 4) Validate (sanity check)
    const min = config?.run?.validateMinListings ?? 0;
    if (min && summary.counts.final < min) {
      throw new Error(`Sanity check failed: only ${summary.counts.final} listings (min ${min}). Keeping last-good output.`);
    }

    // 5) Atomic swap
    if (fs.existsSync(finalPath) && config?.run?.keepLastGoodCopy) {
      const backupPath = path.join(outputDir, finalFile + `.lastgood-${runId}.json`);
      fs.copyFileSync(finalPath, backupPath);
    }

    fs.renameSync(finalNextPath, finalPath);

    summary.ok = true;
    summary.ended_at = nowIso();

    if (config?.run?.writeRunSummary) {
      writeJson(runSummaryPath, summary);
    }

    console.log(`\n[FlexiWrap] ✅ Success. Final JSON -> ${finalPath}`);
    console.log(`[FlexiWrap] Exported: ${summary.counts.exported} | Final: ${summary.counts.final}`);
  } catch (err) {
    summary.ok = false;
    summary.ended_at = nowIso();
    summary.error = String(err?.message || err);

    try {
      if (config?.run?.writeRunSummary) writeJson(runSummaryPath, summary);
    } catch (_) {}

    console.error(`\n[FlexiWrap] ❌ Failed: ${summary.error}`);
    process.exit(1);
  }
})();
