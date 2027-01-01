# Congress app

A plain-English guide to what Congress is doing, built for the general public. The name is a placeholder.

The build plan and its phases are in `docs/PLAN.md`. Phases 0 (the data foundation) and 1 (My Congress: your members, bill and member pages, issues, the weekly digest and its email) are built. Phase 2 (legislation) is built: comparing the versions of a bill, the count of how far bills get, and the omnibus explorer. The explorer's matching of provisions to other bills only covers bills whose text is loaded; see `all-bill-texts` below. Phase 3 (money and influence) is built: each member has a page with campaign money, lobbying on their bills, House stock trades and their work in Congress, month by month. Phase 4 (member accountability) is built: each member has a page of the colleagues they sign on to bills with and vote the same way as, a page of what they said on the floor about a bill beside how they voted on it, and a page of the committee hearings they appear in; and every printed hearing transcript can be searched. Phase 5 (after it passes) is built: each enacted law has a page of the agency rules that cite it and, where the Treasury tracks it, the money awarded under it by congressional district.

## Setup

Requires Node 20.19+, pnpm and Docker. The `house-trades` job also needs `pdftotext`, from the poppler tools (`poppler-utils` on Debian and Ubuntu, `poppler` on Arch and Homebrew).

```sh
pnpm install
cp .env.example .env
pnpm db:up            # Postgres on localhost:5433
pnpm db:migrate
pnpm ingest all       # about 10 minutes the first time, then about an hour more for floor remarks, hearings and bill texts
pnpm dev              # http://localhost:3000
```

No API keys are needed to load the data or run the site: every source is public bulk data. Two optional parts need credentials, both set in `.env`: plain-English summaries (an Anthropic API key) and sending email (an SMTP server).

After pulling a change to `prisma/schema.prisma`, run `pnpm db:migrate` and restart `pnpm dev`, which otherwise keeps using the old database client.

## Commands

| Command | What it does |
|---|---|
| `pnpm ingest <job>` | Run one ingestion job, or `all` for every job in order |
| `pnpm lookup "<address>"` or `pnpm lookup <zip>` | Show the members for an address or ZIP code |
| `pnpm summarize` | Write plain-English summaries with Claude for bills that were voted on or became law |
| `pnpm status:check` | Look at every load and writing job and email `ALERT_EMAIL` when something is failing or out of date. Sends when that changes, when everything recovers, and every three days while it stays the same; `--dry-run` only prints |
| `pnpm summarize:states` | Write plain-English summaries of state bills that passed a chamber or became law (laws first; `--laws-only` for those alone), through Claude Code signed in with a Claude plan (not the API). Run it on a machine where `claude` is signed in; it stops by itself at the plan's usage limit and resumes on the next run |
| `pnpm texts:states` | Fetch the full text of state bills for which Open States holds only an amendment, from the state's own site (needs `pdftotext`) |
| `pnpm topics:states` | Sort state bills in current sessions into topics from their titles, 50 to a request, through Claude Code signed in with a Claude plan. `--limit N` bills (default 5,000), `--state GA`, `--stop-at 0.7`, `--from FILE` for a list of bills from elsewhere. Safe to stop and re-run |
| `pnpm digest:send` | Email last week's digest to confirmed subscribers, with their state legislators' votes when they subscribed from a street address |
| `pnpm seed:calls` | Add made-up call reports for every sitting member, so the call pages have something to show in development; `--clear` removes them. Refuses to run where `APP_URL` names a public site |
| `pnpm test` | Unit tests (parsers, date maths, lookups, digest, call reports, state topics) |
| `pnpm typecheck` | TypeScript check |
| `pnpm dev` | Next.js dev server |

Ingestion flags:

- `--congress N` targets a specific Congress. The default is the one sitting today, so the same command keeps working when the 120th starts on 3 January 2027.
- `--reparse` rebuilds the database rows from the stored source files, for use after a parser change.
- `--offline` works only from stored files and makes no network requests.

## Ingestion jobs

