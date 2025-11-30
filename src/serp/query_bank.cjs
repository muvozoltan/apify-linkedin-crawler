// src/serp/query_bank.cjs
// Cél: releváns LinkedIn POSZT találatok maximalizálása SERP-en.
// Kimenet: getQueries(profile) → tömb, mindegyik kész, erősített lekérdezés.

const BASE_SITE = 'site:linkedin.com';
const POST_PATH = '(feed/update OR posts OR activity)';
const HU_ONLY   = 'lang:hu'; // SerpApi értelmezi, HTML scrape-en csak jelzés

// Negatív minták, hogy NE profil/cikk jöjjön
const NEG = [
  '-site:linkedin.com/in',        // személyes profil
  '-site:linkedin.com/company/*/people',
  '-site:linkedin.com/pulse',     // cikk
  '-site:linkedin.com/news',      // hírszoba
  '-site:linkedin.com/jobs',      // állások
  '-site:linkedin.com/events'     // események
].join(' ');

// Főtémák (HU pénzügy)
const THEMES = [
  '"pénzügy"', '"befektetés"', '"nyugdíj"', '"megtakarítás"',
  '"infláció"', '"kamat"', '"állampapír"', '"BAMOSZ"', '"TBSZ"',
  '"egészségbiztosítás"', '"vállalati biztosítás"', '"ESG"'
];

// Minták konkrét formátumokra
const PATTERNS = [
  // poszt-szöveg célzás
  `${BASE_SITE}/ ${POST_PATH} ${HU_ONLY}`,
  // hashtag célzás
  `${BASE_SITE}/ ${POST_PATH} ${HU_ONLY} "#pénzügy"`,
  // szerző + activity id tipikus minta
  `${BASE_SITE}/feed/update/ urn:li:activity`
];

// Kombinátor
function expandThemes() {
  const out = new Set();
  for (const t of THEMES) {
    // általános posztkeresés
    out.add(`${BASE_SITE}/ ${POST_PATH} ${t} ${HU_ONLY} ${NEG}`);
    // hashtag célzás
    out.add(`${BASE_SITE}/ ${POST_PATH} ${t} "#linkedin" ${HU_ONLY} ${NEG}`);
    // rövid kombináció
    out.add(`${BASE_SITE}/ ${t} ${HU_ONLY} ${NEG}`);
  }
  // minták hozzá
  for (const p of PATTERNS) out.add(`${p} ${NEG}`);
  return [...out];
}

// Publikus API
function getQueries(/*profile*/) {
  // később profilból vehetünk iparági kulcsszavakat is
  return expandThemes();
}

module.exports = { getQueries };
