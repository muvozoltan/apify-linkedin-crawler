// src/pipeline/topN_light_score.cjs
// Szinkron JSONL feldolgozás relevancia score alapján

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const value = argv[i + 1];
      if (value && !value.startsWith('--')) {
        args[key] = value;
        i++;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

function ensureDir(p) {
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
  } catch (e) {}
}

function writeReportSafe(p, rep) {
  try {
    ensureDir(p);
    fs.writeFileSync(p, JSON.stringify(rep, null, 2), 'utf8');
  } catch (e) {
    console.error('REPORT_WRITE_FAIL:', e.message || e);
  }
}

(function main() {
  const args = parseArgs(process.argv);
  const infile   = path.resolve(args.infile  || './output/res_posts_serpapi.jsonl');
  const outfile  = path.resolve(args.outfile || './output/res_posts_scored.jsonl');
  const profilef = path.resolve(args.profile || './profiles/HU_finance.json');
  const reportf  = path.resolve(args.report  || './output/score_report.json');
  const verbose  = !!args.verbose;

  const report = {
    ok: false,
    count_in: 0,
    count_out: 0,
    infile,
    outfile,
    profile: profilef,
    errors: []
  };

  try {
    if (!fs.existsSync(infile)) throw new Error('INPUT_NOT_FOUND');
    if (!fs.existsSync(profilef)) throw new Error('PROFILE_NOT_FOUND');

    let profile = {};
    try {
      profile = JSON.parse(fs.readFileSync(profilef, 'utf8'));
    } catch {
      throw new Error('PROFILE_JSON_PARSE_ERROR');
    }

    const scorer = (item, prof) => {
      const keys = Array.isArray(prof?.keywords) ? prof.keywords : [];
      const haystack = ((item?.title || '') + ' ' + (item?.text || '')).toLowerCase();
      let score = 0;
      for (const k of keys) {
        const kw = String(k || '').toLowerCase();
        if (!kw) continue;
        score += haystack.split(kw).length - 1;
      }
      return score;
    };

    const raw = fs.readFileSync(infile, 'utf8');
    const lines = raw.split(/\r?\n/);

    const outFd = fs.openSync(outfile, 'w');
    let i = 0;

    for (const L of lines) {
      const line = (L || '').trim();
      if (!line) continue;
      i++; report.count_in++;
      try {
        const obj = JSON.parse(line);
        const score = scorer(obj, profile);
        const out = JSON.stringify({ ...obj, score }) + '\n';
        fs.writeSync(outFd, out);
        report.count_out++;
      } catch (e) {
        report.errors.push(`LINE_${i}_ERROR`);
        if (verbose) console.error('LINE_FAIL', i);
      }
    }

    fs.closeSync(outFd);
    report.ok = report.count_in > 0 && report.count_out > 0;
  } catch (e) {
    report.errors.push(`FATAL:${e.message || 'UNKNOWN'}`);
  } finally {
    writeReportSafe(reportf, report);
    console.log(`END IN=${report.count_in} OUT=${report.count_out} OK=${report.ok}`);
    if (report.errors.length) console.error(`ERRORS: ${report.errors.length}`);
  }
})();

