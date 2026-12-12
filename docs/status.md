# Status

What is built, what is emulated, what comes next, and the open questions. Updated with every
slice that changes it; `AGENTS.md` stays the contract.

## Built

- Spike 001 (validated): raw TLS ClientHello probes in Bun read a server's supported groups
  from HelloRetryRequest or alert, in clear, no PQ cryptography. 130-300 ms per host.
- Engine (`engine/`): target parser and refusal list; hello builders and reply parser; one-record
  exchange with timeouts; resolution; the ladder (`assess.ts`, rubric in `docs/scoring.md`);
  chain details with signature algorithms read from the DER; the scan (14 probes concurrently
  plus one real connection, events streamed); the HTTP face (`server.ts`: NDJSON, bearer token,
  concurrency cap). Deployed as `qrl-engine` on Fly Machines (iad, two shared-cpu-2x 512 MB machines,
  one always warm, the second wakes under load; `ENGINE_MAX_CONCURRENT=32` per machine, proxy
  soft 20 / hard 30). Token in `~/.config/quantum-ready-labs/engine-token` on the maintainer's machine and in
  Fly secrets.
- Edge (`worker/`): validation with the engine's parser, DNS-over-HTTPS resolution and the
  refusal list again, rate limits per caller and per host (D1 counters), a 24 h result cache,
  streaming pass-through with the share id appended, shared pages with rewritten previews,
  metrics aggregation, subscriptions, visits. D1 schema in `worker/schema.sql`.
- Visits (6 November 2026): every public page counts its view once shown (`web/src/visit.ts`,
  `POST /api/visit`, 204 always). Nothing identifying: no cookie, no address, no id; the path is
  reduced to the view (`/scan`, `/r`, never the host scanned or the share id), with the language,
  the referring host, the utm tags, the country and desktop or mobile (`worker/src/visits.ts`).
  The metrics view has a Visits section: thirty bars, visits per day, pages, referrers, campaigns,
  devices, scans per 100 visits. The table is `visits`; re-running `worker/schema.sql` against the
  database adds it (every statement is `IF NOT EXISTS`).
- Ad keywords (4 December 2026, for the first Google Ads Search campaign, `qrl-search`): visits
  keep `utm_term` (the campaign's suffix ends `utm_term={keyword}`), and the landing page's
  campaign tags are held in memory for the page load, so the scan an ad leads to is counted as a
  `/scan` visit with the ad's tags (still nothing in storage or cookies; the web test checks
  both). The metrics view has a Keywords panel. The live table got the column by
  `ALTER TABLE visits ADD COLUMN utm_term TEXT NOT NULL DEFAULT ''`; `worker/schema.sql` carries
  it for a fresh database. Ad visits that scan: `/scan` visits with `utm_campaign='qrl-search'`
  over `/` visits with the same tag.
- Conversions for Google Ads (4 December 2026): the account auto-tags its clicks, so the landing
  URL carries gclid (gbraid or wbraid on Apple devices). `web/src/visit.ts` holds the ones present
  in memory and sends them, with the page load's random number, only with the `/scan` view's
  count; the landing count never carries them. The edge (`worker/src/conversions.ts`) keeps one
  `QRL scan started` row per page load (order id `scan-<number>`, unique) with the identifiers,
  keyword and country, and deletes rows past Google's 90-day click window as new ones arrive.
  Behind Access, on the same path as the metrics: `/api/metrics?conversions=csv` (Google's
  click-conversion file, gclid rows) and `?conversions=json` (Data Manager events, every
  identifier); linked from the Visits section. Table `conversions` in `worker/schema.sql`, applied
  live. Tests 192 (conversions 3, web 2). Checked live (version a13ffe11): a tagged landing count
  made no row, two tagged scan counts from one page load made one, the export without Access
  redirects to the Access login; the rows deleted. Google Ads: `QRL scan started` exists (Import
  from clicks, Primary, One, no value, 90 days, Page views goal); with Maximize clicks it only
  reports, until the bidding moves to conversions. UK and Australia clicks carry no consent
  signal; Google may set aside the UK ones. Automatic upload through Data Manager (scheduled
  uploads moved there): `/api/feeds/google-ads/qrl-scan-started.csv`, outside Access, Basic
  authentication (user `google-ads`, the Worker secret `ADS_FEED_PASSWORD`, kept in the
  maintainer's Keychain as `qrl-ads-feed`), header first (order_id, conversion_time with its
  zone, gclid, gbraid, wbraid, kind) and one example row dated 2000, because Data Manager will not
  read a file without a data row and HTTPS sources offer no filter. Daily, 06:00 to 07:00 New
  York time. `/api/feeds/google-ads.csv` is the legacy click file for a manual upload.
