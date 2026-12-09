# Congress information app: build plan

## Context

The goal is a political/governmental information app, starting with Congress, aimed at the general public. All four idea groups were chosen (personal relevance, legislation, money and influence, member accountability), so the plan is one shared data foundation with the ten features delivered in phases. Because the audience is the general public, the "My Congress" digest is the core of the product and everything else hangs off it as a deeper view.

This is a new project. The current working directory (`shane-chess`) is unrelated, so the app goes in a new directory, proposed as `~/Projects/congress-app` (name is a placeholder).

## Product principles

- Plain English first; legislative jargon only behind a "details" view.
- Every fact links to its primary source (Congress.gov, FEC, etc.).
- Show records side by side and let the reader judge: no scores, grades or verdicts on members.
- Identical treatment of both parties in wording, ordering and colour use.
- Store the user's district, never their street address.

## Stack

Assumed from the user's existing TypeScript/Prisma work; change if preferred.

- Next.js (App Router) + TypeScript, mobile-first responsive web.
- Postgres + Prisma.
- Ingestion as standalone TypeScript jobs run on a schedule, separate from the web app. Each job stores the raw response, then normalises it, so parsers can be re-run without re-fetching.
- Claude API for plain-English summaries, cached per bill version (load the `claude-api` skill before writing this).
- No accounts at first: district kept in a cookie. Email subscription for the digest is added in phase 1.

## Data sources

| Data | Source |
|---|---|
| Members, bills, actions, amendments, summaries, committees | Congress.gov API v3 (api.data.gov key) |
| Bill text versions, Congressional Record, hearing transcripts | GovInfo API and bulk data |
| Member IDs across systems, social accounts, district offices | `unitedstates/congress-legislators` (GitHub) |
| Roll call votes | Congress.gov API (House), senate.gov XML (Senate) |
| Ideology and vote history | VoteView |
| Address to district | Census geocoder, or a local ZIP-to-district table |
| Campaign finance | OpenFEC API |
| Lobbying | Senate LDA API (may have moved to lda.gov; confirm) |
| Stock trades | House Clerk and Senate eFD disclosures |
| Spending by district | USAspending API |
| Regulations | Federal Register API |

The ProPublica Congress API is shut down and must not be used. Step one of phase 0 is to confirm each endpoint, its rate limits and terms before building on it.

## Phases

### Phase 0: foundation
- Scaffold the project, database and ingestion framework (raw store, normaliser, scheduler, rate limiting, retries).
- Core schema: `Congress`, `Member`, `Term`, `Committee`, `Bill`, `BillVersion`, `BillAction`, `Amendment`, `Vote`, `VotePosition`, `Cosponsorship`.
- Ingest members, bills, actions, cosponsors and votes for the current Congress.
- The Congress number is a parameter everywhere. The 120th Congress starts on 3 January 2027, so the rollover must work from the first release.
- Address or ZIP lookup that returns a district and its three members.

### Phase 1: My Congress (idea 9), the first release
- Home page: enter address, pick issues, see your two senators and representative.
- Member page: recent votes, bills sponsored and cosponsored, committees.
- Bill page: plain-English summary, status, how your members voted.
- Weekly digest page, then email subscription.

### Phase 2: legislation (ideas 1, 3, 2)
Status: built. The funnel shows historical rates only. The omnibus explorer matches provisions against the bills whose text is loaded.

- Redline view between bill versions, with changes attributed to amendments where the data allows.
- Bill funnel: where bills die, by Congress, committee and topic. Start with historical rates; add per-bill odds only once the rates are validated.
- Omnibus explorer: provision-level search, with matching to standalone bills by text similarity. This is the hardest of the three and comes last.

### Phase 3: money and influence (ideas 4, 5)
Status: built. Money is grouped by the kind of organization behind a PAC, since the FEC does not record industry. Trades cover House members' electronic reports only; Senate reports and paper reports are not read.

- Influence timeline per member: donations by industry, lobbying filings, votes and committee actions on one axis.
- Stock trades next to committee activity. Parsing scanned disclosure PDFs is the main risk; start with electronically filed reports only.
- Wording must describe timing only and never imply causation.

### Phase 4: member accountability (ideas 7, 8, 6)
Status: built. Each member has a page of who signs on to bills with them and who votes the same way, shown as lists and counts and not as a drawn network. Said versus voted shows a passage from the member's remarks in the Congressional Record beside their votes on the same bill, with no label on whether they agree; it covers floor remarks only, not press statements or hearings. Hearing search covers printed transcripts only: what was said, who the record lists as witnesses, which members the transcript lists as present and how much each spoke. Transcripts are printed weeks or months after a hearing, and many have no list of who was present, so it is not an attendance record.

- Alliance network from cosponsorship and votes.
- Hearing search: transcripts, attendance, questions, witness affiliations.
- Said versus voted last. Show the member's own quoted words beside the vote, with no automated "contradiction" label.

### Phase 5: after it passes (idea 10)
- For enacted laws: resulting regulations and spending by district.

Status: built. Each enacted law has a page of the rules and proposed rules in the Federal Register that cite it by number, and, for the laws whose spending the Treasury tracks separately (emergency, disaster, wildfire and infrastructure money), what has been awarded and paid out in each congressional district. `/laws` lists both and shows the visitor's own district. Most laws have no spending figure, because federal spending is recorded by account and not by law.

### Phase 6: state legislatures
- Your state legislators beside your members of Congress, with their bills and votes, from Open States.
- Not planned: state campaign money, lobbying, hearing transcripts. No uniform source exists.

Status: started. The tables are built, with a full load from Open States' monthly download and a daily update from its API. An address finds a visitor's state legislators, shown on the home page with their votes, and there are pages for a state legislator and a state bill. Still to do: putting the data and the daily update on the server, and plain-English summaries of state bills.

## Verification

- Phase 0: run ingestion for the current Congress and compare counts and a sample of 20 bills and 10 votes against Congress.gov by hand. Re-run to confirm it is idempotent. Run it against the previous Congress to prove the Congress parameter works.
- District lookup: test addresses in split ZIP codes, at-large states, DC and territories.
- Phase 1: walk through the flow in a browser on a phone-sized viewport, from address entry to a bill page, and check every source link resolves.
- Summaries: review a sample of 30 against the bill text for accuracy and neutral wording before turning them on.
- Unit tests for parsers using saved raw fixtures; integration tests for the lookup and digest queries.
