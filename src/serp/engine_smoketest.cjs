// src/serp/engine_smoketest.cjs
// Használat: node src/serp/engine_smoketest.cjs profiles/HU_finance.json
const fs = require('fs');
const { searchMulti } = require('./engine_router.cjs');

(async () => {
  const profPath = process.argv[2] || 'profiles/HU_finance.json';
  const prof = JSON.parse(fs.readFileSync(profPath, 'utf8'));
  const serp = prof.serp || {};
  const q = (serp.testQueries && serp.testQueries[0]) || 'site:linkedin.com/feed/update pénzügy';

  const t0 = Date.now();
  let res;
  try {
    res = await searchMulti(q, serp);
  } catch (e) {
    console.error('ERR:', e.message);
    process.exit(2);
  }
  const dt = Date.now() - t0;

  const sample = (res.urls || []).slice(0, 5);
  const out = {
    engineUsed: res.engineUsed,
    tried: res.tried,
    urlCount: res.urls.length,
    durationMs: dt,
    sample
  };
  console.log(JSON.stringify(out, null, 2));
})();
