// src/pipeline/run_wrapper.cjs
// SIGINT/SIGTERM/timeout esetén is RIportot ír. Élő log.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function parseArgs(argv){const o={};for(let i=2;i<argv.length;i++){const a=argv[i];if(a.startsWith('--')){const k=a.slice(2);const n=argv[i+1];if(n&&!n.startsWith('--')){o[k]=n;i++;}else{o[k]=true;}}}return o;}
function ensureDir(p){try{fs.mkdirSync(p,{recursive:true});}catch{}}
function writeReport(reportPath, status){ try{ ensureDir(path.dirname(reportPath)); fs.writeFileSync(reportPath, JSON.stringify(status, null, 2), 'utf8'); }catch{} }

const args = parseArgs(process.argv);
const nodeExe = process.execPath;
const script  = path.resolve('./src/pipeline/topN_light_score.cjs');

const infile   = path.resolve(args.infile  || '.\\output\\res_20251018_000953.jsonl');
const profilef = path.resolve(args.profile || '.\\profiles\\HU_finance.json');
const outfile  = path.resolve(args.outfile || '.\\output\\light_scored_from_res.jsonl');
const reportf  = path.resolve(args.report  || '.\\output\\run_report.json');
const timeoutMs = Number(args.timeout || 20000); // 20s próba

const logDir = path.resolve('./_tmp');
ensureDir(logDir);
const outLog = path.join(logDir, 'child.stdout.log');
const errLog = path.join(logDir, 'child.stderr.log');

const status = { ok:false, count_in:0, count_out:0, infile, outfile, profile: profilef, errors:[] };

try { ensureDir(path.dirname(outfile)); fs.writeFileSync(path.resolve('./output/.write_test'), 'ok'); }
catch(e){ status.errors.push(`FATAL:OUTPUT_DIR_WRITE:${e.message}`); writeReport(reportf,status); process.exit(1); }

// élő log fájlok nullázása
try { fs.writeFileSync(outLog, ''); fs.writeFileSync(errLog, ''); } catch{}

const childArgs = [
  script, '--infile', infile, '--profile', profilef,
  '--outfile', outfile, '--report', reportf, '--verbose'
];

const child = spawn(nodeExe, childArgs, { stdio: ['ignore', 'pipe', 'pipe'] });

const t = setTimeout(() => {
  status.errors.push('FATAL:TIMEOUT');
  try { child.kill('SIGKILL'); } catch {}
}, timeoutMs);

child.stdout.on('data', d => {
  const s = d.toString();
  process.stdout.write(s);
  try { fs.appendFileSync(outLog, s); } catch {}
});
child.stderr.on('data', d => {
  const s = d.toString();
  process.stderr.write(s);
  try { fs.appendFileSync(errLog, s); } catch {}
});

function finalize(tag){
  clearTimeout(t);

  let existing = null;
  try { existing = JSON.parse(fs.readFileSync(reportf,'utf8')); } catch {}

  if (existing) {
    existing.errors = Array.isArray(existing.errors)?existing.errors:[];
    if (tag) existing.errors.push(tag);
    try { fs.writeFileSync(reportf, JSON.stringify(existing,null,2),'utf8'); } catch {}
  } else {
    if (tag) status.errors.push(tag);
    writeReport(reportf, status);
  }
}

process.on('SIGINT',  () => { finalize('FATAL:SIGINT');  try{child.kill('SIGKILL');}catch{} process.exit(1); });
process.on('SIGTERM', () => { finalize('FATAL:SIGTERM'); try{child.kill('SIGKILL');}catch{} process.exit(1); });

child.on('exit', (code) => {
  finalize(code === 0 ? null : `CHILD_EXIT_CODE_${code}`);
  process.exit(0);
});
