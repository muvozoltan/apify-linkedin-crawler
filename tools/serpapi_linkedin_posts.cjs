// SerpApi LinkedIn post crawler – pénzügyi kulcsszavak betanítva (HU_finance)
const fs = require("fs");
const path = require("path");
const https = require("https");

const API_KEY = process.env.SERPAPI_KEY;
if (!API_KEY) {
  console.error("NO_SERPAPI_KEY");
  process.exit(2);
}

// --- 19 pénzügyi kulcsszó ---
const keywords = [
  "PMÁP", "BMÁP", "DKJ", "állampapír", "TBSZ", "megtakarítás", "nyugdíj",
  "adóoptimalizálás", "portfólió", "ETF", "MÁK", "hozam", "kamat",
  "bizalmi vagyonkezelés", "ESG", "infláció", "forint",
  "pénzügyi edukáció", "piaci elemzés"
];

// --- lekérdezés sablon ---
function buildQueries() {
  return keywords.map(k =>
    `site:linkedin.com (inurl:"/posts/" OR inurl:"/feed/update/") ${k} -site:linkedin.com/help -site:learning.linkedin.com -site:linkedin.com/pulse -inurl:/company/ -inurl:/in/`
  );
}

const queries = buildQueries();

const allow = /^https:\/\/www\.linkedin\.com\/(posts|feed\/update)/i;
const block = /(\/company\/|\/in\/|linkedin\.com\/pulse|learning\.linkedin\.com|\/help)/i;

const outDir = "C:\\Users\\muvoz\\Desktop\\apify-linkedin\\output";
const outFile = path.join(outDir, "res_posts_serpapi.jsonl");
fs.mkdirSync(outDir, { recursive: true });
const out = fs.createWriteStream(outFile, { flags: "w", encoding: "utf8" });

function fetchSerp(query) {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({
      engine: "google",
      api_key: API_KEY,
      google_domain: "google.hu",
      hl: "hu",
      gl: "hu",
      lr: "lang_hu",
      num: "20",
      device: "desktop",
      no_cache: "true",
      q: query,
    });
    const url = `https://serpapi.com/search.json?${params.toString()}`;
    https
      .get(url, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            reject(new Error("JSON_PARSE"));
          }
        });
      })
      .on("error", (err) => reject(err));
  });
}

(async () => {
  let total = 0;
  for (const q of queries) {
    try {
      const data = await fetchSerp(q);
      const items = [
        ...(data.organic_results || []),
        ...(data.top_stories || []),
        ...(data.inline_videos || []),
      ];
      for (const it of items) {
        const url = (it.link || it.url || "").trim();
        if (!url) continue;
        if (!allow.test(url)) continue;
        if (block.test(url)) continue;
        out.write(JSON.stringify({ keyword: q, url, source: "serpapi" }) + "\n");
        total++;
      }
      await new Promise((r) => setTimeout(r, 1500));
    } catch (e) {
      console.error("ERR_QUERY", q.substring(0, 50), e.message);
    }
  }
  out.end();
  console.log("DONE_TOTAL", total);
  console.log(outFile);
})();
