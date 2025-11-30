const fs = require("fs");
const readline = require("readline");

async function main() {
  const path = process.argv[2];
  if (!path) {
    console.error("ERR: No input path arg.");
    process.exit(2);
  }

  const stream = fs.createReadStream(path, { encoding: "utf8" });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  let total=0, jsonOk=0, jsonErr=0, empty=0, nonJson=0, htmlLike=0, arrayLike=0, bomHits=0;
  const badSamples = [];
  const arraySamples = [];
  const nonJsonSamples = [];
  const htmlSamples = [];

  for await (const rawLine of rl) {
    total++;
    let line = rawLine;
    if (!line || !line.trim()) { empty++; continue; }

    // BOM a sor elején
    if (line.charCodeAt(0) === 0xFEFF) { bomHits++; line = line.replace(/^\uFEFF/, ""); }

    const t = line.trim();
    if (t.startsWith("{")) {
      try { JSON.parse(t); jsonOk++; }
      catch { jsonErr++; if (badSamples.length<3) badSamples.push(t); }
    } else if (t.startsWith("[")) {
      arrayLike++; if (arraySamples.length<2) arraySamples.push(t.slice(0,200));
    } else if (t.startsWith("<")) {
      htmlLike++; if (htmlSamples.length<2) htmlSamples.push(t.slice(0,200));
    } else {
      try { JSON.parse(t); jsonOk++; }
      catch { nonJson++; if (nonJsonSamples.length<2) nonJsonSamples.push(t.slice(0,200)); }
    }
  }

  console.log(`COUNT_TOTAL: ${total}`);
  console.log(`COUNT_EMPTY: ${empty}`);
  console.log(`COUNT_JSON_OK: ${jsonOk}`);
  console.log(`COUNT_JSON_ERR: ${jsonErr}`);
  console.log(`COUNT_ARRAYLIKE: ${arrayLike}`);
  console.log(`COUNT_HTMLLIKE: ${htmlLike}`);
  console.log(`COUNT_NONJSON: ${nonJson}`);
  console.log(`COUNT_BOM_HITS: ${bomHits}`);

  if (badSamples.length) {
    console.log("SAMPLE_BAD_LINES_START");
    for (const s of badSamples) console.log(s);
    console.log("SAMPLE_BAD_LINES_END");
  }
  if (arraySamples.length) {
    console.log("SAMPLE_ARRAY_LINES_START");
    for (const s of arraySamples) console.log(s);
    console.log("SAMPLE_ARRAY_LINES_END");
  }
  if (nonJsonSamples.length) {
    console.log("SAMPLE_NONJSON_LINES_START");
    for (const s of nonJsonSamples) console.log(s);
    console.log("SAMPLE_NONJSON_LINES_END");
  }
  if (htmlSamples.length) {
    console.log("SAMPLE_HTML_LINES_START");
    for (const s of htmlSamples) console.log(s);
    console.log("SAMPLE_HTML_LINES_END");
  }
}

main().catch((e) => {
  console.error("ERR_RUNTIME:", e && e.message ? e.message : e);
  process.exit(1);
});
