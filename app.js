/* FileSure Company Search
   ---------------------------------------------------------------
   Architecture (deliberately simple, and easy to explain):
   1. DATA      - 600 fictional companies, generated deterministically
                  from a fixed seed, so every visitor and every test
                  sees exactly the same dataset. No backend needed
                  for 600 records: search runs in the browser in
                  a few milliseconds.
   2. SEARCH    - normalise -> exact / partial / token / fuzzy
                  (Levenshtein) scoring -> ranked results, each
                  with a human-readable reason for the match.
   3. UI        - renders results, filters, sorting, CSV export.
                  The search + data layers have no DOM dependency,
                  so they are unit-tested directly in Node (test.js).
*/
'use strict';

/* ============================ 1. DATA ============================ */

// Small seeded PRNG (mulberry32): same seed => same 600 companies.
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STATES = [
  { name: 'Maharashtra', code: 'MH', cities: ['Mumbai', 'Pune', 'Nagpur', 'Nashik'] },
  { name: 'Karnataka', code: 'KA', cities: ['Bengaluru', 'Mysuru', 'Hubballi'] },
  { name: 'Delhi', code: 'DL', cities: ['New Delhi'] },
  { name: 'Gujarat', code: 'GJ', cities: ['Ahmedabad', 'Surat', 'Vadodara'] },
  { name: 'Tamil Nadu', code: 'TN', cities: ['Chennai', 'Coimbatore', 'Madurai'] },
  { name: 'Telangana', code: 'TS', cities: ['Hyderabad', 'Warangal'] },
  { name: 'Uttar Pradesh', code: 'UP', cities: ['Lucknow', 'Noida', 'Kanpur'] },
  { name: 'Rajasthan', code: 'RJ', cities: ['Jaipur', 'Jodhpur', 'Udaipur'] },
  { name: 'West Bengal', code: 'WB', cities: ['Kolkata', 'Siliguri'] },
  { name: 'Kerala', code: 'KL', cities: ['Kochi', 'Thiruvananthapuram'] },
  { name: 'Madhya Pradesh', code: 'MP', cities: ['Indore', 'Bhopal'] },
  { name: 'Punjab', code: 'PB', cities: ['Ludhiana', 'Amritsar'] },
  { name: 'Haryana', code: 'HR', cities: ['Gurugram', 'Faridabad'] },
  { name: 'Andhra Pradesh', code: 'AP', cities: ['Visakhapatnam', 'Vijayawada'] },
];

const INDUSTRIES = [
  { label: 'Information Technology', word: 'Technologies', nic: '72900' },
  { label: 'Software Products', word: 'Software Solutions', nic: '72200' },
  { label: 'Textiles', word: 'Textiles', nic: '17110' },
  { label: 'Pharmaceuticals', word: 'Pharmaceuticals', nic: '24230' },
  { label: 'Construction', word: 'Constructions', nic: '45201' },
  { label: 'Financial Services', word: 'Finserve', nic: '67190' },
  { label: 'Food Processing', word: 'Foods', nic: '15140' },
  { label: 'Automobile Components', word: 'Auto Components', nic: '34300' },
  { label: 'Chemicals', word: 'Chemicals', nic: '24110' },
  { label: 'Logistics', word: 'Logistics', nic: '63010' },
  { label: 'Real Estate', word: 'Estates', nic: '70100' },
  { label: 'Healthcare', word: 'Healthcare', nic: '85110' },
  { label: 'Education', word: 'Eduventures', nic: '80900' },
  { label: 'Renewable Energy', word: 'Renewables', nic: '40106' },
  { label: 'Steel & Metals', word: 'Steels', nic: '27100' },
  { label: 'Consumer Goods', word: 'Consumer Products', nic: '52110' },
  { label: 'Agriculture', word: 'Agro Industries', nic: '01110' },
  { label: 'Media & Entertainment', word: 'Media Works', nic: '92110' },
];

