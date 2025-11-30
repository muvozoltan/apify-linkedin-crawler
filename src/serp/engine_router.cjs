// src/serp/engine_router.cjs
// Cél: stabil többmotoros keresés LinkedIn-poszt URL-ekre, fallback-kel.
// Motorok: serpapi (JSON, fizetős), brave (HTML), duckduckgo (HTML).
// Kimenet: { engineUsed, urls: [<url>], rawCount }

const DEFAULT_HEADERS = { 'User-Agent': 'Crawler2.0/engine-router' };

function sleep(ms){ return new Promise(r => setTimeout(r, ms)); }

function resolveApiKey(profile) {
  const envKey = process.env.SERPAPI_KEY;
  const profKey = profile?.serp?.serpapi?.apiKey;
  return envKey && envKey.trim() ? envKey.trim() : (profKey || '').trim();
}

function buildQueryUrl(baseUrl, qParam, q, extra = {}) {
  const u = new URL(baseUrl);
  u.searchParams.set(qParam, q);
  for (const [k,v] of Object.entries(extra)) {
    if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  }
  return u.toString();
}

function extractLinkedInUrlsFromHtml(html) {
  if (!html || typeof html !== 'string') return [];
  const rx = /https?:\/\/[^\s"'<>]*linkedin\.com[^\s"'<>]*/gi;
  const set = new Set();
  for (const m of html.matchAll(rx)) {
    let u = m[0];
    // apró tisztítás
    u = u.replace(/&amp;/g, '&');
    if (u.length > 4096) continue;
    set.add(u);
  }
  return [...set];
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, { headers: { ...DEFAULT_HEADERS, ...headers } });
  if (!res.ok) {
    const text = await res.text().catch(()=>'');
    const err = new Error(`HTTP ${res.status} ${res.statusText}`);
    err.status = res.status;
    err.body = text;
    throw err;
  }
  return res.json();
}

async function fetchText(url, headers = {}) {
  const res = await fetch(url, { headers: { ...DEFAULT_HEADERS, ...headers } });
  if (!res.ok) {
    const text = await res.text().catch(()=>'');
    const err = new Error(`HTTP ${res.status} ${res.statusText}`);
    err.status = res.status;
    err.body = text;
    throw err;
  }
  return res.text();
}

async function searchSerpApi(q, cfg, profile) {
  const apiKey = resolveApiKey(profile);
  if (!apiKey) {
    const e = new Error('SERPAPI_KEY hiányzik, kihagyom a SerpApi motort');
    e.skip = true;
    throw e;
  }
  const params = { engine: cfg.engine || 'google', api_key: apiKey, num: String(cfg.num || 10) };
  const url = buildQueryUrl(cfg.baseUrl, cfg.qParam || 'q', q, params);
  const json = await fetchJson(url);
  const links = [];

  const organic = Array.isArray(json.organic_results) ? json.organic_results : [];
  for (const r of organic) if (r.link) links.push(r.link);

  const news = Array.isArray(json.news_results) ? json.news_results : [];
  for (const n of news) if (n.link) links.push(n.link);

  // Szűrés LinkedIn-re
  const li = links.filter(u => /linkedin\.com/i.test(u));
  return { engineUsed: 'serpapi', urls: [...new Set(li)], rawCount: links.length };
}

async function searchBrave(q, cfg) {
  const url = buildQueryUrl(cfg.baseUrl, cfg.qParam || 'q', q);
  const html = await fetchText(url, cfg.headers || {});
  const urls = extractLinkedInUrlsFromHtml(html);
  return { engineUsed: 'brave', urls: urls, rawCount: urls.length };
}

async function searchDuckDuckGo(q, cfg) {
  const url = buildQueryUrl(cfg.baseUrl, cfg.qParam || 'q', q);
  const html = await fetchText(url, cfg.headers || {});
  const urls = extractLinkedInUrlsFromHtml(html);
  return { engineUsed: 'duckduckgo', urls: urls, rawCount: urls.length };
}

async function withRetry(fn, cfg) {
  const maxRetries = Number(cfg.maxRetries ?? 0);
  const backoffMs  = Number(cfg.backoffMs  ?? 0);
  let lastErr;
  for (let i=0; i<=maxRetries; i++){
    try { return await fn(); }
    catch(e){
      lastErr = e;
      if (e.skip) throw e;        // kihagyható motor
      if (e.status === 429 && i < maxRetries) {
        await sleep(backoffMs || 3000);
        continue;
      }
      if (i < maxRetries) { await sleep(backoffMs || 2000); continue; }
      throw e;
    }
  }
  throw lastErr;
}

async function searchMulti(q, profileSerp) {
  const engines = profileSerp?.engines || [];
  const results = { engineUsed: null, urls: [], rawCount: 0, tried: [] };

  for (const name of engines) {
    try {
      let out;
      if (name === 'serpapi') {
        out = await withRetry(() => searchSerpApi(q, profileSerp.serpapi || {}, { serp: profileSerp }), profileSerp.serpapi || {});
      } else if (name === 'brave') {
        out = await withRetry(() => searchBrave(q, profileSerp.brave || {}), profileSerp.brave || {});
      } else if (name === 'duckduckgo') {
        out = await withRetry(() => searchDuckDuckGo(q, profileSerp.duckduckgo || {}), profileSerp.duckduckgo || {});
      } else {
        continue;
      }

      results.tried.push(name);
      if (out.urls && out.urls.length) {
        results.engineUsed = out.engineUsed;
        results.urls = [...new Set(out.urls)];
        results.rawCount = out.rawCount;
        return results;
      }
      // throttle two engines between calls
      const t = Number((profileSerp[name]?.throttleMs) ?? 1000);
      if (t) await sleep(t);
    } catch (e) {
      results.tried.push(name + ':ERR');
      // ha skip: nincs kulcs → folytassuk a következő motorral
      if (e.skip) continue;
      // ha 429: folytatjuk a következő motorral
      if (e.status === 429) continue;
      // más hiba: próbáljuk a következőt
      continue;
    }
  }
  return results;
}

module.exports = { searchMulti };
