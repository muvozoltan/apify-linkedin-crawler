import { sleep } from 'crawlee';
// Search chain: DDG Lite → DDG HTML → Brave (GET-only, SERP → LinkedIn URL listázás)

import fs from 'node:fs';
import path from 'node:path';
import { CheerioCrawler, Dataset, log } from 'crawlee';
import { Actor } from 'apify';


// Eltávolít minden site: operát az eredeti kulcsszóból
function sanitizeQuery(q) {
  if (!q) return '';
  return String(q)
    .replace(/(^|\s)site:\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}// ---- Beállítások (igény szerint állítható) ----
const requestTimeoutSecs = 30;               // teljes HTTP kérés time-out (másodperc)
const requestHandlerTimeoutSecs = 60;        // ennyi ideig futhat egy request handler (másodperc)
const maxRequestRetries = 1;                 // újrapróbálkozások száma
const country = 'hu';                        // Brave param
const langHeader = 'hu-HU,hu;q=0.9,en;q=0.8';

// Kimeneti fájl (JSONL)
const outDir = path.join(process.cwd(), 'output');
const outFile = path.join(outDir, 'linkedin_posts.jsonl');

// Biztonság kedvéért létrehozzuk a kimeneti könyvtárat
fs.mkdirSync(outDir, { recursive: true });

// Kis helper a JSONL-hez
function appendJsonl(obj) {
  fs.appendFileSync(outFile, JSON.stringify(obj, null, 0) + '\n', 'utf8');
}

// LinkedIn poszt URL-nek tekintjük ezeket a mintákat
function isLinkedinPostUrl(u) {
  try {
    const url = new URL(u);
    if (!/(\.|^)linkedin\.com$/i.test(url.hostname)) return false;
    // Poszt jellegű utak
    return /^\/(feed\/update|posts|pulse)\b/i.test(url.pathname);
  } catch {
    return false;
  }
}

// SERP-specifikus link kicsomagolás (DDG / Brave)
function unwrapSerpHref(href) {
  try {
    const u = new URL(href, 'https://dummy.serp/');
    // DDG /html vagy /lite gyakran /l/?uddg=<encoded>
    const uddg = u.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);

    // Brave néha átirányítót ad 'q' paramban – ritka, de nézzük meg
    const q = u.searchParams.get('q');
    if (q && /^https?:\/\//i.test(q)) return q;

    // Alapeset: ha rögtön teljes URL
    if (/^https?:\/\//i.test(href)) return href;
  } catch {
    // ignore
  }
  return href;
}

// DDG Lite URL
function ddgLiteUrl(query) {
  const q = sanitizeQuery(query);
// DISABLED_DDG   return `https://duckduckgo.com/lite/?q=${q}&kl=hu-hu`;
}

// DDG HTML URL
function ddgHtmlUrl(query) {
  const q = sanitizeQuery(query);
// DISABLED_DDG   return `https://html.duckduckgo.com/html/?q=${q}&kl=hu-hu`;
}

// Brave URL
function braveUrl(query) {
  const q = encodeURIComponent(String(query).trim());
  return `https://search.brave.com/search?q=${q}&source=web&country=${country}`;
}


// Keresők és címkék a routinghoz
function makeRequestDescriptor(url, label, query) {
  return { url, uniqueKey: `${label}::${url}`, userData: { label, query } };
}

function buildQueries(keywords) {
  const patterns = [
    'site:www.linkedin.com/feed/update {KW}',
    'site:www.linkedin.com/posts {KW}',
    'site:www.linkedin.com/pulse {KW}',
    'site:www.linkedin.com/activity {KW}',
    'site:www.linkedin.com/activities {KW}',
  ];

  const q = [];
  for (const kw of keywords) {
    const clean = sanitizeQuery(kw);
    if (!clean) continue;
    for (const p of patterns) {
      q.push(p.replace('{KW}', clean));
    }
  }
  // dedupe biztonságból
  return Array.from(new Set(q));
}
function extractLinks($, baseLabel, found) {
  const links = [];
  $('a[href]').each((_i, a) => {
    const raw = $(a).attr('href') || '';
    const unwrapped = unwrapSerpHref(raw);
    if (isLinkedinPostUrl(unwrapped)) {
      if (!found.has(unwrapped)) {
        found.add(unwrapped);
        links.push(unwrapped);
      }
    }
  });
  if (links.length > 0) {
    for (const href of links) log.info(`FOUND (${baseLabel}): ${href}`);
  }
  return links;
}

async function main() {
  const input = (await Actor.getInput()) || {};
  let { keywords, sanity } = input;

  if (!keywords || (Array.isArray(keywords) && keywords.length === 0)) {
    // Alapértelmezett példa kulcsszavak
    keywords = ['PMÁP', 'állampapír', 'MNB', 'infláció', 'alapkamat', 'TBSZ', 'BÉT', 'deviza', 'forint'];
  } else if (typeof keywords === 'string') {
    // CSV-ből lista
    keywords = keywords.split(',').map(s => s.trim()).filter(Boolean);
  }

  // Sanity mód: csak jelzősor a JSONL-be és kilépünk
  if (sanity) {
    log.info('SANITY MODE fut. Ez csak ellenőrzi, hogy a futás működik, nem crawl-ol.');
    appendJsonl({ sanity: true, time: new Date().toISOString(), keywords });
    log.info(`Kész. Eredmények: ${outFile}`);
    return;
  }

  log.info('READ-ONLY SERP gyűjtő (GET-only). Fallback sorrend: DDG Lite → DDG HTML → Brave. Csak LinkedIn poszt URL-eket listáz.');
  log.info(`Kulcsszavak: ${keywords.join(', ')}`);

  const queries = buildQueries(keywords);

  // Kezdő kérések (három engine mindegyik lekérdezésre)
  const startRequests = [];
  let __dbg = 0;
  for (const q of queries) {
    startRequests.push(
// DISABLED_DDG       makeRequestDescriptor(ddgLiteUrl(q), 'SERP_DDG_LITE', q),
// DISABLED_DDG // DISABLED_DDG       makeRequestDescriptor(ddgHtmlUrl(q), 'SERP_DDG_HTML', q),
      (() => {
          const brUrl = braveUrl(q);
          if (__dbg < 3) { log.info(`DBG BRAVE URL: ${brUrl}`); __dbg++; }
          return makeRequestDescriptor(brUrl, 'SERP_BRAVE', q);
        })(),
    );
  }

  const found = new Set();

  const crawler = new CheerioCrawler({
    preNavigationHooks: [
      async ({ request, log }) => {
        request.headers = Object.assign({}, request.headers, {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'hu-HU,hu;q=0.9,en-US;q=0.8,en;q=0.7',
          'Referer': 'https://search.brave.com/'
        });
        const ms = 2500 + Math.floor(Math.random() * 2500);
        await sleep(ms);
        log.debug(\preNav jitter=\ms url=\\);
      }
    ],
    minConcurrency: 1,
    maxConcurrency: 1,
    maxRequestsPerMinute: 6,
maxRequestRetries,
    requestHandlerTimeoutSecs,
    // Fejlécek + timeout *objektumként* (ez volt a hiba korábban!)
    preNavigationHooks: [
      async (_ctx, requestAsBrowserOptions) => {
        const jitter = 1500 + Math.floor(Math.random() * 1500); // 1.5–3.0 s
        await sleep(jitter);
        requestAsBrowserOptions.headers = {
          ...requestAsBrowserOptions.headers,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
          'Accept-Language': langHeader,
        };
        requestAsBrowserOptions.timeout = {
          request: requestTimeoutSecs * 1000, // ms
        };
      },
    ],
    requestHandler: async ({ request, $, response }) => {
      const { label, query } = request.userData ?? {};
      if (!$) {
        log.warning(`Nincs HTML a válaszban (${label || 'UNKNOWN'}) → átugorjuk: ${request.url}`);
        return;
      }

      let added = 0;
// DISABLED_DDG       if (label === 'SERP_DDG_LITE') {
// DISABLED_DDG         added = extractLinks($, 'DDG LITE', found).length;
// DISABLED_DDG // DISABLED_DDG       } else if (label === 'SERP_DDG_HTML') {
// DISABLED_DDG         added = extractLinks($, 'DDG HTML', found).length;
      if (label === 'SERP_BRAVE') {
        added = extractLinks($, 'BRAVE', found).length;
      } else {
        // ismeretlen címke, de még próbáljuk kinyerni
        added = extractLinks($, 'SERP', found).length;
      }

      log.info(
        `${label || 'SERP'}: összesített posztlinkek: ${found.size} | query: ${query || ''} | HTTP ${response?.statusCode ?? ''}`,
      );
    },
  });

  await crawler.run(startRequests);

  // Kiírás a JSONL-be (egy sor/URL)
  if (found.size === 0) {
    appendJsonl({
      no_results: true,
      time: new Date().toISOString(),
      keywords,
    });
  } else {
    for (const url of found) {
      appendJsonl({ url, time: new Date().toISOString() });
    }
  }

  log.info(`Kész. Eredmények: ${outFile}`);
}

Actor.main(main);
