- Metrics (4 December 2026, the maintainer): the Scans count is every scan ever made (426 live
  that day), the 30-day count takes the tile Cache hits had (216), and Hosts tested lists every
  host ever tested (116), no longer the last 30 days and 300 rows. Tests 193.
- The whole-organization report (9 December 2026, the maintainer: the step from a scan to a
  conversation; deployed the same day, version d1319f0b). Under any assessed result for a host name (never for an
  address or an unreachable host; `web/src/org-offer.ts`), under the score in the left column,
  the page asks "Is your whole organization ready?" and offers one report on every public host of
  the organization for a work email: the question, the paragraph, one field, one button, one
  line on what the address is for. It was first built between the summary's buttons and the
  recommendations; the maintainer moved it the same day ("too many actions close to each other")
  and asked for a question as its title. The score and its two lines sit in `.aside-score` so the
  column can hold the block; the column stays sticky only in a window 880 px tall or more (the
  tallest language makes it 779 px). On a phone the two columns dissolve (`display: contents`,
  screen only: a printed page is narrower than the breakpoint and keeps its layout) and the order
  is score, verdict, recommendations, the question, technical details. The host in the sentence
  is kept in one piece with its punctuation (`WithHost`). Six languages, absent on paper, present
  on shared results (the reader of a letter lands there). The promise on the page: every public host we can find,
  starting from the host tested, one free report within two business days; the address is used
  to send the report and joins no mailing list. `POST /api/org-request` (`worker/src/
  org-requests.ts`): the address lower-cased, the host parsed as every target is, the result id,
  the language, the country and the campaign tags, kept in `org_requests`; one row per address
  and host in a day; five requests per caller in ten minutes; a hidden trap field answers a
  script as accepted and keeps nothing. The edge sends nothing: the maintainer prepares each
  report by hand (the hosts from certificate transparency, `scripts/study.ts` for the scan) and
  answers. A request an ad brought is also one conversion, `QRL organization scan requested`
  (order id `org-<page load>`, the click identifier only, never the address), with its own Data
  Manager file at `/api/feeds/google-ads/qrl-organization-scan-requested.csv`. The metrics view
  lists the requests above Hosts tested: the address (a mail link) with its kind beneath (of the
  host's own domain, another work domain, a free provider), the host linking to the result, the
  stage and score, where the visit came from with the ad's keyword, when. An emulated scan
  (`?demo=`) shows the offer and posts nothing. Tests 209 (org-requests 10, web 5, the feed 1).
  Checked on the local edge (`wrangler dev`, local D1): stored, repeated, refused (address, host,
  body), trapped, the conversion once, the metrics answer; the rows deleted. Live (9 December):
  `worker/schema.sql` re-run against the remote database (table and index present), then the
  edge deployed. Checked live: the served script carries the question; a tagged request was
  stored with its country and keyword and made one conversion, its repeat made none, a bad
  address and an IP answered 400, the trap kept nothing; in Chromium at 1440 the block sits under
  the score, a request from the page was stored with the result's id and the page showed the
  confirmation; at 390 nothing overflows; the new feed answers 401 without the password. The
  selftest rows deleted (2 requests, 1 conversion, 2 visits). Still to do, on the maintainer's
  word: in Google Ads create the action by its exact name (Import from clicks, One, 90 days) and
  its Data Manager connection.
- Web (`web/`): entry; the live report (the ring climbing from worse to better as probes answer,
  verdict, the one next step, download via print with an optional email, share, recommendations,
  three cards, probe matrix, chain, rubric folded); shared results with the call to action; the
  private metrics view. One-column phone layout. Static SEO and Open Graph, JSON-LD, link-preview
  images per stage (`scripts/og-images.ts`).
- The PDF report (`engine/report-html.ts`, pure; `render/server.ts`, Chromium kept warm): five
  landscape Letter pages in the spirit of the medet.ink archetypes (cover, executive summary,
  where the host stands, technical details, method and standards), bundled fonts, deterministic
  bytes for the same result. Deployed as `qrl-render` on Fly (Playwright image, 1 GB, stops when
  idle); the edge serves `/api/report/<id>.pdf` and caches it for a week. Download report in the
  web offers the PDF when the result has an id. Page images for review: `scripts/report-pages.ts`.
- Studies: a named population scanned by the maintainer through `POST /api/study/scan`
  (STUDY_TOKEN; no rate limit, no cache read), rows tagged `study:<slug>` and excluded from every
  organic figure on `/metrics`, which gained a Studies table. `scripts/study.ts <slug> <list.csv>`
  verifies each domain (DNS, home page title) then scans and writes `studies/<slug>/results.csv`
  with share and PDF links. First study: `florida-financial-2026q4`, 81 Florida-headquartered
  banks and credit unions (10 Exposed, 17 At risk, 30 Protected, 24 Ready; median 85).
- Letters (`engine/letter-html.ts`, pure, tested; renderer `POST /letters.pdf`): one portrait
  Letter page per institution to its information security officer: letterhead, the result card
  (ring, stage, score, the one next step, QR code and unlisted link), five short paragraphs
  (who we are, what was observed and when, why it matters, the one change, where the report is),
  signature and a footer stating the letter holds no private data. `scripts/letters.ts <slug>`
  builds one PDF for a study's Exposed and At risk hosts (27 pages for Florida), `--pages` writes
  a PNG per letter with a DOM measure of the signature against the footer.
- The API, open: `GET /api/scan?host=` and `POST /api/scan` with `Accept: application/json`
  answer once with `{id, url, pdf, cached, result}` (the stream stays the default for the page);
  CORS `*` on every `/api` response with a preflight; unknown `/api` paths answer 404 with the
  documentation links. `/api` page in the console's style, `/openapi.json` (3.1, checked against
  the worker's routes and the engine's stage enum by `tests/openapi.test.ts`) and `/llms.txt`.
