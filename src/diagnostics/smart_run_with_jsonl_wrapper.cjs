const fs = require("fs");
const { spawnSync } = require("child_process");
const path = require("path");

function toArrayPath(srcPath) {
  const base = path.basename(srcPath, path.extname(srcPath));
  return path.join(path.dirname(srcPath), base + ".array.json");
}

function jsonlToArray(srcPath, dstPath) {
  const lines = fs.readFileSync(srcPath, "utf8").split(/\r?\n/).filter(s => s.trim().length>0);
  const arr = [];
  for (const ln of lines) {
    try { arr.push(JSON.parse(ln)); }
    catch (e) {
      console.error("WRAP_ERR: invalid JSONL line:", ln.slice(0,160));
      process.exit(2);
    }
  }
  fs.writeFileSync(dstPath, JSON.stringify(arr), { encoding: "utf8" });
  return dstPath;
}

function runOnce(args, extraEnv={}) {
  const env = Object.assign({}, process.env, extraEnv);
  const res = spawnSync("node", args, { encoding: "utf8", env });
  const out = (res.stdout||"") + (res.stderr||"");
  const exit = res.status ?? -1;
  return { exit, out };
}

function readReport(reportPath) {
  if (!fs.existsSync(reportPath)) return null;
  try {
    const raw = fs.readFileSync(reportPath, "utf8");
    return JSON.parse(raw);
  } catch { return null; }
}

(function main() {
  const argv = process.argv.slice(2);
  const must = ["--infile","--profile","--outfile","--report"];
  const idx = Object.fromEntries(must.map(k=>[k, argv.indexOf(k)]));
  if (must.some(k => idx[k] < 0)) {
    console.error("WRAP_ERR: usage: node smart_run_with_jsonl_wrapper.cjs --infile <jsonl> --profile <json> --outfile <jsonl> --report <json>");
    process.exit(3);
  }
  const infile  = argv[idx["--infile"]+1];
  const profile = argv[idx["--profile"]+1];
  const outfile = argv[idx["--outfile"]+1];
  const report  = argv[idx["--report"]+1];

  const arrayPath = toArrayPath(infile);
  jsonlToArray(infile, arrayPath);
  console.log("WRAP_INFO: JSONL -> Array:", arrayPath);

  const pipe = process.env.PIPELINE || "src/pipeline/topN_light_score.cjs";

  const attempts = [
    { name:"FLAG_infile", args:[pipe,"--infile",arrayPath,"--profile",profile,"--outfile",outfile,"--report",report], env:{} },
    { name:"FLAG_input",  args:[pipe,"--input", arrayPath,"--profile",profile,"--outfile",outfile,"--report",report], env:{} },
    { name:"FLAG_in",     args:[pipe,"--in",    arrayPath,"--profile",profile,"--outfile",outfile,"--report",report], env:{} },
    { name:"ENV_INPUT",   args:[pipe,"--profile",profile,"--outfile",outfile,"--report",report], env:{ INPUT_JSONL: arrayPath } },
    { name:"ENV+FLAG_infile", args:[pipe,"--infile",arrayPath,"--profile",profile,"--outfile",outfile,"--report",report], env:{ INPUT_JSONL: arrayPath } },
  ];

  let success = false;
  for (const att of attempts) {
    console.log("WRAP_INFO: Attempt:", att.name);
    if (fs.existsSync(report)) try { fs.unlinkSync(report); } catch {}
    if (fs.existsSync(outfile)) try { fs.unlinkSync(outfile); } catch {}

    const { exit, out } = runOnce(["node", ...att.args], att.env);
    process.stdout.write(out);
    console.log("WRAP_INFO: exit=", exit);

    const rep = readReport(report);
    if (rep && ((rep.ok===true)||(rep.OK===true)) && ((rep.count_in>0)||(rep.COUNT_IN>0))) {
      console.log("WRAP_INFO: SUCCESS on", att.name);
      success = true;
      break;
    } else {
      // ha van report, de rossz infile-t mutat, logoljuk
      if (rep) {
        const inf = rep.infile || rep.INFILE || rep.input || rep.INPUT;
        console.log("WRAP_INFO: Report infile:", inf);
      } else {
        console.log("WRAP_INFO: No/invalid report after", att.name);
      }
    }
  }

  process.exit(success ? 0 : 1);
})();
