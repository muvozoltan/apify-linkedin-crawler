// tools/peek_jsonl.cjs
// Használat: node tools\peek_jsonl.cjs <in.jsonl> [N]
// Kiírja: mely mezőkben van URL (linkedin_url, result_url, url, link), és 5-5 mintát.

const fs = require('fs');
const path = require('path');

const inPath = process.argv[2];
const N = parseInt(process.argv[3] || '10', 10);
if (!inPath || !fs.existsSync(inPath)) {
  console.log('🔴 Hiányzik vagy nem található bemenet: ' + inPath);
  console.log('ELLENŐRZÉS: HIBA');
  process.exit(1);
}

const fields = ['linkedin_url','result_url','url','link','finalUrl','final_url'];
const buckets = Object.fromEntries(fields.map(f=>[f,{count:0,samples:[]}]));
let rows=0;

const rl = require('readline').createInterface({
  input: fs.createReadStream(inPath, {encoding:'utf8'}),
  crlfDelay: Infinity
});

rl.on('line', line=>{
  if (!line || !line.trim()) return;
  rows++;
  let o; try{ o = JSON.parse(line); } catch { return; }
  for (const f of fields) {
    const v = o[f];
    if (typeof v === 'string' && v.trim().length > 0) {
      buckets[f].count++;
      if (buckets[f].samples.length < 5) buckets[f].samples.push(v);
    }
  }
});

rl.on('close', ()=>{
  console.log('🟣 Forrás: ' + inPath);
  console.log('🟣 Sorok összesen: ' + rows);
  for (const f of fields) {
    const b = buckets[f];
    console.log(`🟣 ${f}: ${b.count} találat`);
    if (b.samples.length) {
      console.log(`    Minták (${f}):`);
      for (const s of b.samples) console.log('        ' + s);
    }
  }
  console.log('ELLENŐRZÉS: SIKER');
});
