/* Run with: node test.js
   Tests the data + search layers directly (no browser needed). */
const assert = require('node:assert');
const { COMPANIES, searchCompanies, toCsv } = require('./app.js');

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('  ok -', name); }

console.log('Dataset');
check('exactly 600 companies', () => assert.strictEqual(COMPANIES.length, 600));
check('every CIN is unique and well-formed', () => {
  assert.strictEqual(new Set(COMPANIES.map((c) => c.cin)).size, 600);
  for (const c of COMPANIES) assert.match(c.cin, /^[UL]\d{5}[A-Z]{2}\d{4}(PTC|PLC|OPC)\d{6}$/);
});
check('every record has state, status, type, industry, date', () => {
  for (const c of COMPANIES) {
    assert.ok(c.name && c.state && c.city && c.status && c.type && c.industry);
    assert.match(c.incorporated, /^\d{4}-\d{2}-\d{2}$/);
  }
});
check('a good share have previous names', () =>
  assert.ok(COMPANIES.filter((c) => c.previousNames.length).length > 120));

console.log('Search');
const first = COMPANIES[0];
check('exact name ranks itself first', () =>
  assert.strictEqual(searchCompanies(first.name)[0].company.id, first.id));
check('partial name finds companies', () =>
  assert.ok(searchCompanies(first.name.split(' ').slice(0, 2).join(' ')).length > 0));
check('case, extra spaces and punctuation are ignored', () =>
  assert.strictEqual(
    searchCompanies('  ' + first.name.toUpperCase().replace(/ /g, '   ') + ' . ')[0].company.id, first.id));
check('a spelling mistake still finds the company', () => {
  const words = first.name.split(' ');
  words[1] = words[1].slice(0, -1) + (words[1].endsWith('a') ? 'e' : 'a'); // typo in 2nd word
  const results = searchCompanies(words.join(' '));
  assert.ok(results.some((r) => r.company.id === first.id), 'typo search missed: ' + words.join(' '));
});
check('previous (old) name finds the company, with the reason shown', () => {
  const withOld = COMPANIES.find((c) => c.previousNames.length);
  const results = searchCompanies(withOld.previousNames[0]);
  const hit = results.find((r) => r.company.id === withOld.id);
  assert.ok(hit, 'old-name search missed');
  assert.match(hit.reason, /Previous name|Exact|Name match/);
});
check('exact CIN finds exactly that company first', () => {
  const results = searchCompanies(first.cin);
  assert.strictEqual(results[0].company.id, first.id);
  assert.strictEqual(results[0].score, 100);
});
check('partial CIN works', () =>
  assert.ok(searchCompanies(first.cin.slice(0, 12)).some((r) => r.company.id === first.id)));
check('nonsense returns nothing (empty state, not a crash)', () =>
  assert.strictEqual(searchCompanies('zxqwkj plmnbv').length, 0));
check('empty query browses all 600', () =>
  assert.strictEqual(searchCompanies('').length, 600));
check('very long query does not crash', () =>
  assert.ok(Array.isArray(searchCompanies('company '.repeat(200)))));
check('results are ranked best-first', () => {
  const scores = searchCompanies('Shree Ganesh').map((r) => r.score);
  assert.deepStrictEqual(scores, [...scores].sort((a, b) => b - a));
});

console.log('CSV');
check('CSV has a header + 600 rows and real CINs', () => {
  const lines = toCsv(COMPANIES).split('\r\n');
  assert.strictEqual(lines.length, 601);
  assert.ok(lines[0].startsWith('Company Name,CIN,'));
  assert.ok(lines[1].includes(COMPANIES[0].cin));
});

console.log(`\nAll ${passed} checks passed.`);
