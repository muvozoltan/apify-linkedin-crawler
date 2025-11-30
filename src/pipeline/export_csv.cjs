// src/pipeline/export_csv.cjs
const fs = require('fs');
const readline = require('readline');
const path = require('path');
const args = require('minimist')(process.argv.slice(2));
const { parse } = require('path');

const infile = args.infile || './output/res_posts_scored.jsonl';
const outfile = args.outfile || './output/workflow_trigger.csv';
const profile = args.profile || './profiles/HU_finance.json';
const verbose = args.verbose || false;

// prioritás a score_input mezőhöz
const scoreInputPriority = ['post_hu', 'summary_ai', 'summary', 'text_sample'];

function getScoreInput(data) {
  for (const key of scoreInputPriority) {
    if (data[key]) return data[key];
  }
  return '';
}

function escapeCsv(value) {
  if (!value) return '';
  const v = String(value).replace(/"/g, '""');
  return `"${v}"`;
}

(async () => {
  const input = fs.createReadStream(infile);
  const output = fs.createWriteStream(outfile, { flags: 'w', encoding: 'utf8' });

  const rl = readline.createInterface({
    input,
    crlfDelay: Infinity
  });

  // fejléc
  const headers = [
    'source_url',
    'title',
    'summary',
    'summary_ai',
    'lang',
    'topic_hint',
    'author_name',
    'author_profile',
    'date_detected',
    'image_url',
    'post_hu',
    'text_sample',
    'score',
    'image_prompt',
    'score_input'
  ];

  output.write('\uFEFF' + headers.join(',') + '\n'); // BOM + fejléc

  let inCount = 0;
  let outCount = 0;

  for await (const line of rl) {
    inCount++;
    if (!line.trim()) continue;

    let data;
    try {
      data = JSON.parse(line);
    } catch (e) {
      if (verbose) console.error(`❌ JSON hiba sorban ${inCount}:`, e.message);
      continue;
    }

    const score_input = getScoreInput(data);

    // Kötelező mezők validálása
    if (!data.title || !score_input || !data.author_name) {
      if (verbose) console.warn(`⛔️ Sor kihagyva (hiányzó mező): ${data.source_url}`);
      continue;
    }

    const row = headers.map((h) => escapeCsv(h === 'score_input' ? score_input : data[h]));
    output.write(row.join(',') + '\n');
    outCount++;
  }

  output.end();

  console.log(`✅ Export kész: ${outfile}`);
  console.log(`📊 Sorok: bejövő = ${inCount}, exportált = ${outCount}`);
})();
