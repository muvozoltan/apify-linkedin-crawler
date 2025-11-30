// src/diagnostics/add_linkedin_url_from_result.cjs
// Használat: node src/diagnostics/add_linkedin_url_from_result.cjs <in.jsonl> <out.jsonl>

const fs = require('fs');

function _stripGoogleRedirect(u) {
  try {
    const url = new URL(u);
    if (/^www\.google\./i.test(url.hostname) && url.pathname === '/url') {
      const q = url.searchParams.get('q');
      if (q) return decodeURIComponent(q);
    }
    return u;
  } catch { return u; }
}
function _normalizeHostHttps(u) {
  try {
    const url = new URL(u);
    if (/^m\.linkedin\.com$/i.test(url.hostname)) url.hostname = 'www.linkedin.com';
    url.protocol = 'https:';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch { return u; }
}
function _isLinkedInPost(u) {
  const rx1 = /^https:\/\/www\.linkedin\.com\/feed\/update\/urn:li:activity:\d+\/?$/i;
  const rx2 = /^https:\/\/www\.linkedin\.com\/posts\/[^/]+.*activity-\d+/i;
  const rx3 = /^https:\/\/www\.linkedin\.com\/company\/[^/]+\/posts\/\d+\/?$/i;
  return rx1.test(u) || rx2.test(u) || rx3.test(u);
}
function normalizeLinkedInUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let u = raw.trim().replace(/&amp;/g, '&');
  u = _stripGoogleRedirect(u);
  if (!/linkedin\.com/i.test(u)) return null;
  u = _normalizeHostHttps(u);
  if (!_isLinkedInPost(u)) return null;
  if (u.length > 4096) return null;
  return u;
}

const [,, inPath, outPath] = process.argv;
if (!inPath || !outPath) {
  console.error('Usage: node add_linkedin_url_from_result.cjs <in.jsonl> <out.jsonl>');
  process.exit(2);
}

const rl = require('readline').createInterface({
  input: fs.createReadStream(inPath, { encoding: 'utf8' }),
  crlfDelay: Infinity
});
const out = fs.createWriteStream(outPath, { encoding: 'utf8' });

rl.on('line', (line) => {
  if (!line.trim()) return;
  try {
    const obj = JSON.parse(line);
    if (!obj.linkedin_url) {
      const raw = obj.result_url || obj.url || obj.link || '';
      const li = normalizeLinkedInUrl(raw);
      if (li) obj.linkedin_url = li;
    }
    out.write(JSON.stringify(obj) + '\n');
  } catch {
    // sérült sor → változatlanul továbbadjuk, hogy ne vesszen el
    out.write(line + '\n');
  }
});

rl.on('close', () => out.end());
