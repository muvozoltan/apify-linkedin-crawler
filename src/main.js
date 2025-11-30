// src/main.js — Brave-alapú SERP crawler → LinkedIn poszt URL-ek JSONL-be
import fs from 'node:fs';
import path from 'node:path';
import { Actor } from 'apify';
import { CheerioCrawler, log, sleep } from 'crawlee';

/** ===== Beállítások (óvatos tempó 429 ellen) ===== */
const OUTPUT_FILE = path.join(process.cwd(), 'output', 'linkedin_posts.jsonl');
const COUNTRY = 'hu';
const LANG_HEADER = 'hu-HU,hu;q=0.9,en;q=0.8';
const REQUEST_TIMEOUT_SECS = 30;
const REQUEST_HANDLER_TIMEOUT_SECS = 60;
// 429 elkerülése: lassú tempó
const MAX_RPM = 3;             // kérés/perc
const MAX_REQUEST_RETRIES = 1; // minimális újrapróbálkozás
const DEFAULT_MAX_REQUESTS = 12;
const DEFAULT_MAX_CONCURRENCY = 1;

/** ===== Globális cooldown 429 esetére ===== */
let COOLDOWN_UNTIL = 0;
function nowMs() { return Date.now(); }

/** ===== Segédek ===== */
function ensureFile(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, '');
}
function appendJsonl(filePath, items) {
  if (!items || !items.length) return;
  ensureFile(filePath);
  const lines = items.map((x) => JSON.stringify(x)).join('\n') + '\n';
  fs.appendFileSync(filePath, lines, 'utf8');
}

function sanitizeQuery(q) {
  if (!q) return '';
  return String(q).replace(/(^|\s)site:\S+/g, ' ').replace(/\s+/g, ' ').trim();
}

function braveUrl(query) {
  const q = encodeURIComponent(String(query).trim());
  return `https://search.brave.com/search?q=${q}&source=web&country=${COUNTRY}`;
}

function makeRequestDescriptor(url, label, query) {
  return { url, uniqueKey: `${label}::${url}`, userData: { label, query } };
}

function buildQueries(keywords) {
  const patterns = [
    'site:www.linkedin.com/feed/update {KW}',
    'site:www.linkedin.com/posts {KW}',
    'site:www.linkedin.com/activity {KW}',
    'site:www.linkedin.com/activities {KW}',
    // Pulse külön kezelhető; hagyjuk a minták közt, de alapesetben szűrjük.
    'site:www.linkedin.com/pulse {KW}',
  ];
  const res = [];
  for (const kw of keywords) {
    const clean = sanitizeQuery(kw);
    if (!clean) continue;
    for (const p of patterns) res.push(p.replace('{KW}', clean));
  }
  return Array.from(new Set(res));
}

