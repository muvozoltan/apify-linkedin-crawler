// src/pipeline/smoke_write_report.cjs
// CÉL: garantált run_report.json létrehozás. Nincs függőség.

const fs = require('fs');
const path = require('path');

function parseArgs(a){
  const o={}; for(let i=2;i<a.length;i++){const t=a[i];if(t.startsWith('--')){
    const k=t.slice(2); const n=a[i+1]; if(n && !n.startsWith('--')){o[k]=n;i++;} else {o[k]=true;}
  }} return o;
}
function ensureDir(p){ try{ fs.mkdirSync(p,{recursive:true}); }catch{} }

const args = parseArgs(process.argv);
const reportf = path.resolve(args.report || '.\\output\\run_report.json');

const report = {
  ok: false,
  count_in: 0,
  count_out: 0,
  infile: args.infile || '.\\output\\res_20251018_000953.jsonl',
  outfile: args.outfile || '.\\output\\light_scored_from_res.jsonl',
  profile: args.profile || '.\\profiles\\HU_finance.json',
  errors: ["SMOKE:TEST_ONLY"]
};

try {
  ensureDir(path.dirname(reportf));
  fs.writeFileSync(reportf, JSON.stringify(report, null, 2), 'utf8');
  console.log('SMOKE:REPORT_WRITTEN', reportf);
  process.exit(0);
} catch (e) {
  console.error('SMOKE:WRITE_FAIL', e && e.message ? e.message : String(e));
  process.exit(1);
}