- The terminal (`engine/terminal.ts`, pure, tested; `engine/cli.ts`): a QREADY banner in the
  Artemis launcher's manner (gold faces, blue shadows; one line when narrow), then per host the
  stage word and score, the verdict, the one next step, the three cards, the probes as a grid
  (RSA key transport amber when accepted), `--verbose` for the chain and the score's parts,
  `--share` for the public links, `--json` for machines, a worst-first summary for several hosts.
  Truecolor, 256 or none by NO_COLOR, FORCE_COLOR, COLORTERM and the TTY; every line fits the
  terminal's width (tested at 80).
- README: install and run in four steps (verified locally end to end); `docs/readme/cli.png` from
  `scripts/readme-cli.ts` (a real scan, truecolor ANSI to HTML in a terminal frame, Chromium at 2x).
- Version 1.1.0, one source: package.json, read by the engine (`ENGINE_VERSION`), checked against
  openapi.json by a test; tag v1.1.0 and a GitHub release. README badges: CI, release, licence,
  test your host, API. Landing page: a Questions section under the field (eight answers, the
  certificate one first).
- README: executive summary first, then a hero still and a GIF of a scan (`docs/readme/`, made by
  `scripts/readme-media.ts`), pinned by `tests/readme.test.ts`.
- Studies published: `/studies` lists them; `/studies/<slug>` is the state-of-readiness note for
  one population: the lead figures (computed from `results.csv` by `web/src/study-model.ts`,
  never typed; a test pins the lead sentence to the file), a calm paragraph stating that nothing
  is broken today, four counts and a distribution bar, every institution alphabetically with
  stage, score, next step, result page, PDF and a Test again link, filter chips by stage, the
  method (date, fourteen handshakes, the OpenSSL and curl cross-check of the Exposed results),
  the standards, a corrections address. The edge rewrites the page's title, description, canonical
  and Open Graph image (`og/study-<slug>.png`, drawn by `scripts/og-images.ts` from the same
  figures); study pages are indexable, unlike shared results.