const FIRST = ['Aarav', 'Shree', 'Nova', 'Zenith', 'Apex', 'Vardaan', 'Kaveri', 'Indus',
  'Surya', 'Chandra', 'Lotus', 'Peacock', 'Himalaya', 'Deccan', 'Malabar', 'Konkan',
  'Sahyadri', 'Vindhya', 'Ganga', 'Yamuna', 'Krishna', 'Godavari', 'Narmada', 'Tapti',
  'Ashoka', 'Vikram', 'Arjun', 'Meera', 'Ananya', 'Rohan', 'Priya', 'Kiran',
  'Bright', 'Prime', 'United', 'National', 'Royal', 'Golden', 'Silver', 'Crystal'];
const SECOND = ['Ganesh', 'Lakshmi', 'Balaji', 'Shakti', 'Pragati', 'Samriddhi', 'Ujjwal',
  'Nirman', 'Srijan', 'Tarang', 'Kshitij', 'Ankur', 'Vikas', 'Sangam', 'Setu', 'Disha',
  'Jyoti', 'Kala', 'Rudra', 'Vayu', 'Agni', 'Jal', 'Bhoomi', 'Akash', 'Mitra', 'Sakha',
  'Bandhu', 'Parivar', 'Udyog', 'Vyapar', 'Nivesh', 'Sanchay', 'Labh', 'Vriddhi'];
const OLD_WORDS = ['Enterprises', 'Industries', 'Trading Company', 'Brothers', 'Associates', 'Corporation'];

function pick(rand, arr) { return arr[Math.floor(rand() * arr.length)]; }

function generateCompanies(count) {
  const rand = mulberry32(20261231);
  const companies = [];
  const usedCin = new Set();
  const usedName = new Set();

  for (let i = 0; i < count; i++) {
    const industry = pick(rand, INDUSTRIES);
    const state = pick(rand, STATES);
    const city = pick(rand, state.cities);
    const typeRoll = rand();
    const type = typeRoll < 0.78 ? 'Private Limited' : typeRoll < 0.94 ? 'Public Limited' : 'One Person Company';
    const suffix = type === 'Private Limited' ? 'Private Limited' : type === 'Public Limited' ? 'Limited' : '(OPC) Private Limited';

    // A deliberately small name pool creates genuine near-twins
    // (e.g. two "Shree Ganesh Textiles" in different states), which is
    // exactly the disambiguation problem this product has to solve.
    let name = `${pick(rand, FIRST)} ${pick(rand, SECOND)} ${industry.word} ${suffix}`;
    let guard = 0;
    while (usedName.has(name) && guard++ < 20) {
      name = `${pick(rand, FIRST)} ${pick(rand, SECOND)} ${industry.word} ${suffix}`;
    }
    if (usedName.has(name)) name = name.replace(suffix, `${pick(rand, SECOND)} ${suffix}`);
    usedName.add(name);

    const year = 1985 + Math.floor(rand() * 41); // 1985..2025
    const month = 1 + Math.floor(rand() * 12);
    const day = 1 + Math.floor(rand() * 28);
    const classCode = type === 'Public Limited' ? 'PLC' : type === 'One Person Company' ? 'OPC' : 'PTC';
    let cin;
    do {
      const serial = String(100000 + Math.floor(rand() * 899999));
      cin = `${rand() < 0.12 ? 'L' : 'U'}${industry.nic}${state.code}${year}${classCode}${serial}`;
    } while (usedCin.has(cin));
    usedCin.add(cin);

    const statusRoll = rand();
    const status = statusRoll < 0.72 ? 'Active'
      : statusRoll < 0.79 ? 'Dormant'
      : statusRoll < 0.87 ? 'Strike Off'
      : statusRoll < 0.92 ? 'Under Liquidation'
      : statusRoll < 0.96 ? 'Amalgamated' : 'Dissolved';

    // ~35% of companies have a previous registered name.
    const previousNames = [];
    if (rand() < 0.35) {
      const base = name.replace(` ${industry.word} ${suffix}`, '');
      previousNames.push(`${base} ${pick(rand, OLD_WORDS)} ${suffix}`);
      if (rand() < 0.18) previousNames.push(`${pick(rand, FIRST)} ${base.split(' ')[1]} ${pick(rand, OLD_WORDS)} ${suffix}`);
    }

    companies.push({
      id: i + 1,
      name,
      cin,
      previousNames,
      state: state.name,
      city,
      status,
      type,
      industry: industry.label,
      incorporated: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    });
  }
  return companies;
}

