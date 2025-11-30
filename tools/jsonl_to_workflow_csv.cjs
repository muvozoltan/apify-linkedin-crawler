// tools/jsonl_to_workflow_csv.cjs
// Futtatás: node tools\jsonl_to_workflow_csv.cjs
// Cél: megtalálja a legjobb JSONL-t, kiveszi a LinkedIn poszt URL-t,
//     majd elkészíti: C:\crawler_out\workflow_trigger.csv  (fix fejléc-sorrenddel)

const fs = require('fs');
const path = require('path');

const HEADERS = [
  'url','title','author','published_at','lang',
  'summary','source_file','imported_at','summary_ai','topics',
  'post_hu','image_prompt','score','image_b64','image_mime',
  'image_url','createdAt','updatedAt'
];

function nowIso(){ return new Date().toISOString().slice(0,19); }
function csvEscape(s){
  if (s == null) s = '';
  s = String(s);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s;
}

// -------- URL normalizálás --------
function stripGoogle(u){
  try{
    const url = new URL(u);
    if (/^([a-z0-9-]+\.)*google\./i.test(url.hostname) && url.pathname === '/url'){
      const q = url.searchParams.get('q');
      if (q) return decodeURIComponent(q);
    }
    return u;
  }catch{ return u; }
}
function normalizeLinkedIn(u){
  if (!u || typeof u !== 'string') return null;
  u = u.trim().replace(/&amp;/g,'&');
  u = stripGoogle(u);
  let o;
  try{
    o = new URL(u);
  }catch{ return null; }
  if (!/linkedin\.com$/i.test(o.hostname) && !/\.linkedin\.com$/i.test(o.hostname)) return null;
  if (/^m\.linkedin\.com$/i.test(o.hostname)) o.hostname = 'www.linkedin.com';
  o.protocol = 'https:'; o.search = ''; o.hash = '';
  u = o.toString();

  // activity ID kanonizálás
  const m = u.match(/activity[-_:](\d{6,})/i);
  if (m) return `https://www.linkedin.com/feed/update/urn:li:activity:${m[1]}/`;

  // elfogadott minták
  if (/^https:\/\/www\.linkedin\.com\/feed\/update\/urn:li:activity:\d+\/?$/i.test(u)) return u;
  if (/^https:\/\/www\.linkedin\.com\/company\/[^/]+\/posts\/\d+\/?$/i.test(u)) return u;

  // egyéb linkedin nem poszt
  return null;
}

// -------- Bemenet kiválasztása --------
const root = process.cwd();
const outDir = 'C:\\crawler_out';
const candidates = [
  path.join(outDir, 'light_scored_from_res_FIXED.jsonl'),
  path.join(outDir, 'light_scored_from_res.jsonl'),
];

// utolsó res_manual_*.jsonl a .\output könyvtárból
const outputDir = path.join(root, 'output');
if (fs.existsSync(outputDir)) {
  const files = fs.readdirSync(outputDir).filter(f => /^res_manual_.*\.jsonl$/i.test(f));
  files.sort((a,b)=> fs.statSync(path.join(outputDir,b)).mtimeMs - fs.statSync(path.join(outputDir,a)).mtimeMs);
  if (files[0]) candidates.push(path.join(outputDir, files[0]));
}

let inPath = null;
for (const c of candidates) {
  if (c && fs.existsSync(c)) { inPath = c; break; }
}
if (!inPath) {
  console.log('🔴 Nem találtam bemeneti JSONL-t a következők között:');
  candidates.forEach(c => console.log('    ' + c));
  console.log('ELLENŐRZÉS: HIBA');
  process.exit(1);
}

// -------- Olvasás + írás --------
const outCsv = path.join(outDir, 'workflow_trigger.csv');
const importedAt = nowIso();
const createdAt  = importedAt;
const updatedAt  = importedAt;

let total=0, kept=0;
const w = fs.createWriteStream(outCsv, { encoding:'utf8' });
// fejlécek
w.write(HEADERS.map(csvEscape).join(',') + '\n');

const rl = require('readline').createInterface({
  input: fs.createReadStream(inPath, {encoding:'utf8'}),
  crlfDelay: Infinity
});

rl.on('line', line=>{
  if (!line || !line.trim()) return;
  total++;
  let o;
  try{ o = JSON.parse(line); } catch { return; }

  // URL forrás mezők prioritása
  const raw =
    o.linkedin_url ||
    o.result_url  ||
    o.url         ||
    o.link        ||
    o.finalUrl    ||
    o.final_url   ||
    '';

  const fixed = normalizeLinkedIn(raw);
  if (!fixed) return;

  // többi mező felvétele, ami elérhető
  const row = {
    url: fixed,
    title: o.title || '',
    author: o.author || '',
    published_at: o.published_at || '',
    lang: o.lang || '',
    summary: o.summary || '',
    source_file: path.basename(inPath),
    imported_at: importedAt,
    summary_ai: '',
    topics: Array.isArray(o.topics) ? o.topics.join('; ') : (o.topics || ''),
    post_hu: '',
    image_prompt: '',
    score: (o.score!=null ? o.score : (o.relevance!=null ? o.relevance : '')),
    image_b64: '',
    image_mime: '',
    image_url: '',
    createdAt: createdAt,
    updatedAt: updatedAt
  };

  // kimeneti sor a fix sorrendben
  const outRow = HEADERS.map(h => csvEscape(row[h]));
  w.write(outRow.join(',') + '\n');
  kept++;
});

rl.on('close', ()=>{
  w.end();
  console.log(`🟣 Forrás JSONL: ${inPath}`);
  console.log(`🟣 CSV kész: ${outCsv}`);
  console.log(`🟣 Adatsorok: ${kept} / ${total}`);
  console.log('🟣 Fejléc és sorrend megőrizve');
  console.log('ELLENŐRZÉS: SIKER');
});
rl.on('error', e=>{
  console.log('🔴 Olvasási hiba: ' + e.message);
  console.log('ELLENŐRZÉS: HIBA');
});
