// Usage: node scripts/validate-seed.mjs <file.json> <idPrefix>
import { readFileSync } from 'node:fs';
const [file, prefix] = process.argv.slice(2);
const data = JSON.parse(readFileSync(file, 'utf8'));
const POS = ['verb','phrasal_verb','noun','adjective','adverb','phrase','collocation','other'];
const errors = [];
const seenId = new Set(), seenEn = new Set();
if (!Array.isArray(data)) { console.error('Top level must be an array'); process.exit(1); }
data.forEach((e, i) => {
  const at = `#${i} (${e.english})`;
  for (const k of ['id','english','german','pos','example','exampleDe','cloze']) if (typeof e[k] !== 'string' || !e[k].trim()) errors.push(`${at}: missing ${k}`);
  if (e.id && !e.id.startsWith(prefix + '-')) errors.push(`${at}: id must start with ${prefix}-`);
  if (seenId.has(e.id)) errors.push(`${at}: duplicate id`); seenId.add(e.id);
  const en = (e.english||'').toLowerCase().trim();
  if (seenEn.has(en)) errors.push(`${at}: duplicate english`); seenEn.add(en);
  if (!POS.includes(e.pos)) errors.push(`${at}: bad pos ${e.pos}`);
  if (e.example && e.cloze && !e.example.includes(e.cloze)) errors.push(`${at}: cloze "${e.cloze}" not found in example`);
  if (e.collocations && !Array.isArray(e.collocations)) errors.push(`${at}: collocations must be array`);
  if (e.variant && !['US','UK'].includes(e.variant)) errors.push(`${at}: variant must be US or UK`);
});
const examples = data.map(e => e.example);
const dupEx = examples.filter((x, i) => examples.indexOf(x) !== i);
if (dupEx.length) errors.push(`duplicate example sentences: ${dupEx.join(' | ')}`);
if (errors.length) { console.log(errors.join('\n')); console.log(`\n${errors.length} errors, ${data.length} entries`); process.exit(1); }
console.log(`OK: ${data.length} entries`);