- Languages: the landing page (with the FAQ), the live report, the download dialog and every
  refusal speak English, Spanish, Brazilian Portuguese, French, German and Japanese
  (`web/src/i18n/`: `locales.ts` pure path and detection rules, one catalogue per language typed
  against `en.ts`). English stays at the root; the others live under `/es/ /pt/ /fr/ /de/ /ja/`.
  Detection: a prefixed path wins, then the selector's stored choice (`localStorage qrl-lang`),
  then `navigator.languages`, then English; crawlers send no language and stay on English. The
  selector in the top bar re-words the open report in place without scanning again. The English
  verdicts, next steps, notes, stage words and target refusals are exported by the engine
  (`VERDICT`, `STEPS`, `NOTE_TEXT`, `STAGE_LABEL`, `TARGET_ERRORS`) and reused, so the page, the
  API and the terminal agree. The edge rewrites `lang`, title, description, canonical, Open
  Graph locale and the prerendered heading per language (`worker/src/locale-page.ts`), adds
  `hreflang` alternates on the home pages, serves `/sitemap.xml`, localizes shared-result
  previews under `/<lang>/r/<id>`, and answers refusals with `{error, code, params}` (English
  `error` unchanged for scripts). Long stage words shrink to fit the ring (sized from the label's
  width in container units); the German and Spanish labels were chosen as single words
  (UNERREICHBAR, INDETERMINADO) so the ring word stays on one line. Study pages are translated too:
  the frame's words in the catalogues (with `{placeholders}` rendered by `Rich`, so the coloured
  stage words and the computed figures stay live), the study's own title, subtitle, population and
  lead in `translations` on its meta (`studyText()`; a test checks every language's lead carries the
  CSV's figures), next steps mapped from the CSV's English title to the catalogue, dates through
  Intl; press article titles stay in their original language. `/studies` and each study page are
  their own canonical per language, with hreflang, and are listed per language in the sitemap. On a
  phone the study table's headers tighten their tracking and the stacked links may wrap, so the
  German table fits (measured against its own wrap). Not translated yet: the API page, metrics,
  the PDF, letters and the terminal.
- Tests: 180 (`bun run test`): 155 offline (unit, fixture TLS server, engine HTTP, edge policy,
  report model, pacer, README shape, report and letter HTML, study model, the hosts list in
  `tests/host-list.test.ts`, the .xlsx export and the zip reader that parses it back, the
  languages in `tests/i18n.test.ts` and the edge's per-language page in
  `tests/locale-page.test.ts`), 20 web tests in real Chromium, 5 renderer tests. CI (Linux) runs
  check, the unit tests and the build.

Measured on real hosts (2026-10-18): cloudflare.com, google.com, manteiga.org PROTECTED 85;
github.com AT RISK 49; tls-v1-2.badssl.com:1012 EXPOSED 27. 20-530 ms per scan from the Mac,
20-150 ms from the engine in iad.

- The glass, the head of the metrics view (11 December 2026, the maintainer: "add it to the backend
  of QRL as the head part of the /metrics view"): a holographic overview of the scanner's figures,
  edge to edge under the top bar, above the title and the counts. Built first as a standalone
  recreation of a reference image (`~/Projects/holo-dashboard-mythos`, kept as it was) and ported
  here as `web/src/glass/`: a three.js hologram (terrain, hosts as nodes, glass bar charts) between
  two SVG layers (curved glass and flat instruments, annotations), drawn in a stage of 1344 x 756
  pixels scaled into its band. What it shows: the tags (source, moment, totals to date); a radar
  with the share of assessed hosts passing eight checks for three populations (the public scanner
  and two study populations); three meters (protected or ready, median score, scans completed);
  the stage mix of every scan to date over seven weeks; the score distribution of the three
  populations; page views of seven days with the scan page as the liquid; scans of six weeks with
  distinct hosts as the liquid and reports downloaded as a line; and the 35 hosts scanned latest as
  nodes, the latest the largest (see "What is new" below). Every instrument is read with the
  pointer; a click on a host opens what its latest fresh scan found, the next step and links to
  `/r/<id>` and its PDF; the hologram zooms up to 4x inside its round window.
  - Edge: `GET /api/metrics?glass=1` (`worker/src/glass.ts`), on the metrics path so Access covers
    it; fourteen SELECTs sent together, findings counted inside D1 with its JSON functions, about
    one second of database time on the live data (the study populations are most of it). A host
    counts once per population, by its latest fresh result. Days and weeks are UTC, like the rest
    of the view. Which two study populations stand beside the public scanner is the deployment's
    setting, `GLASS_STUDIES` (a Worker var or secret: `LABEL=slug;LABEL=slug`, `*` for any run of
    characters, so one population can join several runs of a study); unset, they are the Florida
    study and every study together. It is a setting, and the emulated populations are invented,
    so that a study not yet published is not named in this public repository.
  - Web: `web/src/views/Glass.tsx` renders the band from `App.tsx` (outside `.content`, so it is
    edge to edge) and fetches the instrument and its figures only on `/metrics` and only at 960 px
    of width or more: three.js (640 kB, 169 kB gzipped) is its own chunk and no public page loads
    it; the main bundle grew by 3 kB. Under 960 px
    the view starts with its title as before. `web/src/glass/model.ts` (pure) maps the figures to
    the instruments; `demo.ts` gives `/metrics?demo=1` its emulated ones. The glass rests when
    scrolled out of view, looks for new figures every fifteen minutes, gives the GPU back when the
    view is left, and stands still for a reader who prefers reduced motion (or `?still=1`).
  - Two things differ from the standalone build: a plain wheel scrolls the page (the glass sits on
    a page that scrolls), so the hologram zooms on a pinch, Ctrl or Cmd with the wheel, a
    double-click or its control; and the report links are relative.
  - What is new, the latest first, and the key (12 December 2026, the maintainer: "the first thing
    I want to see are the new sites that were scanned since the last time I checked").
    - The nodes are the 35 hosts scanned latest, no longer the most scanned, and a node's size is
      its place among them (`nodeSize(place)`: the latest is the largest; the stage no longer
      enters, colour says it). The six latest sit on the seats the callouts name.
    - A host scanned since the last visit carries the mark of the new, a diamond about its node,
      and its readout says which kind: NEW HOST (never scanned before that visit) or NEW SCAN (a
      known host scanned again; cached answers count as scans). The line over the key says how
      many and since when. A visit is one sitting: it ends when the glass has not been shown for
      half an hour, and the next one compares with the figures the last one showed
      (`web/src/glass/since.ts`, pure). One record in the browser's localStorage
      (`qrl.glass.visit`), never sent; so it is per browser, and a first visit there counts the
      last 24 hours.
    - The key under the hologram is a row of buttons: each stage with its hosts to date, NO ANSWER
      (unreachable and inconclusive), and NEW. A click seats the hosts of that entry alone, the
      latest the largest; the same entry again, or Esc, brings back the latest of every stage.
      Enter or the space bar do the same from the keyboard. For this the edge sends, of each
      stage, its latest hosts up to the number of nodes (one statement, a window over the hosts;
      it seeks as before, asked of the live database with EXPLAIN). A callout with no host is not
      drawn.
  - The glass wears the site (12 December 2026, the maintainer: "match the cosmos UI we have on
    Artemis... by colors I mean the styles"). The exception this entry used to record is gone: no
    palette or type of its own. `web/src/glass/palette.ts` holds the tokens of `theme.css` as the
    browser resolves them (WebGL and SVG attributes cannot read a CSS variable) and is the only
    file of the glass that names a colour; a browser test compares each with the live token, and
    a unit test fails on a colour anywhere else under `web/src/glass`. Hosts are in the stage
    colours of the tables under the glass (at risk is the gold accent, so the mark of the new is
    plain white); the public scanner is gold in the radar and in the score chart, the two study
    populations white and blue; figures, titles of what is read and links are gold. The type is
    Titillium Web; Rajdhani is no longer a dependency or a download. Decision taken, say so if it
    is wrong: a host that gave no answer is `--text-faint` on the glass (the token for
    inconclusive), because `--stage-unreachable` is too dark to read as a point of light.
  - Both pushed and deployed on 12 December 2026 (version 3a2558ee; the kept glass row deleted so
    the first view counts anew). Checked live: the page serves the new bundle, which names the
    visit record; the glass's chunk answers 200 and carries the key's words and the base colour;
    no Rajdhani file is built; `/metrics` and both routes still redirect to the Access login, a
    forged header too; the home page asks for one script and nothing of the glass, no page error.
    Checked on the dev server with the real figures read on 11 December: no line of type runs
    into another in any state of the key. Not checked by the agent: the glass behind Access with
    today's figures.
  - Tests 256 (glass-model 17, glass-data 11 against SQLite with the real schema, glass-visit 4, glass-palette 5, metrics-data 2, web 8). Checked
    beyond the tests: the Worker's statements against the live database through wrangler (read
    only; 555 scans and 198 hosts, the totals the standalone build read from the same database
    that hour), the built page served by the local edge with the Access header
    (route, lazy chunk, typeface, no hook in the build), and the page with the live figures on the
    dev server (113 lines of type, none overlapping, none off the stage).
  - Deployed 11 December 2026 (version 50336e00). Checked live: the page serves the new bundle and
    the bundle carries the route's name; the glass's chunk, style and typeface answer 200;
    `/metrics`, `/api/metrics` and `/api/metrics?glass=1` still redirect to the Access login, with
    a forged Access header too; the home page in Chromium asks for one script and nothing of the
    glass, with no page error (its visit count withheld); health, the www redirect and the study
    page as before. Not checked by the agent: the glass with the live figures behind Access, which
    only the maintainer's login can open.
  - README: a section on the metrics view with three pictures from the emulated figures
    (`bun run scripts/readme-metrics.ts 5180`, dev server running). The two halves are emulated
    apart (`demoGlass()` and `demoMetrics()`), so their totals differ in the pictures; live, both
    read the same database.
  - What it cost, and the repair (11 December 2026, version 722eb8a7). D1 bills every row a
    statement reads, and the free allowance is five million a day for the whole account. Hours
    after the deploy Cloudflare wrote that the account stood at 93% of it. Cause: no index on
    `scans.client`, so every count for `client = 'web'` (a few hundred rows) walked the whole
    table, the studies' thirteen thousand rows included; the glass did so in fourteen statements,
    about 235,000 rows a call, and a glass left open asked every five minutes. The agent's own
    checks of those statements against the live database through wrangler cost the same per run
    and were a large part of the day's reads. Past the allowance D1 refuses every statement until
    00:00 UTC, the public scanner's included. Done, in this order: the glass's route paused
    (version 712480d5, live for about ten minutes); index `scans_client_created (client,
    created_at)` created on the live database; then the repair deployed:
    - every statement of the glass and of `/api/metrics` seeks into `scans` through an index
      (tests explain each statement the Worker prepares, with SQLite and the real schema, and
      fail on a walk; the live database was asked for its own plans: ten statements, all seeks);
    - a study population is matched with `=` or `GLOB`, which use the index (`LIKE` cannot);
    - each population is counted in one pass (it was three);
    - counted figures are kept in the table `kept` (`worker/src/kept.ts`): the whole glass for
      fifteen minutes and within one UTC day, a study's population and the Studies table of the
      view for six hours. So a study scanned now shows on the view up to six hours later; to
      count everything again at once, `wrangler d1 execute qrl --remote --command "DELETE FROM kept"`;
    - a glass left open asks every fifteen minutes, not five.
    Measured on the live database after the repair: a counted glass reads 16,348 rows without
    the population of every study together, which is estimated at 40,000 and counted at most
    every six hours. The plain view's own cost was not measured (it is behind Access); `bunx
    wrangler d1 insights qrl --sort-by reads` shows it after the next visit. Rule kept from
    this: a statement meant for the live database is explained there first (`EXPLAIN QUERY
    PLAN` reads no rows), and is run there once, not once per check.
  - `docs/readme/social-preview.png` (1280x640, from the same script) is the picture for the
    repository's social preview on GitHub, which is also what a topic page shows on a repository's
    card. GitHub has no API for it: the maintainer uploads it under Settings, Social preview.

## Emulated / not yet

- Metrics view: per-day p50/p95 are placeholders (the 24 h figures are real); the "signals" list
  has two computed lines, not the richer emulated set. Cloudflare Access is in front of `/metrics`
  and `/api/metrics` (verified: both redirect to the Access login).
- In the press: the study page ends with a dated text list of where the study was written about
  or carried (`press` on the study's meta in `web/src/study-model.ts`; kinds coverage, release,
  syndication), and the README has the same as a section. Text links only: the scanner's landing
  page carries no press logos by decision; trust there is the method, the code and the API.
- Use counts on `/metrics`: twelve in two rows of six (scans 30 days, unique hosts, cache hits,
  shared links opened, reports downloaded, failures, scans today, protected-or-ready share,
  median score, repeat tests, countries, report requests). Share and repeat are computed in the
  view from the per-day rows; median and countries are two more queries in `metricsRoute`.
- Hosts tested on `/metrics` (`web/src/components/HostsTable.tsx`, the arithmetic in the pure
  `web/src/host-list.ts`): a search over host and port, one chip per stage carrying its count,
  a score range and a minimum scans floor, every header sortable (stage sorts by rank on the
  ladder, not by name), 50 to a page with first/previous/next/last and the range stated above the
  table, and an .xlsx export of the filtered list in its sorted order, not the page on screen.
  The demo lengthens the list with `?demo=1&hosts=<n>`, which is how the browser test reaches three
  pages. On a phone the table drops Scans and Last tested rather than scrolling sideways inside
  its wrap; the test measures the wrap's own scrollWidth, not just the page.
- The .xlsx export (`web/src/xlsx.ts`) is written by hand, no dependency: a stored-entry zip of
  the six Office Open XML parts, header row bold and frozen, column widths from the content,
  text as inline strings (never a formula, so a host named `=cmd` stays text) and numbers as
  numbers. `tests/zip.ts` parses the package back so a broken workbook fails in CI; the file was
  also opened by macOS's own OOXML reader, which drew the header and all 27 filtered rows.
- Reports downloaded: every `/api/report/<id>.pdf` served (cached or rendered, demo ids excluded)
  writes a row to `downloads`; `/metrics` shows the 30-day count beside shared-link opens. Counting
  began 20 October 2026 (edge 3a184161); earlier downloads are not in it.
- Quarterly reports: addresses are stored; nothing is sent, and the dialog says so. `/metrics`
  lists them under "Quarterly report requests" (email, host, time; newest first, 200 most recent).
- PDF cold start: the render machine stops when idle; a cold request took 13 to 20 s. Now a view
  of any result page or a scan wakes it (and Chromium starts with the process), so the first PDF
  after a wake measures about 2 s; the dialog prepares the PDF while open, with a progress bar
  and a note after 2.5 s, and downloads a blob so the tab never navigates to a blank page (the
  mobile symptom). Truly cold with no page view first is still about 20 s.
- Letters: postal addresses are not in the list yet (`addressLines` exists in the template); the
  signer defaults to the maintainer and is an argument.
- PDF: the cover has room for a client name (`preparedFor`); no UI asks for it yet. The first
  render after idle takes about 14 s (machine start + Chromium); warm renders under a second.
- Real-client lines ("what Chrome gets"): the server's preference among Chrome's offered groups
  is measured (`preferredModernGroup`); a true Chromium probe over CDP is optional, later.
- Chain validation uses the runtime's trust store (`authorized`); a vendored, dated Mozilla
  bundle with completeness and order checks is a later slice.
- Single-label hosts (`localhost`, `intranet`) are refused by the parser; the CLI will need them.
- Ports: 443 only at the edge (`ALLOWED_PORTS`); other requests are recorded as demand.

## Next, in order

1. The study page is deployed and the press release (docs/press/2026-10-20-florida-release,
   led by the Florida figure, Manteiga Foundation as issuer) is paid and scheduled on PR Newswire
   via eReleases, live Tuesday 20 October 2026, 8:52 ET: 169 pickups on the day (Yahoo Finance,
   Morningstar, TheStreet, Business Chief among them); Quantum Zeitgeist and the Practical
   Commerce Chamber newsroom wrote their own pieces, and the Morgan County Citizen carried the
   release in its national news (both found 23 October). The
   wire URL and pickups are on n30.ai's Press section and the study page's In the press list.
   LinkedIn posted the same afternoon (docs/press/2026-10-20-linkedin.md; the preview card
   rendered the study's OG image). Show HN still to do, a weekday morning. First day: 104 web
   scans, no engine refusals.
2. Mail the 27 letters (postal addresses still to be gathered; the letter can now cite the note).
   Their QR code opens the shared result, which now offers the whole-organization report.
3. Cloudflare Access on `/metrics`; per-day p50/p95 and the real signals in metrics.
4. Engine capacity, done for the launch: `scripts/load-test.ts` (tagged rows through the study
   path, deleted afterwards) measured one shared-cpu-1x at 24 simultaneous scans: 6 refused with
   429 on the warm round. After scaling to two shared-cpu-2x machines: 48 simultaneous, three
   rounds, all answered, p95 under 1 s; 96 simultaneous, all answered, p95 0.8 s. Edge now turns
   the engine's one-word "busy" into the sentence and a 429 with Retry-After on both scan paths.
5. Candidate, not scheduled: a per-scan share card (host, stage word, score ring, next step, date)
   rendered by the existing renderer and cached, replacing the per-stage PNGs. Decided against a
   screenshot of the scanned page: it would break "no page was opened", reproduce the host's own
   content under our verdict, and open a rendering attack surface.
6. CLI (`qready`): same engine, terminal renderer, `bun build --compile` for three OSes, Homebrew.
7. Quarterly re-scan of the Florida population (`florida-financial-2027q1`), the first trend.

## Open questions

- Ready threshold: leaf certificates of 100 days or less count as automated. Right line?
- Should RSA key transport reachable keep a host out of Ready (today: yes)? Cloudflare and
  Google both still accept it for old clients.
- Which ports the public tool allows beyond 443 (8443? 993/465 for mail?). The edge records demand.
- Shared result pages are `noindex` (unlisted, in the spirit of no public scan list); the landing
  page is indexed. Keep?
