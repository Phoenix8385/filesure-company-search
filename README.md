# FileSure — Company Search

A company search page over 600 companies that finds the right one even when
you don't know its exact registered name. Built for the FileSure take-home
project, designed for CAs, lawyers and business owners.

## What it does

- **Search by current name** — exact, partial, or with spelling mistakes
  (typos and swapped letters are tolerated).
- **Search by previous name** — results say so: *"Previous name: …"*.
- **Search by company number** — full or partial CIN / LLPIN.
- **"Pvt Ltd" = "Private Limited"**, case, extra spaces and punctuation
  are all ignored.
- **Tell near-twins apart** — every card shows CIN, state, city, status,
  incorporation date, type and industry/capital side by side.
- **Filter by state and status** (multi-select), with a count of matches
  hidden by your filters, and sorting by relevance, name, or date.
- **Honest empty states** — no matches, too-broad searches
  ("Private Limited"), and very long input all explain what to try next.
- **Download CSV** — all 600 companies, or just the current results.
- Works on phone and laptop; `Ctrl+K` jumps to search, `Esc` clears it.

## How it works (architecture)

No build step, no framework, no backend — three files:

| File | Role |
| --- | --- |
| `index.html` | Page structure |
| `styles.css` | Design system (dark navy, indigo/cyan, Inter) |
| `app.js` | Data layer + search engine + UI |
| `companies.csv` | The 600-company list the page loads |
| `test.js` | 16 automated checks for the data and search layers |

**Data:** the page loads `companies.csv` and maps its headers flexibly
(`name`/`company_name`, `cin`/`company_number`/`llpin`,
`old_name`/`previous_name`, …), so the supplied list drops straight in.
If the CSV can't be fetched (e.g. opening `index.html` from disk), a
deterministic seeded set of 600 fictional companies is generated instead,
so the page never breaks. The companies are fictional sample data, not
real MCA records.

**Search:** normalise → score every company → rank. Scoring combines
exact/prefix/substring matches, per-word token matching, and Levenshtein
edit distance for typos, with a small penalty for extra words so the
closest near-twin wins. Previous-name matches are scored slightly below
current-name matches. Every result carries a match score and a
human-readable reason. 600 records search in a few milliseconds in the
browser, so a backend would be complexity without benefit.

**Decisions I made, and against what:**

- *Plain HTML/CSS/JS over React + Vite:* the dataset is small and static;
  no build step means GitHub Pages deployment can't fail at 11 pm, and
  every line is explainable in the follow-up live round.
- *Hand-written fuzzy matching over Fuse.js:* I need match *reasons*
  ("Previous name", "possible spelling difference"), not just a score,
  and I can explain Levenshtein on a whiteboard.
- *CSS/canvas animation over Three.js:* a subtle node network gives the
  "company intelligence" feel without delaying search or draining phones.

## Run it

```bash
# any static server, e.g.
python3 -m http.server 8000
# then open http://localhost:8000

node test.js   # run the search/data checks
```

## Deploy (GitHub Pages)

1. Push this folder to a public GitHub repository.
2. Repository → Settings → Pages → Source: *Deploy from a branch* →
   branch `main`, folder `/ (root)`.
3. The live URL appears there in about a minute. Open it in a private
   window to confirm it works without signing in.

## AI chats

See the `ai-chats/` folder. Conversations used for this project are
exported there as Markdown, unedited.
