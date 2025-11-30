// diag_infile_probe.cjs — csak infile olvasás + minimál riport C:\crawler_out-ba

const fs = require('fs');
const path = require('path');

function parseArgs(a){const o={};for(let i=2;i<a.length;i++){const t=a[i];if(t.startsWith('--')){const k=t.slice(2);const n=a[i+1];if(n&&!n.startsWith('--')){o[k]=n;i++;}else{o[k]=true;}}}return o;}
const args = parseArgs(process.argv);

const infile  = path.resolve(args.infile || '.\\output\\res_20251018_000953.jsonl');
const outdir  = 'C:\\crawler_out';
const reportf = path.join(outdir, 'run_report.json');

const report = { ok:false, count_in:0, count_out:0, infile, outfile:path.join(outdir,'light_scored_from_res.jsonl'), profile:'.\\profiles\\HU_finance.json', errors:[] };

try {
  // stat + első 5 sor
  const st = fs.statSync(infile);
  const raw = fs.readFileSync(infile, 'utf8');
  const lines = raw.split(/\r?\n/).filter(x=>x.trim().length>0);
  report.count_in = lines.length;
  const preview = lines.slice(0,5);
  console.log(`PROBE:INFILE=${infile}`);
  console.log(`PROBE:SIZE=${st.size}`);
  console.log(`PROBE:LINES=${lines.length}`);
  console.log(`PROBE:FIRST=${preview[0]||''}`);

  report.ok = lines.length > 0;
} catch (e) {
  report.errors.push(`READ_FAIL:${e && e.message ? e.message : 'UNKNOWN'}`);
  console.error(`PROBE:ERROR=${report.errors[report.errors.length-1]}`);
} finally {
  try { fs.writeFileSync(reportf, JSON.stringify(report,null,2), 'utf8'); } catch {}
  console.log(`PROBE:DONE OK=${report.ok}`);
}
