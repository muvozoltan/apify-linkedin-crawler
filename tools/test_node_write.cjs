// Egyszerű írásteszt: ha ez működik, Node és fájlírás rendben (CommonJS)
const fs = require("fs");
const outDir = "C:\\Users\\muvoz\\Desktop\\apify-linkedin\\output";
const out = outDir + "\\node_test.jsonl";

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(out, JSON.stringify({ ok: true, time: new Date().toISOString() }) + "\n", "utf8");
console.log("DONE", out);
