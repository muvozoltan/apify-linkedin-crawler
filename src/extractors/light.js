// src/extractors/light.js
// Lightweight extractor for public pages: title/desc/first-paragraph/lang/hype.
// Robust: proper argv parsing, HTTP(S) with basic redirects, or parse from local file (--infile).
// Always prints valid JSON (even on errors) and exits with code 0 to keep downstream parsing stable.

const fs = require("fs");
const http = require("http");
const https = require("https");
const { URL } = require("url");

const DEFAULT_HYPE_TERMS = [
  "100%","garantált","titok","hack","meggazdagszol","biztos nyereség",
  "csodamódszer","ingyen pénz","pump"
];

function strip(s = "") { return s.toString().replace(/\s+/g, " ").trim(); }

function guessLang(text = "") {
  const huHints = ["á","é","í","ó","ö","ő","ú","ü","ű","forint","állampapír","nyugdíj","megtakarítás"];
  const scoreHu = huHints.reduce((a,w)=> a + (text.toLowerCase().includes(w) ? 1 : 0), 0);
  return scoreHu >= 2 ? "hu" : "unknown";
}

function hasHype(text = "", hypeTerms = DEFAULT_HYPE_TERMS) {
  const t = text.toLowerCase();
  return hypeTerms.some(h => t.includes(h.toLowerCase()));
}

function pickFirstParagraph(html = "") {
  const artP = html.match(/<article[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i);
  if (artP) return strip(artP[1].replace(/<[^>]+>/g,""));
  const p = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (p) return strip(p[1].replace(/<[^>]+>/g,""));
  return "";
}

function extractMeta(html = "") {
  const get = (nameRe) => {
    const re = new RegExp(`<meta[^>]+(?:name|property)=["']${nameRe}["'][^>]+content=["']([^"']+)["'][^>]*>`, "i");
    const m = html.match(re);
    return m ? strip(m[1]) : "";
  };
  return {
    titleTag: (() => {
      const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      return m ? strip(m[1]) : "";
    })(),
    ogTitle: get("og:title"),
    description: get("description"),
    ogDescription: get("og:description"),
    ogType: get("og:type")
  };
}

function fetchOnce(u) {
  return new Promise((resolve) => {
    const start = Date.now();
    let urlObj;
    try { urlObj = new URL(u); } catch(e) {
      return resolve({ status: 0, headers:{}, text:"", ms:0, error: "bad url: " + String(e) });
    }
    const mod = urlObj.protocol === "http:" ? http : https;
    const req = mod.request(urlObj, {
      method: "GET",
      headers: {
        "User-Agent": "Crawler2.0-Light/1.3 (+public-html; no-login)",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "hu-HU,hu;q=0.9,en-US;q=0.8,en;q=0.7",
        "Accept-Encoding": "identity",
        "Connection": "close"
      },
      timeout: 12000
    }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        resolve({ status: res.statusCode || 0, headers: res.headers || {}, text: data, ms: Date.now() - start });
      });
    });
    req.on("timeout", () => { req.destroy(new Error("timeout")); });
    req.on("error", (err) => {
      resolve({ status: 0, headers:{}, text:"", ms:0, error: String(err && err.message || err) });
    });
    req.end();
  });
}

async function fetchHtmlFollow(u, maxRedirects = 3) {
  let url = u;
  for (let i=0; i<=maxRedirects; i++) {
    const r = await fetchOnce(url);
    const loc = r.headers["location"] || r.headers["Location"];
    if (r.status >= 300 && r.status < 400 && loc) {
      try { url = new URL(loc, url).toString(); }
      catch { return { ...r, error: (r.error || "bad redirect location"), finalUrl: url }; }
      continue;
    }
    return { ...r, finalUrl: url };
  }
  return { status: 0, headers:{}, text:"", ms:0, error: "too many redirects", finalUrl: url };
}

function parseHtmlToObj(html = "", srcUrl = "", net = {}) {
  let meta = { titleTag: "", ogTitle: "", description: "", ogDescription: "", ogType: "" };
  let firstPara = "";
  try {
    meta = extractMeta(html || "");
    firstPara = pickFirstParagraph(html || "");
  } catch(_) {}

  const title = meta.ogTitle || meta.titleTag || "";
  const desc = meta.ogDescription || meta.description || firstPara || "";
  const sampleText = [title, desc, firstPara].filter(Boolean).join(" • ");

  const y = (new Date()).getFullYear();
  const ym = (html || "").match(/\b(20\d{2})\b/);
  const recencyHint = (ym && parseInt(ym[1],10) >= y - 1) ? "maybe_recent" : "unknown";

  return {
    url: srcUrl,
    http_status: net.status || 0,
    network_error: net.error || "",
    redirected_to: net.finalUrl && net.finalUrl !== srcUrl ? net.finalUrl : "",
    title,
    description: desc,
    first_paragraph: firstPara,
    lang_hint: guessLang(sampleText),
    hype_detected: hasHype(sampleText),
    recency_hint: recencyHint,
    og_type: meta.ogType || "",
    fetched_ms: net.ms || 0,
    text_len: (html && html.length) || 0
  };
}

function parseArgs(argv) {
  const out = { url: null, infile: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--url" && i+1 < argv.length) { out.url = argv[i+1]; i++; continue; }
    if (a.startsWith("--url=")) { out.url = a.slice(6); continue; }
    if (a === "--infile" && i+1 < argv.length) { out.infile = argv[i+1]; i++; continue; }
    if (a.startsWith("--infile=")) { out.infile = a.slice(9); continue; }
  }
  return out;
}

async function main() {
  try {
    const args = parseArgs(process.argv);
    if (!args.url && !args.infile) {
      // Always JSON, even on "argument missing"
      console.log(JSON.stringify({ error: "missing parameter: provide --url <URL> or --infile <path>" }, null, 2));
      process.exit(0);
      return;
    }

    let out;
    if (args.infile) {
      try {
        const html = fs.readFileSync(args.infile, "utf8");
        out = parseHtmlToObj(html, "file://" + args.infile, { status: 200, ms: 0, error: "", finalUrl: "file://" + args.infile });
      } catch (e) {
        out = parseHtmlToObj("", "file://" + args.infile, { status: 0, ms: 0, error: String(e), finalUrl: "file://" + args.infile });
      }
    } else {
      const r = await fetchHtmlFollow(args.url, 3);
      out = parseHtmlToObj(r.text, args.url, r);
    }

    console.log(JSON.stringify(out, null, 2));
    process.exit(0);
  } catch (e) {
    // Last-resort: still JSON
    console.log(JSON.stringify({ error: String(e) }, null, 2));
    process.exit(0);
  }
}

if (require.main === module) { main(); }

module.exports = { DEFAULT_HYPE_TERMS };

