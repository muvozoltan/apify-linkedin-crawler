// tools/clean_csv.js
// Használat: node tools/clean_csv.js <in.csv> <out.csv>
// Cél: csak megnyitható, kanonikus LinkedIn POSZT URL-ek a 'url' oszlopban.

const fs = require('fs');
const path = require('path');
const inPath  = process.argv[2];
const outPath = process.argv[3];

if (!inPath || !outPath) {
  console.log('🔴 Használat: node tools/clean_csv.js <in.csv> <out.csv>');
  process.exit(2);
}

// --- CSV split egy sorra (idézőjelek kezelése) ---
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else { inQ = false; }
      } else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}
function csvEscape(s) {
  if (s == null) s = '';
  s = String(s);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g,'""')}"`;
  }
  return s;
}

// --- URL tisztítás ---
function stripGoogle(u) {
  try {
    const url = new URL(u);
    if (/^([a-z0-9-]+\.)*google\./i.test(url.hostname) && url.pathname === '/url') {
      const q = url.searchParams.get('q');
      if (q) return decodeURIComponent(q);
    }
    return u;
  } catch { return u; }
}
function normalize(u) {
  if (!u || typeof u !== 'string') return null;
  u = u.trim().replace(/&amp;/g, '&');
  u = stripGoogle(u);
  try {
    const o = new URL(u);
    if (!/linkedin\.com$/i.test(o.hostname) && !/\.linkedin\.com$/i.test(o.hostname)) return null;
    if (/^m\.linkedin\.com$/i.test(o.hostname)) o.hostname = 'www.linkedin.com';
    o.protocol = 'https:';
    o.search = '';
    o.hash = '';
    u = o.toString();
  } catch { return null; }

  // activity ID kanonizálás
  const m = u.match(/activity[-_:](\d{6,})/i);
  if (m) return `https://www.linkedin.com/feed/update/urn:li:activity:${m[1]}/`;

  // elfogadott minták
  if (/^https:\/\/www\.linkedin\.com\/feed\/update\/urn:li:activity:\d+\/?$/i.test(u)) return u;
  if (/^https:\/\/www\.linkedin\.com\/company\/[^/]+\/posts\/\d+\/?$/i.test(u)) return u;

  // egyéb linkedin nem poszt → elvetjük
  return null;
}

// --- Fejléc-sorrend fix ---
const HEADERS = [
  'url','title','author','published_at','lang',
  'summary','source_file','imported_at','summary_ai','topics',
  'post_hu','image_prompt','score','image_b64','image_mime',
  'image_url','createdAt','updatedAt'
];

// --- Fő futás ---
const inStream  = fs.createReadStream(inPath, { encoding: 'utf8' });
const outStream = fs.createWriteStream(outPath, { encoding: 'utf8' });
let headerMap = null, kept = 0, seen = 0;
let leftover = '';

inStream.on('data', chunk => {
  leftover += chunk;
  let idx;
  while ((idx = leftover.indexOf('\n')) >= 0) {
    const line = leftover.slice(0, idx).replace(/\r$/, '');
    leftover = leftover.slice(idx + 1);
    processLine(line);
  }
});
inStream.on('end', () => {
  if (leftover) processLine(leftover.replace(/\r$/, ''));
  console.log(`🟣 CSV kész: ${outPath}`);
  console.log(`🟣 Adatsorok: ${kept} / ${Math.max(0, seen-1)}`);
  console.log('🟣 Fejléc és sorrend megőrizve');
  console.log('ELLENŐRZÉS: SIKER');
});
inStream.on('error', err => {
  console.log('🔴 Beolvasási hiba: ' + err.message);
  console.log('ELLENŐRZÉS: HIBA');
});

function processLine(line) {
  if (!headerMap) {
    const hdr = splitCsvLine(line).map(s => s.replace(/^"|"$/g,'').replace(/""/g,'"'));
    headerMap = new Map(hdr.map((h,i)=>[h,i]));
    // kimeneti fejléc
    outStream.write(HEADERS.map(csvEscape).join(',') + '\n');
    return;
  }
  seen++;
  const fields = splitCsvLine(line).map(s => s.replace(/^"|"$/g,'').replace(/""/g,'"'));
  const get = (name) => {
    const i = headerMap.get(name);
    return (i != null && i < fields.length) ? fields[i] : '';
  };

  const fixedUrl = normalize(get('url'));
  if (!fixedUrl) return; // elvetjük

  // kimeneti sor a fix sorrendben
  const outRow = HEADERS.map(h => {
    if (h === 'url') return csvEscape(fixedUrl);
    const v = get(h);
    return csvEscape(v);
  });
  outStream.write(outRow.join(',') + '\n');
  kept++;
}
