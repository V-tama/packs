// Finds typing mistakes in packs.json, which would hide packs in the game.
import {readFile} from 'node:fs/promises';
import {keyOf, parseEntry} from './packs.mjs';

const {packs} = JSON.parse(await readFile('packs.json', 'utf8')), seen = new Set();
if (!Array.isArray(packs)) throw new Error('packs.json needs a list called "packs"');
let bad = 0;
for (const [i, x] of packs.entries()) {
  const e = parseEntry(x), wrong = !e ? 'the link or the branch is not right' : seen.has(keyOf(e)) ? 'this pack is in the list twice'
    : !/^\d{4}-\d\d-\d\d$/.test(x.added) ? '"added" is not a date such as 2026-12-31' : !Array.isArray(x.tags) ? '"tags" is not a list' : typeof x.fan !== 'boolean' ? '"fan" is not true or false' : '';
  if (e) seen.add(keyOf(e));
  if (wrong) { bad++; console.log(`Pack ${i + 1} (${x?.link}): ${wrong}`); }
}
console.log(bad ? `${bad} mistakes` : `${packs.length} packs, no mistakes`);
process.exit(bad ? 1 : 0);
