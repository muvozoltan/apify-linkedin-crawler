// src/extractors/light.cjs
const fs = require('fs');
const readline = require('readline');
const { chromium } = require('playwright');
const args = require('minimist')(process.argv.slice(2));

const infile = args.infile || './output/res_posts_serpapi.jsonl';
const outfile = args.outfile || './output/res_posts_extracted_light.jsonl';
const verbose = args.verbose || false;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const readInterface = readline.createInterface({
    input: fs.createReadStream(infile),
    console: false
  });

  const out = fs.createWriteStream(outfile, { flags: 'w' });

  let inCount = 0;
  let outCount = 0;
  let skipped = 0;

  for await (const line of readInterface) {
    if (!line.trim()) continue;
    inCount++;

    let record;
    try {
      record = JSON.parse(line);
    } catch (e) {
      if (verbose) console.warn('❌ JSON parse error:', e.message);
      continue;
    }

    const url = record.url;
    let extracted = {
      title: null,
      summary: null,
      summary_ai: null,
      lang: "hu",
      topic_hint: null,
      author_name: null,
      author_profile: null,
      date_detected: new Date().toISOString(),
      image_url: null,
      post_hu: null,
      text_sample: null,
      score: 0,
      image_prompt: "Tartalom nem érhető el.",
      source_url: url
    };

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });

      // Cím extrakció - több szelektorral
      extracted.title = await page.evaluate(() => {
        const selectors = [
          'h1',
          'h2',
          '.break-words',
          '[class*=break-word]',
          '[data-test-post-content]',
          '.update-components-text',
          '.feed-shared-update-v2__description',
          '[dir="auto"]'
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (el?.innerText?.trim()) return el.innerText.trim();
        }
        return null;
      });

      // Tartalom extrakció
      extracted.text_sample = await page.evaluate(() => {
        const selectors = [
          '.core-break-word',
          '[class*=break-word]',
          '[data-test-post-content]',
          '.update-components-text',
          '.feed-shared-update-v2__description',
          '[dir="auto"]'
        ];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (el?.innerText?.trim()) return el.innerText.trim();
        }
        return null;
      });

      // Szerző név
      extracted.author_name = await page.evaluate(() => {
        const el = document.querySelector(
          '.feed-shared-actor__name, [class*=author], [data-control-name*=actor], span[dir="ltr"]'
        );
        return el?.innerText?.trim() || null;
      });

      // Profil URL
      extracted.author_profile = await page.evaluate(() => {
        const el = document.querySelector('a[href*="/in/"]');
        return el?.href || null;
      });

      // Kép URL
      extracted.image_url = await page.evaluate(() => {
        const img = document.querySelector('img');
        return img?.src || null;
      });

      // AI kivonat és fallback-ek
      extracted.summary_ai = extracted.text_sample?.slice(0, 300) || null;
      extracted.post_hu = extracted.text_sample || extracted.title || "Tartalom nem érhető el.";
      extracted.image_prompt = extracted.title || extracted.text_sample || "Tartalom nem érhető el.";

      // 🔎 VALIDÁLÁS: kötelező mezők
      const missing = [];
      if (!extracted.title) missing.push("title");
      if (!extracted.text_sample) missing.push("text_sample");
      if (!extracted.author_name) missing.push("author_name");

      if (missing.length > 0) {
        skipped++;
        if (verbose) console.warn(`⛔️ Kihagyva (${missing.join(', ')}): ${url}`);
        continue;
      }

      // Írás a JSONL-be
      const outputLine = JSON.stringify({ ...record, ...extracted }) + '\n';
      out.write(outputLine);
      outCount++;

      if (verbose) console.log(`✅ OK: ${url}`);
    } catch (err) {
      if (verbose) console.error(`❌ Hiba (${url}):`, err.message);
      skipped++;
      continue;
    }
  }

  await browser.close();
  out.end();

  console.log(`\n🎯 KÉSZ: ${outfile}`);
  console.log(`📊 Beolvasott: ${inCount} | Exportált: ${outCount} | Kihagyva: ${skipped}`);
})();