| Job | Source | Loads |
|---|---|---|
| `members` | [unitedstates/congress-legislators](https://github.com/unitedstates/congress-legislators) | Members and their terms, including people who left since the previous Congress began |
| `member-offices` | [unitedstates/congress-legislators](https://github.com/unitedstates/congress-legislators) | Members' offices outside Washington that have a phone number |
| `committees` | [unitedstates/congress-legislators](https://github.com/unitedstates/congress-legislators) | Who sits on each full committee today |
| `bills` | [GovInfo BILLSTATUS bulk data](https://www.govinfo.gov/bulkdata/BILLSTATUS) | Bills, actions, cosponsors, committees, text versions, amendments, CRS summaries |
| `house-votes` | [House Clerk roll call XML](https://clerk.house.gov/Votes) | House roll calls and each member's position |
| `senate-votes` | [Senate roll call XML](https://www.senate.gov/general/XML.htm) | Senate roll calls and each senator's position |
| `zip-districts` | Census Bureau district/ZCTA relationship file | ZIP code to district table |
| `campaign-money` | [FEC bulk data](https://www.fec.gov/data/browse-data/?tab=bulk-data) | Contributions from PACs and other committees to each member's campaign, and each campaign's totals, for the election cycle that matches the Congress |
| `house-trades` | [Clerk of the House financial disclosures](https://disclosures-clerk.house.gov/FinancialDisclosure) | Trades in periodic transaction reports that House members filed electronically |
| `floor-remarks` | [Congressional Record](https://www.govinfo.gov/app/collection/crec) | A passage from what each member said on the floor in debates about a bill |
| `hearings` | [GovInfo congressional hearings](https://www.govinfo.gov/app/collection/chrg) | Printed hearing transcripts split into who said what, with each hearing's witnesses and the members listed as present |
| `news` | The feeds of the outlets listed in `src/lib/news.ts` and `src/lib/state-news.ts` | Articles that name a bill in Congress or, in a state's own press, a bill in that state: the headline, outlet, date and address of each, and which bills it names. No article text is kept |
| `law-rules` | [Federal Register API](https://www.federalregister.gov/developers/documentation/api/v1) | Rules and proposed rules that cite a law of the given Congress by its public law number |
| `law-spending` | [USAspending.gov API](https://api.usaspending.gov/) | Awards and outlays by congressional district for every law in the database that the Treasury tracks with its own code, whichever Congress passed it |
| `state` | [Open States](https://open.pluralpolicy.com/data/) Postgres dump, restored locally | One state's legislature, or every one: sessions, legislators, bills with actions, sponsors and text, and roll-call votes with each legislator's vote. `--state GA` or `--state all`, `--since 2021`. Not part of `all` |
| `state-updates` | [Open States API](https://docs.openstates.org/api-v3/) (needs `OPENSTATES_API_KEY`) | For each loaded state, the bills changed since the last read, with their actions, sponsors and votes. `--state GA` does one. Not part of `all` |
| `bill-texts` | [GovInfo bill text](https://www.govinfo.gov/app/collection/bills) | The words of each published version, for bills with more than one version |
| `omnibus` | Bill texts already stored | Splits each large law into provisions and finds bills that share their wording |
| `all-bill-texts` | [GovInfo bill text](https://www.govinfo.gov/app/collection/bills) | The words of every bill, including those with one version. Not part of `all`: about 24,000 files and two hours for one Congress. Run it, then `omnibus` again, to match provisions against every bill |
| `lobbying` | [lda.gov](https://lda.gov/api/) | Quarterly lobbying reports that name a bill by number. Not part of `all`: the site allows 15 requests a minute without a key, so a quarter takes about an hour and a Congress about eight. Set `LDA_API_KEY` in `.env` to go eight times faster. A stopped run picks up where it left off |

Jobs are safe to re-run. Each one keeps the files it downloads under `data/raw/` and records them in the `RawDocument` table; on the next run it asks the source only for what changed and rewrites only the rows whose source changed. Every run is logged in the `IngestRun` table.

To keep the data current, run `pnpm ingest all` on a schedule (cron or a systemd timer). Once a day is enough for bills; votes can be run more often while Congress is in session.

## Pages

| Page | What it shows |
|---|---|
| `/` | Address or ZIP lookup; then your three members, their latest votes, and bills on the issues you pick |
| `/members/[id]` | A member's latest votes, committees, and bills sponsored and cosponsored; for your own members, a button to call about each vote; and what callers report about the office |
| `/votes/[id]` | One roll call: the question, the result, how your members voted with a button to call each office, and what callers report |
| `/admin/reports` | What callers wrote, waiting to be approved or rejected. Needs `ADMIN_PASSWORD` |
| `/admin/traffic` | How much the site is read: views by day, by page and by the site they came from, and counts of districts looked up, digests asked for and trailer plays. Needs `ADMIN_PASSWORD` |
| `/bills` | Browse and search every bill in Congress: `?q=` words in a title or a bill number such as `H.R. 4405`, `?congress=119`, `?laws=1` for those that became law, `?page=N` |
| `/bills/[id]` | What a bill does, where it stands, the roll calls on it and how your members voted |
| `/digest` | One week in Congress for your district and issues; `?week=YYYY-MM-DD` (a Monday) for an earlier week |
| `/members/[id]/money` | Campaign money, lobbying reports naming their bills, House stock trades and work in Congress, month by month |
| `/members/[id]/works-with` | The colleagues a member signs on to bills with, members of another party who vote the same way most often, and members of their own party who do so least often |
| `/members/[id]/works-with/[other]` | Two members side by side: bills each signed on to for the other, and the latest roll calls where they voted differently |
| `/members/[id]/said` | A member's own words about a bill, from the Congressional Record, beside their votes on the same bill |
| `/bills/[id]/said` | What each member said about one bill on the floor, beside their votes on it |
| `/hearings` | Search what was said at committee hearings, and hearings by title, committee or witness; `?q=` searches, `?who=members` keeps only members' words |
| `/hearings/[id]` | One hearing: members listed as present and how much each spoke, witnesses and other speakers; `?q=` searches it, `?at=N` shows one passage with what came before and after |
| `/members/[id]/hearings` | The hearings whose transcript lists a member as present or records them speaking |
| `/laws` | After a law passes: laws with spending tracked by district, laws of this Congress that rules cite, and the figures for your own district |
| `/bills/[id]/after` | One enacted law: the rules that cite it, and spending under it by district where it is tracked, drawn as a map. The outlines in `src/data/district-shapes.json` come from the Census Bureau; rebuild them with `src/scripts/build-district-shapes.ts` when districts are redrawn |
| `/bills/[id]/changes` | What was added, removed and reworded between two versions of a bill; `?from=ih&to=enr` picks the versions by GovInfo's stage code |
| `/omnibus` | The largest laws, with a search across all their provisions; `?q=` searches |
| `/omnibus/[id]` | One law split into its parts and provisions; `?part=N` opens a part, `?q=` searches the law |
| `/omnibus/[id]/[seq]` | One provision's words, and the bills that share its wording |
| `/funnel` | How many bills get past committee, pass a chamber and become law, overall, by subject and by committee; `?congress=N` for an earlier Congress |
| `/state/legislators/[id]` | A state legislator: seat, latest floor votes, bills and resolutions led |
| `/state/bills` | Browse and search state bills: `?q=` words in a title or a bill number, `?state=GA` (or `all`), `?step=passed` or `law`, `?kind=all` to include resolutions, `?page=N` |
| `/state/bills/[id]` | A state bill: how far it got, its topic, sponsors, floor votes (and how your own state legislators voted), actions |
| `/sitemap.xml`, `/sitemaps/[name].xml`, `/robots.txt` | For search engines: the list of sitemap files, each file, and what crawlers may fetch |
| `/state/topics` | Bills in the current sessions of the state legislatures counted by topic, as bars and a table: filed, in how many legislatures, passed a chamber, became law; and a grid of every legislature against every topic, each square set beside the middle state (purple for less, green for more: neither is a party colour) |
| `/status` | Data status: for each load, when it last finished without an error and whether it is up to date, failing, or held up because a load it builds on failed (the daily run skips only those and carries on with the rest; the `needs` lists are in `src/lib/pipelines.ts`); which state legislatures were not checked on time (daily in session, weekly out of it, by the load's own `inSession` test). Read from the `IngestRun` log at the time of asking, never cached. A failed run's message is shown as its first line with query strings, keys and server paths removed (`safeError`) |
| `/state/[state]` | One legislature topic by topic (`/state/oh`): the share of its bills on each, as bars with a tick for the middle state, and a table. Two lower-case letters; anything else is a 404 |
| `/state/topics/[topic]` | One topic state by state, as a map and a table: its share of each legislature's bills against the middle state, and the latest bills and laws on it |
| `/trailer` | The trailer, as a video: the wide cut, or the upright cut on an upright phone. The two files and their posters are in `public/media/` |

The district and the chosen issues are kept in cookies, with a random id set the first time a visitor opens a call card (see below). There are no accounts.

## State legislatures

State data is kept in its own tables (`StateLegislature`, `StateSession`, `StateLegislator`, `StateBill`, `StateVote` and their parts), apart from Congress, and comes from the Open States project.

A street address finds a visitor's state legislators as well as their members of Congress: the Census Bureau's geocoder returns the state senate and house districts in the same answer, and those are matched by name to the districts Open States records (`seatCovers` in `src/lib/state-facts.ts`). The home page then lists them with their latest votes; `/state/legislators/[id]` and `/state/bills/[id]` give each legislator's and each bill's record. A ZIP code cannot place state districts, and the home page says so. The weekly digest, on the web and by email, adds how those legislators voted that week; a subscriber's state districts are stored beside their congressional district (never the address), and the email lists at most 15 state roll calls. Checked against every sitting legislator, the names match everywhere except New Hampshire's 55 "floterial" seats, which overlay other districts and are not in the Census Bureau's maps, and Maine's two tribal representatives.

The data arrives two ways. A full load from Open States' monthly database download is the base, and the only source of the words of bills. Between loads, `pnpm ingest state-updates` asks Open States' API for what changed.

`pnpm ingest state --state GA` copies one state from a local copy of Open States' database, and `--state all` copies every state, the District of Columbia and the territories. Each session is replaced whole, so it can be run again at any time. `--since` sets the first year (default 2021). To get the local copy:

```bash
curl -O https://data.openstates.org/postgres/schema/2026-12-schema.pgdump    # table definitions
curl -O https://data.openstates.org/postgres/monthly/2026-12-public.pgdump   # the data, about 11 GB
docker compose exec -T db psql -U congress -d postgres -c 'CREATE DATABASE openstates'
docker compose exec -T db pg_restore -U congress -d openstates --no-owner --section=pre-data < 2026-12-schema.pgdump
docker compose exec -T db pg_restore -U congress -d openstates --no-owner --data-only < 2026-12-public.pgdump
docker compose exec -T db pg_restore -U congress -d openstates --no-owner --section=post-data < 2026-12-schema.pgdump   # indexes; slow, optional
```

The restored database is about 26 GB before indexes. Errors about the `postgis` extension can be ignored. Set `OPENSTATES_DATABASE_URL` if it lives somewhere other than a database called `openstates` beside the app's own.

### Keeping state summaries current

State summaries are written through Claude Code signed in with a Claude plan, so they are made on a personal machine and copied to the server, which has no Claude login. `deploy/local/state-refresh.sh` does the whole round and is safe to run at any time:

1. When Open States has published a newer monthly download (on the 1st), it fetches and restores it beside the copy in use, swaps the two once the new one is whole, and reloads the sessions that were running in the last four months. This is how the words of new bills arrive, so a new law can wait up to a month for its summary.
2. It runs `pnpm texts:states` (see below), then `pnpm summarize:states` for bills that passed a chamber or became law and have text but no summary, or whose text has changed since, stopping at 70% of any of the plan's usage limits (`STATE_REFRESH_STOP_AT`) so the plan stays usable for other work.
3. It runs `pnpm topics:states` for bills in current sessions that have no topic yet (at most `STATE_REFRESH_TOPICS`, default 20,000, in one run), stopping at the same share of the plan's limits. It then asks the server which of its bills have no topic and sorts those too (`--from`), because the server hears of new bills every day and this machine only once a month.
4. It copies the summaries and topics to the server, removes there any summaries that were withdrawn here, and copies which document each bill's "Read the text" link goes to where that was corrected.

Summaries are not tied to a bill's row, because a reload replaces whole sessions; they are matched by the bill's id.

Open States keeps the words of one document per bill, and in some states (Louisiana, Illinois, Arkansas, Oregon, Vermont and others, about 2% of bills) that document is an amendment, not the bill. The state load tells them apart by the state's label for the document, and for an amendment records the newest full version the state lists: "Read the text" goes there, and `pnpm texts:states` downloads it for bills that passed a chamber so the summary describes the bill. A summary that had been written from an amendment is removed. Where a state lists no full version, the bill gets no summary and its link says it leads to an amendment. Which version is newest is judged from labels such as "Engrossed", "Enrolled" and "Act", since most states give no dates.

To run it daily on the machine (a user timer; it catches up after sleep):

```sh
systemctl --user link "$PWD/deploy/local/congress-state-refresh.service" "$PWD/deploy/local/congress-state-refresh.timer"
systemctl --user enable --now congress-state-refresh.timer
```

It logs to `data/state-refresh/refresh.log`. Stop it with `systemctl --user disable --now congress-state-refresh.timer`. The plan's sign-in expires from time to time; when it has, the run writes nothing until `claude` is signed in again.

### Topics

States label their bills in their own ways (76,000 different subject labels across 35 legislatures) or not at all, so nothing in the record says what a bill is about in terms that can be compared across states. `pnpm topics:states` has a model (`STATE_TOPIC_MODEL`, default `claude-haiku-5-5`) sort each bill, proposed bill and constitutional amendment in a session marked current into one topic from its title. The list is the issues in `src/lib/issues.ts`, the same ones visitors follow for Congress, plus "Local and other" for a measure about one named place, a state symbol, a technical correction or a title that does not say what the bill does. Resolutions, appointments and memorials are not sorted. The instructions and the counting are in `src/lib/state-topics.ts`; the topic is kept in `StateBillTopic`, matched by the bill's id like a summary, and a bill is sorted again when its title changes.

- **This is not the official record, and the pages say so** wherever a topic or a count by topic appears. One topic per bill means a bill on two subjects is counted under one.
- **How right it is.** In December 2026 a stronger model (`claude-opus-5-6`) sorted a random 300 of the same bills from the same instructions; the two agreed on 269 (90%). Almost all the rest were bills that fit two topics, such as a wage rule for school employees. Against Alabama's own single-subject labels, 71 of 74 education bills, 56 of 57 election bills and 28 of 38 health bills landed on the matching topic. Check a sample again after changing the instructions or the model, and sort everything again (`truncate "StateBillTopic"`) so one set of rules stands behind every count.
- **What the pages count.** A legislature is counted once 90% of its bills are sorted, so a half-sorted state does not skew a comparison. A topic's share of a legislature's bills is worked out only from 50 bills up, and is compared with the middle state's share, never with a raw count, because legislatures differ a hundredfold in how many bills they file. The share among bills introduced in the last 30 days appears only when at least 100 were.
- **This session beside the last.** Each legislature's latest regular session with at least 50 bills is set beside its regular session before that (`COMPARED_SESSIONS_SQL`; special sessions are left out by flag and by name, since some states do not set the flag). `pnpm topics:states` sorts those sessions after the current ones, so a legislature's comparison appears on its page once both are 90% sorted, and the count across legislatures on the topics page once ten can be compared. Shares are compared, never counts, and a topic counts as a larger or smaller share only when the change comes to five bills and a quarter of the earlier share. A session still open is compared as it stands, and a short budget session beside a full one differs for that reason alone; the page says both.
- **What they cannot say.** Only those two sessions are sorted, so there is no longer trend, and nothing compares the same weeks of two sessions. Legislatures meet on different calendars and most open new sessions in January, when the counts start again from the bills filed so far.
- **Cost.** Sorting all 147,809 bills in current sessions in December 2026 took 40 minutes and 2,957 requests, and used about 10% of the plan's five-hour limit and 2% of its weekly one.

`pnpm ingest state-updates` needs a free key from [open.pluralpolicy.com](https://open.pluralpolicy.com/accounts/profile/) in `OPENSTATES_API_KEY`. The key allows 10 requests a minute, so the job waits between requests; each request carries up to 20 changed bills. It saves its place after every request and takes the stalest state first, so a run that reaches the limit loses nothing and the next one carries on. The key also has a daily limit (about 250 requests, going by where a full run stopped), so a legislature that is out of session is read once a week instead of every day. It counts as in session when one of its bills moved or had its record changed in the past two weeks, or a session opens or opened within two weeks of today; the sessions' own end dates are too often wrong to use. `--state GA` reads a state regardless. A bill that first appears this way has no text until the next full load.

What to know about the data, from Georgia: every roll call lists each legislator's vote, but a vote is tied to a legislator only where Open States matched the printed name (all of 2025–26, 82 to 86% of 2021–24, none of 2017–20, where only surnames are printed). Votes are yes, no or "other", which covers absent, excused and abstaining. More than half of the measures in a session are ceremonial resolutions (`kind` is "resolution"). There are no committee votes and no hearing transcripts.

## Calls to offices

A visitor can call a member's office about a vote from their own phone and then say what happened. The site adds those reports up into a record of how each office responds. It places no calls, records nothing and uses no telephone service.

**How it works**

1. On `/votes/[id]`, and beside each vote on the page of one of the visitor's own members, a "Call about this vote" button opens a card: the vote, how the member voted, and one question, "Why did you vote this way on …?" (or "Why did you not vote on …?"). The card never suggests a position. Opening it creates a pending `CallReport` row whose id is a random token kept in the browser's local storage.
2. The card lists the Washington office (`Member.phone`) and the district offices (`MemberOffice`, loaded by the `member-offices` job) as `tel:` links. On a phone a tap dials; on a computer the numbers are there to read.
3. When the visitor comes back to the tab after tapping a number, or opens the site again within seven days, the same dialog asks what happened: spoke to a person, voicemail, busy or no answer, or did not call; whether the office gave a position or reason; and, if so, what it said (500 characters). Each token takes one report. "Not now" puts the question off until the next visit.
4. The member's page and the vote's page show calls reported, how many a person answered, and how many of those were given a position or reason. Every percentage has its count beside it and is replaced by "Not enough reports yet" until 5 reports stand behind it (`MIN_SAMPLE` in `src/lib/calls.ts`). Voicemail does not count as answered, and "did not call" counts for nothing.

**What is user-reported and what is official.** The vote, the tally and each member's position come from the House Clerk and the Senate, as everywhere else on the site. Everything about calls comes from visitors and is checked by nobody against the call itself. It is shown only inside the tinted, dashed "Reported by visitors · not from the official record" box (`CallRecord` in `src/components/call-record.tsx`), which says so in words. Callers choose themselves, so the figures describe the calls reported and nothing wider.

**Traffic.** The site counts its own views; no outside service is loaded. `src/instrumentation-client.ts` reports each page opened to `/api/count`, which adds one to a row of `PageCount` for that day, address and source (the referring site's host, or the name in a link's `?utm_source=`). No cookie, IP address or device is kept, so the counts are of views, not visitors, and anything after a `?` is dropped before storing. Only addresses the site has pages for are counted (`pageKind` in `src/lib/traffic.ts`), and programs that call themselves crawlers are skipped. Lookups, digest sign-ups, confirmations and unsubscribes are counted on the server in `EventCount`. `/admin/traffic` shows the last 30 days.

**Link previews.** Every page sends Open Graph and Twitter card tags with its own title and description (set once in `src/app/layout.tsx`). The picture is `src/app/opengraph-image.png`, 1200 by 630, unless a page names its own, as `/trailer` does.

**Moderation.** What a caller writes is never public until a person approves it. `/admin/reports` lists what is waiting, oldest first, with Approve and Reject; it is behind HTTP basic auth (any user name, the password in `ADMIN_PASSWORD`; with no password set the page answers 404). Reject anything that names a staff member, is abusive, or is not an account of what the office said. The form tells callers not to name anyone, and `stripStaffNames` takes out names written in the common ways ("I spoke with …", "named …", "Ms. …") before the text is stored, but it works from phrasing and misses others, so read for names. The answers to the two multiple-choice questions are counted at once, without review.

**Limits and privacy.**

- One connection or one browser can report 3 calls about one member in a day, and open 10 call cards for one member and 40 in all. The constants are at the top of `src/lib/calls.ts`.
- To count that, each row holds two hashes: of the connection's IP address and of a random cookie (`device`), each salted with `CALL_HASH_SECRET` and the date. They change every day, so a visitor cannot be followed from one day to the next, and the IP address itself is never stored. Behind another proxy than Caddy, check that the last address in `X-Forwarded-For` is still the visitor's.
- Whether the caller's saved district is the member's is stored as yes or no (`inDistrict`). The address is never stored, as before; nor are phone numbers, names or the district itself.
- Staff names are not collected or shown.

`pnpm seed:calls` fills the pages with made-up reports on a development machine. State legislators are not covered yet; `CallReport` can take them with a second pair of nullable columns.

## Plain-English summaries

`pnpm summarize` sends the latest text of each bill that has had a roll call or become law to Claude and stores a one-sentence headline and a few points. A bill is summarized again only when a newer version of its text is published. A text too long for one request (over about 2 million characters, as the defense authorization bills are) is read in parts cut where a division or title begins: the model notes each part's main provisions, writes one summary from the notes, and checks it against every part. The number of parts is kept with the summary (`BillSummary.parts`), and the bill page says so under a summary made this way. `--max-chars N` skips longer texts instead, to cap what a run can spend.

- Every summary is written in two requests: a draft, then a fresh reading of the same text that checks each claim in the draft and returns it corrected. The second request reads the text from the prompt cache. A headline over 30 words is sent back to be shortened.
- Flags: `--limit N` (default 20), `--bill 119-hr-1`, `--congress N`, `--max-chars N`, `--workers N` (bills at a time, default 1), `--check-over N` (give the second reading only to texts over N characters; default 0, every text), `--redo` (write again for bills that already have a summary, after a change to the prompt), `--dry-run` (lists what would be sent and how long each text is, without calling the model).
- Texts over 400,000 characters (about 100,000 tokens) are skipped and listed, never cut short. Raise `--max-chars` to include them.
- Set `ANTHROPIC_API_KEY` in `.env`. The model is `SUMMARY_MODEL` (default `claude-opus-5-5`).
- **Summaries are hidden on the site until `SHOW_PLAIN_SUMMARIES="on"`.** A sample of 29 was checked against the bill texts in December 2026: with a single request, 1 had a factual error and 14 had minor issues; the second reading was added because of that. Check a sample again after changing the prompt or the model. Until then bill pages show the Congressional Research Service summary, as before.

## Deploying

The app runs on one small server: the site, Postgres, the downloaded source files and the scheduled jobs together. `deploy/` has what a fresh Ubuntu 24.04 server needs (2 vCPUs, 4 GB of memory and 40 GB of disk is enough).

1. Point the domain's DNS at the server, then on the server, as root: `DOMAIN=example.org bash setup.sh` (copy `deploy/setup.sh` up first, or clone the repo). It installs Node, pnpm, Docker and Caddy, clones the app to `/srv/congress-app` under a `congress` user, writes `.env` with a new database password, starts Postgres, and installs the services and timers.
2. Fill in the rest of `/srv/congress-app/.env`: `INGEST_USER_AGENT`, `SMTP_URL`, `MAIL_FROM`, `ADMIN_PASSWORD` for the moderation page, and `ANTHROPIC_API_KEY` with `SHOW_PLAIN_SUMMARIES` if summaries are wanted. On a server set up before calls to offices were added, also set `CALL_HASH_SECRET` to a long random string.
3. Bring the data over from the machine that loaded it, which is much quicker than loading it again:
   - there: `docker compose exec -T db pg_dump -U congress -Fc congress > congress.dump`, then copy `congress.dump` and `data/raw/` to the server (`rsync -a`);
   - on the server: `docker compose exec -T db pg_restore -U congress -d congress --no-owner < congress.dump`.
4. As the `congress` user: `bash deploy/release.sh`. It pulls the code, applies migrations, builds, and restarts the site. Run it again for every later release. The first time, also run `sudo systemctl enable --now congress-web` as root.

What runs by itself afterwards: `congress-ingest.timer` loads new data daily at 09:00 UTC and then writes summaries for new bills; `congress-states.timer` loads state legislature changes daily at 11:00 UTC (it needs `OPENSTATES_API_KEY`); `congress-digest.timer` sends the weekly email on Mondays at 14:00 UTC; `congress-backup.timer` dumps the database nightly to `data/backups/` and keeps three. Copy those backups somewhere off the server. `journalctl -u congress-ingest` shows a job's output.

## Weekly digest by email

A visitor who has looked up a district can leave an email address on `/digest`. They get one message with a link to confirm; nothing else is sent until they open it. Every digest has an unsubscribe link, and mail programs' one-click unsubscribe is supported.

- Set `SMTP_URL`, `MAIL_FROM` and `APP_URL` in `.env`. Without `SMTP_URL`, messages are printed to the server console, which is enough to follow a confirmation link in development.
- Run `pnpm digest:send` each Monday (cron or a systemd timer), after `pnpm ingest all`. It sends the week that just ended. `--week YYYY-MM-DD` picks another week; `--dry-run` prints the messages instead.
- It is safe to re-run: each subscriber's last week is recorded, so nobody gets the same digest twice.
- Only the email address, district and issues are stored.

## Layout

```
prisma/schema.prisma      database schema
src/lib/                  shared code: db client, Congress date maths, district lookup
src/ingest/http.ts        rate-limited fetch with retries
src/ingest/raw.ts         raw file store
src/ingest/parsers/       pure functions: source file in, typed objects out
src/ingest/jobs/          one file per job: fetch, parse, write
src/ingest/run.ts         command-line entry point
src/lib/digest.ts         the weekly digest, shared by the page and the email
src/lib/issues.ts         the issues a visitor can follow, mapped to policy areas
src/lib/summarize.ts      the prompt and the call to Claude
src/lib/state-topics.ts   the topics state bills are sorted into, the instructions to the model, and the counting
src/scripts/              summarize, digest:send and lookup commands
src/app/                  pages and server actions
tests/                    unit tests and saved source files used as fixtures
```

## Things worth knowing

- **District lookup and redistricting.** The Census geocoder's default data switches to the next Congress's district lines before that Congress is seated. `lookupAddress` searches for the data set that has the lines for the Congress you ask about, so people are matched to who represents them now.
- **Addresses are not stored.** Only the resulting state and district are kept.
- **ZIP codes can span districts.** `lookupZip` returns every district a ZIP overlaps with its share of the area; when there is more than one, ask for a street address.
- **Comparing versions.** Each version is reduced to its provisions, one per line, and the two lists are compared. Text a committee struck is left out, so a reported bill reads as it would if passed. Bills enrolled since 2026 are published in a newer file format (USLM) with different capitals and punctuation, so those alone never count as a change. Comparisons longer than 2,500 rows are cut off, with the counts still covering the whole bill.
- **Amendments and the comparison.** The page lists amendments the record says were agreed to between the two versions' dates. The source does not say which words an amendment changed, so none is attributed to a particular change.
- **How far bills get.** Only bills and joint resolutions are counted, since simple and concurrent resolutions cannot become law. Each is placed at the furthest step its Library of Congress action codes show. To add an earlier Congress to the comparison, run `pnpm ingest bills --congress N`.
- **Omnibus explorer.** A law is included when its final text has at least 1,000 lines. A provision is one section, or one account in a spending title. To find bills with the same wording, every run of six words in each bill is hashed and a quarter of the hashes kept; a bill is listed when 60% of a provision's hashes are in it, or 60% of the bill's are in the provision. Phrases found in more than 60 bills are ignored, bills over 1,500 lines are not compared, and neither are bills introduced after the law was finished. A match says the wording overlaps, not that one was copied from the other.
- **Campaign money.** Only contributions from committees (PACs, parties, other campaigns) are listed one by one; money from individuals appears in the campaign's totals. The FEC records what kind of organization sponsors a PAC, not its industry, so money is grouped by kind of sponsor and there is no breakdown by industry. Spending a group did on its own for or against a candidate is left out.
- **Stock trades.** Only House members, and only reports filed electronically. Reports filed on paper are scanned images: they are listed with a link but not read. Senators file with the Senate, which is not loaded. Committee seats are known only as they stand today, so the count of committee reports near a trade uses today's seats.
- **Lobbying.** A report is linked to a bill when its text gives the bill's number, in the Congress sitting that year, and the bill had been introduced by the end of the quarter. Only the first report for each quarter is read, not amendments. A report does not say which members were lobbied or which side the client took.
- **Timing, not cause.** The money page puts records on one calendar. Its wording describes dates only.
- **Who they work with.** Counted for the sitting Congress only. Two members are compared on the roll calls where both voted yes or no; a colleague is left out when the two share fewer than 20 such roll calls, or fewer than a quarter of the member's own. Many roll calls pass with wide support, so shares are high even between members who often disagree. Cosponsors who withdrew their name are not counted. The page gives counts and does not rate anyone.
- **Said and voted.** A debate in the Congressional Record is matched to a bill when the Record's own heading or opening paragraph for it names the bill. In the House every member's remarks in that debate count. A debate on the rule for taking up several bills is matched to the rule, not to each bill. Senators may speak on any subject while a bill is pending, so a senator's remarks (and statements printed in the Extensions of Remarks) count only where they name the bill by number or title, and the quotation starts there. The quotation is whole sentences, about 60 to 130 words, from the first turn of 75 words or more; motions and requests for consent are passed over, and letters and bill text a member had printed are left out. No model picks or judges the words, and the page does not say whether words and votes agree. Members may revise their remarks before the Record is printed. Days older than 30 days are not fetched again.
- **News coverage.** A bill page lists articles that name the bill ("In the news"). They are other outlets' work, found by a program and not read by a person, and the page says so. A bill is recognised by its number in the Congress sitting when the article was published, by a short or popular title from its record, or by a nickname on the short list in `src/lib/bill-nicknames.ts`; the rules, which prefer no link to a doubtful one, are in `src/lib/news.ts` (`billsNamed`). A name several unrelated bills share is passed over unless only one of them is moving; a name shared with an earlier law means the law. An article that names a bill once, far down its text, is kept but not listed. Coverage starts from when the job first ran, plus whatever earlier pages an outlet's feed serves (`pnpm ingest news --since 2025` reads back as far as it can, once). After changing the rules or the nicknames, `pnpm ingest news --reparse` matches every stored feed page again without fetching. Laws older than the Congresses loaded (the Affordable Care Act, say) have no page to link to. **State bills** are matched only in the feeds of outlets that each cover one state's government (`STATE_FEEDS` in `src/lib/state-news.ts`: the States Newsroom's sites and a dozen or so others), and only to that state's bills, since "HB 12" is a different bill in every state. A number is read in its short form ("HB 12", "H.B. 12") or in words ("House Bill 12"); simple resolutions only in words, because "SR 520" is usually a road. Numbers start again each session, so the bill meant is the one of that number that was moving when the article was published (`stateBillsMeant`). A title that is itself a name ("Luke Barrett Act") is matched too; most states' titles are not. A story printed under one headline in two states is taken to be passed around from elsewhere and keeps no state bills. States with no such outlet (and D.C. and the territories) get no coverage. The States Newsroom's sites share one limit on requests: the job pauses between them, and a first `--since` read of all of them takes a few hours. `pnpm ingest news --state GA` reads one state's outlets. Reading the state outlets is off until `NEWS_STATES=1` is set in `.env`. **All coverage** is listed at `/news`, newest first.
- **Hearings.** Only hearings whose transcript the Government Publishing Office has printed, which happens weeks or months afterwards; some committees print few. A speaker is matched to a member only when the printed name can mean one member: someone on the committee's roster, or a member of that chamber on the transcript's own list of those present. A name shared with a witness, or by two members of the committee with no state given, is left as printed. "The Chairman" is matched to the member the transcript says presided. Statements and letters printed into the record, and everything after the hearing adjourns, are left out. Being absent from a transcript's list is not proof of absence: many transcripts print no list, and members arrive late. The witness line is the record's own, with name, title and organization together. About one hearing in twenty is published only as a PDF; those are listed but cannot be searched.
- **After a law passes.** Rules are found by searching the Federal Register for the law's number ("Public Law 119-21", "Pub. L. 119-21", "P.L. 119-21"), so a rule that only mentions the law is counted and a rule that carries it out without naming the number is missed. Spending is available only for the laws the Treasury gives a tracking code (34 laws since 2017, 20 of them in the three Congresses loaded), and for a law that funds the whole government only the emergency, disaster or wildfire parts are counted. A code shared by several laws is left out. Each award is counted in the district recorded for its first recipient, on today's district lines, so money passed on by a state or a national programme appears where that recipient is. Run `law-rules` once for each Congress (`--congress 118`); `law-spending` covers every Congress in one run.
- **Search engines.** `/robots.txt` opens everything except moderation and the links sent by email, and points to `/sitemap.xml`, a list of sitemap files under `/sitemaps/` (members, votes, hearings, state legislators in office, every federal bill, and the fixed pages). State bills are listed only when they passed a chamber and moved since the start of last year, or have a summary; the other 700,000 are still reachable and can be indexed, but are not put forward. The files are read from the database on each request. Every page names one canonical address (`addressed` in `src/lib/site.ts`), built on `APP_URL`, which must be the public address when the site is built. A list narrowed by a search, a filter or a later page is marked `noindex, follow` and names the plain list as canonical; `/funnel?congress=N` keeps its own address because each Congress is a different count. Titles and descriptions for members, bills, votes and state records are built from the record by the functions in the same file.
- **Real 404s.** Pages are streamed, and the first part is sent with status 200 before a page can discover that its record does not exist, so a missing record used to answer 200 with a "not found" message inside. `src/proxy.ts` now checks first: for an address under `/members`, `/bills`, `/votes`, `/hearings`, `/omnibus`, `/state/bills`, `/state/legislators` or `/state/topics` it looks the record up by its key (`recordsFor` in `src/lib/records.ts` says which) and answers a missing one itself with status 404 and a small page of its own (`notFoundHtml`). It does not rewrite to the app's not-found page: the site is started bound to `127.0.0.1` behind Caddy, where Next.js takes a rewrite address for another site's and answers 500. An address that matches no page at all gets `src/app/not-found.tsx`. That is one indexed lookup per page view, remembered for records that exist. A page that is missing for a subtler reason, such as `/bills/[id]/after` for a bill that is not a law, still answers 200 with `noindex`.
- **Charts.** Every chart is drawn on the server as plain HTML or SVG, with no charting library and no script, and sits above the table that holds the same figures, which stays the authority and is what a screen reader is given. The state topic map (`StateTopicMap`) shades each state by a topic's share of its legislature's bills, in five shades with about the same number of states in each; states with no share are left blank, and the District of Columbia and the territories are listed beside the drawing. Its outlines are in `src/data/state-shapes.json`, built from the Census Bureau's file by `src/scripts/build-state-shapes.ts`. The bars on `/funnel` (`StepBars`) show the share of each subject's and committee's bills that got past committee, passed a chamber and became law, on one scale, and are left off for a group with fewer than 25 bills. The strips on a member's money page (`MoneyStrips`) put each kind of record on the same months; each strip has its own scale, so heights compare along a strip and not between strips.
- **Vote-to-bill links.** A vote is linked to a bill only when its measure is a bill in the database. The measure as written in the source is always kept in `Vote.measureRef`, so nominations and procedural votes are still described.
