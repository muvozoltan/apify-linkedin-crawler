const fs = require("fs");
const { spawnSync } = require("child_process");
const path = require("path");

function jsonlToArrayFile(srcPath) {
  const lines = fs.readFileSync(srcPath, "utf8").split(/\r?\n/).filter(s => s.trim().length>0);
  const arr = [];
  for (const ln of lines) {
    try { arr.push(JSON.parse(ln)); }
    catch (e) {
      console.error("WRAP_ERR: invalid JSONL line:", ln.slice(0,160));
      process.exit(2);
    }
  }
  const tmpName = path.join(path.dirname(srcPath), path.basename(srcPath, path.extname(srcPath)) + ".wrapped.jsonl"); // megtartjuk a .jsonl mintát
  fs.writeFileSync(tmpName, JSON.stringify(arr), { encoding: "utf8" });
  return tmpName;
}

(function main() {
  const argv = process.argv.slice(2);
  // kötelezők: --infile <..> --profile <..> --outfile <..> --report <..>
  const idxIn = argv.indexOf("--infile");
  const idxPr = argv.indexOf("--profile");
  const idxOut= argv.indexOf("--outfile");
  const idxRep= argv.indexOf("--report");
  if (idxIn<0 || idxPr<0 || idxOut<0 || idxRep<0) {
    console.error('WRAP_ERR: usage: node run_with_jsonl_wrapper.cjs --infile <jsonl> --profile <json> --outfile <jsonl> --report <json>');
    process.exit(3);
  }

  const infile  = argv[idxIn+1];
  const profile = argv[idxPr+1];
  const outfile = argv[idxOut+1];
  const report  = argv[idxRep+1];

  // Konverzió
  const wrapped = jsonlToArrayFile(infile);
  console.log("WRAP_INFO: Converted JSONL -> Array:", wrapped);

  // Pipeline meghívás a konvertált fájllal (flag nevek változatlanul)
  const runArgs = [
    process.env.PIPELINE || "src/pipeline/topN_light_score.cjs",
    "--infile", wrapped,
    "--profile", profile,
    "--outfile", outfile,
    "--report", report
  ];

  const res = spawnSync("node", runArgs, { encoding: "utf8" });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  process.exit(res.status ?? 0);
})();
