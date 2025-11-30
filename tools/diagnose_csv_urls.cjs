// tools/diagnose_csv_urls.cjs
// Használat: node tools/diagnose_csv_urls.cjs <in.csv> [maxSamples]
// Kimenet: összesítés kategóriák szerint + 5-5 minta kategóriánként.

const fs = require('fs');
const inPath = process.argv[2];
const MAX = parseInt(process.argv[3] || '5', 10);

if (!inPath) {
  console.log('🔴 Használat: node tools/diagnose_csv_urls.cjs <in.csv> [maxSamples]');
  console.log('ELLENŐRZÉS: HIBA');
  process.exit(2);
}

function splitCsvLine(line){
  const out=[]; let cur=''; let inQ=false;
  for(let i=0;i<line.length;i++){
    const ch=line[i];
    if(inQ){
      if(ch==='"'){ if(line[i+1]==='"'){ cur+='"'; i++; } else inQ=false; }
      else cur+=ch;
    } else {
      if(ch==='"') inQ=true;
      else if(ch===','){ out.push(cur); cur=''; }
      else cur+=ch;
    }
  }
  out.push(cur);
  return out;
}

function category(u){
  if(!u || typeof u!=='string') return 'EMPTY';
  u=u.trim();
  if(!u) return 'EMPTY';
  let raw=u;

  // Google redirect?
  if (/^https?:\/\/[^/]*google\.[^/]+\/url\?/i.test(raw)) return 'GOOGLE_REDIRECT';

  // Host vizsgálat
  let host=''; try{ host = new URL(raw).hostname.toLowerCase(); } catch { return 'INVALID_URL'; }
  if (!host.endsWith('linkedin.com')) return 'NON_LINKEDIN';

  // Linkedin al-típusok
  if (/^m\.linkedin\.com$/i.test(host)) return 'MOBILE_LINKEDIN';

  // POSZT minták
  if (/^https:\/\/(www\.)?linkedin\.com\/feed\/update\/urn:li:activity:\d+\/?$/i.test(raw)) return 'POST_CANONICAL';
  if (/^https:\/\/(www\.)?linkedin\.com\/posts\/[^/]+.*activity-\d+/i.test(raw)) return 'POST_ACTIVITY_STYLE';
  if (/^https:\/\/(www\.)?linkedin\.com\/company\/[^/]+\/posts\/\d+\/?$/i.test(raw)) return 'POST_COMPANY';

  // Egyéb, gyakori LinkedIn oldalak
  if (/\/in\//i.test(raw)) return 'PROFILE_PAGE';
  if (/\/pulse\//i.test(raw)) return 'PULSE_ARTICLE';
  if (/\/events\//i.test(raw)) return 'EVENT';
  if (/\/news\//i.test(raw)) return 'NEWSROOM';
  if (/\/jobs\//i.test(raw)) return 'JOBS';
  if (/\/feed\//i.test(raw)) return 'FEED_OTHER';
  return 'OTHER_LINKEDIN';
}

const rs = fs.createReadStream(inPath, {encoding:'utf8'});
let leftover=''; let header=null; let urlIdx=-1;
const buckets=new Map();

function push(cat, val){
  if(!buckets.has(cat)) buckets.set(cat, {count:0, samples:[]});
  const b=buckets.get(cat);
  b.count++;
  if(b.samples.length<MAX) b.samples.push(val);
}

rs.on('data', chunk=>{
  leftover+=chunk;
  let i;
  while((i=leftover.indexOf('\n'))>=0){
    const line=leftover.slice(0,i).replace(/\r$/,'');
    leftover=leftover.slice(i+1);
    if(header===null){
      const cols=splitCsvLine(line).map(s=>s.replace(/^"|"$/g,'').replace(/""/g,'"'));
      header=cols;
      urlIdx=cols.indexOf('url');
      continue;
    }
    const fields=splitCsvLine(line).map(s=>s.replace(/^"|"$/g,'').replace(/""/g,'"'));
    const u = urlIdx>=0 && urlIdx<fields.length ? fields[urlIdx] : '';
    const cat = category(u);
    push(cat, u);
  }
});
rs.on('end', ()=>{
  console.log('🟣 Diagnózis összefoglaló:');
  const totals=[...buckets.entries()].sort((a,b)=>b[1].count-a[1].count);
  let sum=0; for(const [,v] of totals) sum+=v.count;
  for(const [cat, v] of totals){
    console.log(`    ${cat}: ${v.count}`);
  }
  console.log('🟣 Minták kategóriánként:');
  for(const [cat, v] of totals){
    console.log(`    ${cat}:`);
    for(const s of v.samples){ console.log(`        ${s}`); }
  }
  console.log(`🟣 Összes sor a CSV-ben (fejléc nélkül): ${sum}`);
  console.log('ELLENŐRZÉS: SIKER');
});
rs.on('error', e=>{
  console.log('🔴 Olvasási hiba: ' + e.message);
  console.log('ELLENŐRZÉS: HIBA');
});