let COMPANIES = generateCompanies(600); // replaced by companies.csv when present (see loadDataset)

/* ============================ 2. SEARCH ============================ */

const STOP = new Set(['private', 'limited', 'ltd', 'pvt', 'company', 'co', 'the', 'and', 'of', 'opc', 'india']);

// "  Shree  Ganesh Textiles Pvt. Ltd. " -> "shree ganesh textiles"
function normalise(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\bpvt\b/g, 'private')
    .replace(/\bltd\b/g, 'limited')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
function coreTokens(text) {
  return normalise(text).split(' ').filter((t) => t && !STOP.has(t));
}
function compact(text) { return normalise(text).replace(/ /g, ''); }

// Classic edit distance, with an early exit once it exceeds `max`.
function levenshtein(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// How well one query token matches one name token: 1 = exact, 0 = no.
function tokenScore(q, t) {
  if (q === t) return 1;
  if (t.startsWith(q) && q.length >= 3) return 0.92;      // partial typing
  if (q.startsWith(t) && t.length >= 4) return 0.85;
  if (q.length === t.length) { // swapped neighbouring letters = 1 typo
    const diff = [...q].map((ch, i) => (ch === t[i] ? -1 : i)).filter((i) => i >= 0);
    if (diff.length === 2 && diff[1] === diff[0] + 1 &&
        q[diff[0]] === t[diff[1]] && q[diff[1]] === t[diff[0]]) return 0.9;
  }
  const allowed = q.length <= 4 ? 1 : q.length <= 7 ? 2 : 3;
  const d = levenshtein(q, t, allowed);
  if (d <= allowed) return 1 - d / (Math.max(q.length, t.length) + 1); // typo
  return 0;
}

// Score a query against one name (current or previous). Returns 0..100.
function nameScore(query, name) {
  const qNorm = normalise(query);
  const nNorm = normalise(name);
  const qCore = coreTokens(query).join(' ');
  const nCore = coreTokens(name).join(' ');
  if (!qCore) return 0;
  if (qNorm === nNorm || qCore === nCore) return 100;
  if (nCore.startsWith(qCore)) return 94;
  if (nCore.includes(qCore)) return 88;

  const qTokens = coreTokens(query);
  const nTokens = coreTokens(name);
  if (!qTokens.length || !nTokens.length) return 0;

  let total = 0;
  let fuzzyUsed = false;
  for (const q of qTokens) {
    let best = 0;
    for (const t of nTokens) {
      const s = tokenScore(q, t);
      if (s > best) { best = s; if (s < 1 && s > 0) fuzzyUsed = true; }
    }
    total += best;
  }
  const coverage = total / qTokens.length;               // did every word find a home?
  if (coverage < 0.45) return 0;
  // Slight penalty for names with many extra words, so the closest
  // twin wins over a longer namesake.
  const lengthPenalty = Math.min(8, Math.max(0, nTokens.length - qTokens.length) * 2);
  return Math.max(0, Math.round(coverage * 86) - lengthPenalty + (fuzzyUsed ? 0 : 4));
}

function searchCompanies(query, companies) {
  const list = companies || COMPANIES;
  const raw = String(query || '').trim();
  if (!raw) return list.map((c) => ({ company: c, score: 0, reason: 'Browse all companies' }));

  const qCompact = compact(raw).toUpperCase();
  const looksLikeCin = (/^[A-Z0-9]{6,}$/.test(qCompact) && /\d/.test(qCompact) && /[A-Z]/.test(qCompact)) || /^\d{4,}$/.test(qCompact);
  const results = [];

  for (const company of list) {
    let score = 0;
    let reason = '';

    if (looksLikeCin) {
      if (compact(company.cin).toUpperCase() === qCompact) { score = 100; reason = 'Exact CIN match'; }
      else if (compact(company.cin).toUpperCase().includes(qCompact)) { score = 92; reason = 'CIN contains your search'; }
      else if (qCompact.length >= 10 && levenshtein(compact(company.cin).toUpperCase(), qCompact, 2) <= 2) {
        score = 80; reason = 'CIN is very close — check for a typo';
      }
    }

    if (!score) {
      const current = nameScore(raw, company.name);
      if (current) {
        score = current;
        reason = current >= 100 ? 'Exact name match'
          : current >= 88 ? 'Name match'
          : 'Similar name — possible spelling difference';
      }
      for (const old of company.previousNames) {
        const s = nameScore(raw, old);
        // A previous-name hit must be strong, and it should not
        // outrank an equally good current-name hit elsewhere.
        if (s >= 60 && s - 3 > score) {
          score = s - 3;
          reason = `Previous name: ${old}`;
        }
      }
    }

    if (score >= 45) results.push({ company, score, reason });
  }

  results.sort((a, b) => b.score - a.score || a.company.name.localeCompare(b.company.name));
  return results;
}


/* ---- Loading the supplied companies.csv ----
   The task supplies a CSV of 600 companies. We parse whatever header
   names it uses (name/company_name, cin/company_number/llpin,
   old_name/previous_name, ...) so dropping the real file next to
   index.html is the only step needed. If the file is missing (for
   example when opening index.html directly from disk), the seeded
   fictional dataset above is used so the page never breaks. */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const src = String(text).replace(/^\ufeff/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

function companiesFromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return null;
  const head = rows[0].map((h) => normalise(h).replace(/ /g, '_'));
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const idx = {
    name: col('name', 'company_name', 'company'),
    cin: col('cin', 'company_number', 'number', 'llpin', 'cin_llpin', 'registration_number'),
    old: col('old_name', 'previous_name', 'previous_names', 'former_name', 'old_names'),
    state: col('state'),
    city: col('city', 'registered_office_city', 'roc'),
    status: col('status', 'company_status'),
    type: col('type', 'company_type', 'class'),
    industry: col('industry', 'activity', 'business_activity'),
    capital: col('capital', 'authorised_capital', 'authorized_capital', 'paid_up_capital', 'paidup_capital'),
    incorporated: col('incorporated', 'incorporation_date', 'date_of_incorporation', 'incorporation'),
  };
  if (idx.name < 0 || idx.cin < 0) return null;
  const get = (r, i) => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');
  const list = rows.slice(1).map((r, i) => ({
    id: i + 1,
    name: get(r, idx.name),
    cin: get(r, idx.cin),
    previousNames: get(r, idx.old) ? get(r, idx.old).split(';').map((x) => x.trim()).filter(Boolean) : [],
    state: get(r, idx.state),
    city: get(r, idx.city),
    status: get(r, idx.status) || 'Active',
    type: get(r, idx.type),
    industry: get(r, idx.industry),
    capital: get(r, idx.capital),
    incorporated: get(r, idx.incorporated),
  })).filter((c) => c.name && c.cin);
  return list.length ? list : null;
}

async function loadDataset() {
  try {
    const res = await fetch('companies.csv');
    if (!res.ok) return false;
    const list = companiesFromCsv(await res.text());
    if (!list) return false;
    COMPANIES = list;
    return true;
  } catch { return false; } // file:// or offline -> seeded fallback
}

/* ============================ 3. CSV ============================ */

function csvCell(value) {
  const s = String(value == null ? '' : value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCsv(companies) {
  const header = ['Company Name', 'CIN', 'Previous Names', 'State', 'City', 'Status', 'Company Type', 'Industry', 'Capital', 'Date of Incorporation'];
  const rows = companies.map((c) => [
    c.name, c.cin, c.previousNames.join('; '), c.state, c.city, c.status, c.type, c.industry, c.capital || '', c.incorporated,
  ].map(csvCell).join(','));
  return [header.join(','), ...rows].join('\r\n');
}

/* ============================ 4. UI ============================ */

function initUI() {
  const $ = (id) => document.getElementById(id);
  const els = {
    input: $('search-input'), results: $('results'), count: $('result-count'),
    empty: $('empty-state'), emptyText: $('empty-text'), suggestions: $('suggestions'),
    stateFilter: $('state-filter'), statusFilter: $('status-filter'),
    clearFilters: $('clear-filters'), sort: $('sort'), loadMore: $('load-more'),
    downloadAll: $('download-all'), downloadResults: $('download-results'),
    notice: $('query-notice'), chips: $('example-chips'), stats: $('stats'),
  };

  const PAGE = 24;
  let visible = PAGE;
  let current = []; // filtered + sorted result objects

  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // Bold the parts of a name that the user actually typed.
  function highlight(name, query) {
    const tokens = coreTokens(query).filter((t) => t.length >= 3);
    if (!tokens.length) return esc(name);
    return esc(name).replace(/[A-Za-z0-9]+/g, (word) => {
      const w = word.toLowerCase();
      return tokens.some((t) => tokenScore(t, w) >= 0.8) ? `<mark>${word}</mark>` : word;
    });
  }

  function buildFilter(container, values) {
    container.innerHTML = values.map((v) => `
      <label class="check"><input type="checkbox" value="${esc(v)}"> <span>${esc(v)}</span></label>`).join('');
    container.addEventListener('change', () => { visible = PAGE; render(); });
  }
  function selected(container) {
    return [...container.querySelectorAll('input:checked')].map((i) => i.value);
  }

  const states = [...new Set(COMPANIES.map((c) => c.state))].sort();
  const statuses = [...new Set(COMPANIES.map((c) => c.status))].sort();
  buildFilter(els.stateFilter, states);
  buildFilter(els.statusFilter, statuses);
  els.stats.innerHTML = `
    <div><strong>${COMPANIES.length}</strong><span>companies</span></div>
    <div><strong>${states.length}</strong><span>states</span></div>
    <div><strong>${COMPANIES.filter((c) => c.previousNames.length).length}</strong><span>with previous names</span></div>
    <div><strong>${COMPANIES.filter((c) => c.status === 'Active').length}</strong><span>active</span></div>`;

  // Example chips are taken from the real dataset, so every example works.
  const withOld = COMPANIES.find((c) => c.previousNames.length);
  const twinBase = COMPANIES[0].name.split(' ').slice(0, 2).join(' ');
  const misspelt = twinBase.replace(/a/i, 'e').replace(/i/i, 'y');
  const examples = [
    { label: `Try a misspelling: “${misspelt}”`, query: misspelt },
    { label: `Try a previous name`, query: withOld.previousNames[0] },
    { label: `Try a CIN`, query: COMPANIES[0].cin },
    { label: `Try “${twinBase}” (near-twins)`, query: twinBase },
  ];
  els.chips.innerHTML = examples.map((e, i) =>
    `<button type="button" class="chip" data-i="${i}">${esc(e.label)}</button>`).join('');
  els.chips.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.chip');
    if (!btn) return;
    els.input.value = examples[Number(btn.dataset.i)].query;
    visible = PAGE; render(); els.input.focus();
  });

  function statusClass(status) {
    return status === 'Active' ? 'ok' : status === 'Dormant' ? 'warn' : 'bad';
  }
  function fmtDate(value) {
    if (!value) return '—';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00:00') : new Date(value);
    return Number.isNaN(d.getTime()) ? value
      : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function formatCapital(value) {
    const n = Number(String(value).replace(/[^0-9.]/g, ''));
    return Number.isFinite(n) && n > 0 ? '₹' + n.toLocaleString('en-IN') : value;
  }

  function card({ company: c, score, reason }, query) {
    const old = c.previousNames.length
      ? `<p class="old-name">Previously: ${c.previousNames.map(esc).join(' · ')}</p>` : '';
    const confidence = query.trim()
      ? `<div class="confidence" title="Match confidence"><span style="width:${score}%"></span></div>
         <span class="score">${score}% match</span>` : '';
    return `<article class="card">
      <div class="card-top">
        <h3>${highlight(c.name, query)}</h3>
        <span class="badge ${statusClass(c.status)}">${esc(c.status)}</span>
      </div>
      <p class="cin">${esc(c.cin)} <button type="button" class="copy" data-cin="${esc(c.cin)}" aria-label="Copy CIN">Copy</button></p>
      ${old}
      <dl class="meta">
        <div><dt>State</dt><dd>${esc(c.state)}${c.city ? ' · ' + esc(c.city) : ''}</dd></div>
        <div><dt>Incorporated</dt><dd>${esc(fmtDate(c.incorporated))}</dd></div>
        ${c.type ? `<div><dt>Type</dt><dd>${esc(c.type)}</dd></div>` : ''}
        ${c.capital ? `<div><dt>Capital</dt><dd>${esc(formatCapital(c.capital))}</dd></div>`
          : c.industry ? `<div><dt>Industry</dt><dd>${esc(c.industry)}</dd></div>` : ''}
      </dl>
      <div class="match"><span class="reason">${esc(reason)}</span>${confidence}</div>
    </article>`;
  }

  function render() {
    const started = performance.now();
    let query = els.input.value;
    els.notice.hidden = query.length <= 120;
    if (query.length > 120) {
      els.notice.textContent = 'That search is very long, so we searched the first 120 characters. Shorter searches usually work better.';
      query = query.slice(0, 120);
    }

    const stateSel = selected(els.stateFilter);
    const statusSel = selected(els.statusFilter);
    let results = searchCompanies(query);
    const beforeFilters = results.length;
    if (stateSel.length) results = results.filter((r) => stateSel.includes(r.company.state));
    if (statusSel.length) results = results.filter((r) => statusSel.includes(r.company.status));

    const sort = els.sort.value;
    if (sort === 'name') results.sort((a, b) => a.company.name.localeCompare(b.company.name));
    else if (sort === 'newest') results.sort((a, b) => b.company.incorporated.localeCompare(a.company.incorporated));
    else if (sort === 'oldest') results.sort((a, b) => a.company.incorporated.localeCompare(b.company.incorporated));

    current = results;
    const ms = Math.max(1, Math.round(performance.now() - started));
    const filterNote = (stateSel.length || statusSel.length)
      ? ` · filters: ${[...stateSel, ...statusSel].join(', ')}` : '';
    const hidden = beforeFilters - results.length;
    const hiddenNote = hidden > 0 ? ` · ${hidden} more hidden by filters` : '';
    els.count.textContent = query.trim()
      ? `${results.length} ${results.length === 1 ? 'company' : 'companies'} found for “${query.trim()}” in ${ms} ms${filterNote}${hiddenNote}`
      : `Showing all ${results.length} companies${filterNote}${hiddenNote}`;

    els.results.innerHTML = results.slice(0, visible).map((r) => card(r, query)).join('');
    els.loadMore.hidden = results.length <= visible;
    els.loadMore.textContent = `Show more (${results.length - visible} remaining)`;
    els.downloadResults.disabled = !results.length;
    els.downloadResults.textContent = `Download these ${results.length} as CSV`;

    const none = results.length === 0;
    els.empty.hidden = !none;
    if (none) {
      const broad = query.trim() && coreTokens(query).length === 0;
      els.emptyText.textContent = broad
        ? 'That search is too broad — almost every company matches it. Try a distinctive word from the name instead, like the first word.'
        : (stateSel.length || statusSel.length)
        ? 'No companies match that search with the current filters. Try clearing a filter, removing a word, or searching by CIN.'
        : `No companies found for “${query.trim()}”. Check the spelling, try fewer words (just the first two), use a previous name, or search by the full CIN.`;
    }
    renderSuggestions(query);
  }

  function renderSuggestions(query) {
    if (query.trim().length < 3 || document.activeElement !== els.input) {
      els.suggestions.hidden = true; return;
    }
    const top = searchCompanies(query).slice(0, 6);
    if (!top.length) { els.suggestions.hidden = true; return; }
    els.suggestions.innerHTML = top.map((r) => `
      <button type="button" class="suggestion" data-name="${esc(r.company.name)}">
        <span>${esc(r.company.name)}</span>
        <small>${esc(r.company.state)} · ${esc(r.company.status)} · ${esc(r.reason)}</small>
      </button>`).join('');
    els.suggestions.hidden = false;
  }

  let debounce;
  els.input.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { visible = PAGE; render(); }, 120);
  });
  els.input.addEventListener('focus', () => renderSuggestions(els.input.value));
  els.suggestions.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.suggestion');
    if (!btn) return;
    els.input.value = btn.dataset.name;
    els.suggestions.hidden = true;
    visible = PAGE; render();
  });
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.search-wrap')) els.suggestions.hidden = true;
  });
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault(); els.input.focus(); els.input.select();
    }
    if (ev.key === 'Escape') { els.input.value = ''; visible = PAGE; render(); }
  });

  els.sort.addEventListener('change', render);
  els.loadMore.addEventListener('click', () => { visible += PAGE; render(); });
  els.clearFilters.addEventListener('click', () => {
    document.querySelectorAll('.filters input:checked').forEach((i) => { i.checked = false; });
    visible = PAGE; render();
  });
  $('empty-clear').addEventListener('click', () => {
    els.input.value = '';
    document.querySelectorAll('.filters input:checked').forEach((i) => { i.checked = false; });
    visible = PAGE; render(); els.input.focus();
  });
  els.results.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.copy');
    if (!btn) return;
    try { await navigator.clipboard.writeText(btn.dataset.cin); btn.textContent = 'Copied'; }
    catch { btn.textContent = btn.dataset.cin; }
    setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
  });

  function download(companies, filename) {
    const blob = new Blob(['\ufeff' + toCsv(companies)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }
  els.downloadAll.addEventListener('click', () => download(COMPANIES, 'filesure-companies-all-600.csv'));
  els.downloadResults.addEventListener('click', () =>
    download(current.map((r) => r.company), 'filesure-companies-search-results.csv'));

  // Subtle animated node network in the hero. Pure decoration: the
  // search works identically if this never runs.
  const canvas = $('hero-canvas');
  if (canvas && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const ctx = canvas.getContext('2d');
    let points = [];
    function resize() {
      canvas.width = canvas.offsetWidth; canvas.height = canvas.offsetHeight;
      points = Array.from({ length: 42 }, () => ({
        x: Math.random() * canvas.width, y: Math.random() * canvas.height,
        vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35,
      }));
    }
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of points) {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
        if (p.y < 0 || p.y > canvas.height) p.vy *= -1;
      }
      ctx.strokeStyle = 'rgba(129,140,248,0.16)';
      ctx.fillStyle = 'rgba(165,180,252,0.55)';
      for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
          const dx = points[i].x - points[j].x, dy = points[i].y - points[j].y;
          if (dx * dx + dy * dy < 13000) {
            ctx.beginPath(); ctx.moveTo(points[i].x, points[i].y);
            ctx.lineTo(points[j].x, points[j].y); ctx.stroke();
          }
        }
        ctx.beginPath(); ctx.arc(points[i].x, points[i].y, 1.6, 0, Math.PI * 2); ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    resize(); tick();
    window.addEventListener('resize', resize);
  }

  render();
}

if (typeof document !== 'undefined') {
  loadDataset().then(initUI);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { COMPANIES, searchCompanies, normalise, levenshtein, toCsv, parseCsv, companiesFromCsv };
}