/** LinkedIn poszt/aktivitás jellegű URL-ek felismerése + kinyerés */
const POSTLIKE_RE =
  /https?:\/\/(?:[a-z]+\.)?linkedin\.com\/(?:feed\/update|posts|activity|in\/[^\/?#]+\/recent-activity\/posts|company\/[^\/?#]+\/posts)[^"'<>\s]*/gi;

function extractLinkedinUrls($, html, { allowPulse = false, strictPostLike = true } = {}) {
  const hrefs = [];
  $('a[href*="linkedin.com"]').each((_, el) => {
    const h = $(el).attr('href');
    if (h) hrefs.push(h);
  });
  const fromRegex = html.match(POSTLIKE_RE) || [];
  const all = [...hrefs, ...fromRegex];

  const normalized = all
    .map((u) => {
      try {
        if (u.startsWith('/')) u = 'https://www.linkedin.com' + u;
        const urlObj = new URL(u, 'https://www.linkedin.com');
        if (!urlObj.hostname.endsWith('linkedin.com')) return null;
        urlObj.search = '';
        urlObj.hash = '';
        return urlObj.toString();
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter((u) => (allowPulse ? true : !/linkedin\.com\/pulse\//.test(u)))
    .filter((u) =>
      strictPostLike
        ? /linkedin\.com\/(feed\/update|posts|activity|in\/[^\/?#]+\/recent-activity\/posts|company\/[^\/?#]+\/posts)/.test(u)
        : true,
    );

  return Array.from(new Set(normalized));
}

/** ===== Főprogram ===== */
await Actor.main(async () => {
  const input = (await Actor.getInput()) || {};
  let {
    keywords,
    sanity = false,
    allowPulse = false,
    strictPostLike = true,
    maxRequests = DEFAULT_MAX_REQUESTS,
    maxConcurrency = DEFAULT_MAX_CONCURRENCY,
  } = input;

  // Alapértelmezett kulcsszavak (a te korábbi listád)
  if (!keywords || (Array.isArray(keywords) && keywords.length === 0)) {
    keywords = ['PMÁP', 'állampapír', 'MNB', 'infláció', 'alapkamat', 'TBSZ', 'BÉT', 'deviza', 'forint'];
  } else if (typeof keywords === 'string') {
    keywords = keywords.split(',').map((s) => s.trim()).filter(Boolean);
  }

  ensureFile(OUTPUT_FILE);

  if (sanity) {
    log.info('SANITY MODE: csak jelzést írunk ki, nincs crawl.');
    appendJsonl(OUTPUT_FILE, [{ sanity: true, time: new Date().toISOString(), keywords }]);
    log.info(`Kész. Eredmények: ${OUTPUT_FILE}`);
    return;
  }

  const queries = buildQueries(keywords);
  log.info(`Kulcsszavak: ${keywords.join(', ')}`);
  log.info(`Lekérdezések száma: ${queries.length}`);

  // Seed kérések (Brave)
  const startRequests = [];
  let dbg = 0;
  for (const q of queries) {
    const url = braveUrl(q);
    if (dbg < 3) {
      log.info(`DBG Brave URL: ${url}`);
      dbg++;
    }
    startRequests.push(makeRequestDescriptor(url, 'SERP_BRAVE', q));
  }

  let totalFound = 0;

  const crawler = new CheerioCrawler({
    minConcurrency: 1,
    maxConcurrency,
    maxRequestsPerMinute: MAX_RPM,
    maxRequestRetries: MAX_REQUEST_RETRIES,
    requestHandlerTimeoutSecs: REQUEST_HANDLER_TIMEOUT_SECS,

    preNavigationHooks: [
      async (_ctx, requestAsBrowserOptions) => {
        // Ha aktív cooldown van 429 miatt, kivárjuk
        const waitMs = Math.max(0, COOLDOWN_UNTIL - nowMs());
        if (waitMs > 0) {
          await sleep(waitMs);
        }

        // Lassú jitter: 5–8s
        const jitter = 5000 + Math.floor(Math.random() * 3000);
        await sleep(jitter);

        requestAsBrowserOptions.headers = {
          ...requestAsBrowserOptions.headers,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': LANG_HEADER,
          'Referer': 'https://search.brave.com/',
        };
        requestAsBrowserOptions.timeout = { request: REQUEST_TIMEOUT_SECS * 1000 };
      },
    ],

    requestHandler: async ({ request, $, body }) => {
      if (!$) {
        console.log(`SKIP non-HTML: ${request.url}`);
        return;
      }
      const html = $.html?.() || (typeof body === 'string' ? body : body?.toString?.() ?? '');
      const urls = extractLinkedinUrls($, html, { allowPulse, strictPostLike });

      if (urls.length) {
        totalFound += urls.length;
        const items = urls.map((url) => ({
          url,
          source: request.loadedUrl || request.url,
          query: request.userData?.query ?? null,
          ts: new Date().toISOString(),
        }));
        appendJsonl(OUTPUT_FILE, items);
      }

      console.log(
        `FOUND ${urls.length} LinkedIn URLs | pulse:${allowPulse ? 'on' : 'off'} strict:${strictPostLike ? 'on' : 'off'} | ${request.url}`,
      );
    },

    failedRequestHandler: async ({ request, error }) => {
      const msg = error?.message || '';
      // 429 → globális cooldown 60–120s
      if (msg.includes('429') || /status code.*429/i.test(msg)) {
        const extra = 60000 + Math.floor(Math.random() * 60000); // 60–120 s
        COOLDOWN_UNTIL = Math.max(COOLDOWN_UNTIL, nowMs() + extra);
        log.warning(`429 detected. Global cooldown for ~${Math.round(extra/1000)}s. URL: ${request.url}`);
      } else {
        log.error(`Request failed ${request.url}: ${error?.message}`);
      }
    },
  });

  await crawler.addRequests(startRequests.slice(0, maxRequests));
  await crawler.run();

  if (totalFound === 0) {
    appendJsonl(OUTPUT_FILE, [
      { no_results: true, time: new Date().toISOString(), keywords, note: 'No LinkedIn post-like URLs found.' },
    ]);
  }

  log.info(`Kész. Eredmények: ${OUTPUT_FILE} | összesen talált URL: ${totalFound}`);
});









