/**
 * Articles that name a bill: which feeds are read, and how a bill is
 * recognised in an article. Pure; the loading is in src/ingest/jobs/news.ts.
 *
 * A bill is recognised by its number in the Congress sitting when the article
 * was published ("H.R. 1"), by a short or popular title the record gives it
 * ("Laken Riley Act"), or by a name on the short hand-kept list in
 * bill-nicknames.ts. The bar is set high: a link to an article about something
 * else is worse than no link, so a name that could mean several things is
 * passed over.
 */
import { billId, congressForDate, congressRange } from "./congress";

export interface Feed {
  /** The outlet's name as shown on the site. */
  outlet: string;
  url: string;
  /** "news" for reporting, "analysis" for an official body's own publication. */
  kind: "news" | "analysis";
  /** Whether earlier pages can be asked for with `?paged=2`, as WordPress serves them. */
  paged?: boolean;
  /** Set for an outlet that covers one state's government: the state whose bills its articles are read for. See state-news.ts. */
  state?: string;
  /** Set for a site that shares one limit on requests with its sister sites, which are then read slowly. */
  sharedLimit?: boolean;
}

/** The feeds read each day. Each was checked to answer, and to carry a headline, an address and a date for every article. */
export const FEEDS: Feed[] = [
  { outlet: "Congressional Budget Office", url: "https://www.cbo.gov/publications/all/rss.xml", kind: "analysis" },
  { outlet: "Roll Call", url: "https://rollcall.com/feed/", kind: "news" },
  // The whole site's feed: its House and Senate feeds will not serve an earlier page.
  { outlet: "The Hill", url: "https://thehill.com/feed/", kind: "news", paged: true },
  { outlet: "Politico", url: "https://rss.politico.com/congress.xml", kind: "news" },
  { outlet: "NPR", url: "https://feeds.npr.org/1014/rss.xml", kind: "news" },
  { outlet: "PBS NewsHour", url: "https://www.pbs.org/newshour/feeds/rss/politics", kind: "news" },
  { outlet: "CBS News", url: "https://www.cbsnews.com/latest/rss/politics", kind: "news" },
  { outlet: "ABC News", url: "https://abcnews.go.com/abcnews/politicsheadlines", kind: "news" },
  { outlet: "NBC News", url: "https://feeds.nbcnews.com/nbcnews/public/politics", kind: "news" },
  { outlet: "Fox News", url: "https://moxie.foxnews.com/google-publisher/politics.xml", kind: "news" },
  { outlet: "Axios", url: "https://api.axios.com/feed/", kind: "news" },
  { outlet: "Semafor", url: "https://www.semafor.com/rss.xml", kind: "news" },
  { outlet: "Washington Examiner", url: "https://www.washingtonexaminer.com/section/news/congressional/feed/", kind: "news", paged: true },
  { outlet: "The Washington Times", url: "https://www.washingtontimes.com/rss/headlines/news/politics/", kind: "news" },
  { outlet: "The Christian Science Monitor", url: "https://rss.csmonitor.com/feeds/politics", kind: "news" },
  { outlet: "The Dispatch", url: "https://thedispatch.com/feed/", kind: "news" },
  { outlet: "Reason", url: "https://reason.com/latest/feed/", kind: "news", paged: true },
  { outlet: "ProPublica", url: "https://www.propublica.org/feeds/propublica/main", kind: "news" },
  { outlet: "Stateline", url: "https://stateline.org/feed/", kind: "news", paged: true },
  { outlet: "States Newsroom", url: "https://www.newsfromthestates.com/rss.xml", kind: "news" },
  { outlet: "KFF Health News", url: "https://kffhealthnews.org/feed/", kind: "news", paged: true },
  // The 19th is not here: its site refuses the addresses of hosting companies, the server's among them.
  { outlet: "Inside Climate News", url: "https://insideclimatenews.org/feed/", kind: "news", paged: true },
  { outlet: "The Marshall Project", url: "https://www.themarshallproject.org/rss/recent.rss", kind: "news" },
  { outlet: "Chalkbeat", url: "https://www.chalkbeat.org/arc/outboundfeeds/rss/", kind: "news" },
  { outlet: "The Conversation", url: "https://theconversation.com/us/politics/articles.atom", kind: "news" },
  { outlet: "Government Executive", url: "https://www.govexec.com/rss/all/", kind: "news" },
  { outlet: "Nextgov/FCW", url: "https://www.nextgov.com/rss/all/", kind: "news" },
  { outlet: "Federal News Network", url: "https://federalnewsnetwork.com/category/congress/feed/", kind: "news", paged: true },
];

/** The outlets read, each once, in the order of the list. */
export const OUTLETS = [...new Set(FEEDS.map((f) => f.outlet))];

/** A name for a feed's folder in the store of downloaded files. */
export function feedSlug(feed: Feed): string {
  const u = new URL(feed.url);
  return `${u.host}${u.pathname}`.replace(/^www\./, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
}

/** The address of a page of a feed: the feed itself, then `?paged=2` and so on. */
export function feedPage(feed: Feed, page: number): string {
  return page <= 1 ? feed.url : `${feed.url}${feed.url.includes("?") ? "&" : "?"}paged=${page}`;
}

// ---------------------------------------------------------------------------
// Names

/** The words of a passage as written, without punctuation: "Veterans’ COVID-19 Act" gives Veterans, COVID, 19, Act. */
export function words(text: string): string[] {
  return text.normalize("NFKC").replace(/['’‘`]/g, "").match(/[A-Za-z0-9&]+/g) ?? [];
}

const key = (tokens: string[]) => tokens.join(" ").toLowerCase();

/** A word written wholly in capitals, such as the SAVE of "SAVE Act". An article has to write it the same way. */
const isAcronym = (w: string) => w.length >= 2 && /[A-Z]/.test(w) && w === w.toUpperCase() && !/^\d+$/.test(w);

/** The longest name looked for, in words. */
export const NAME_MAX_WORDS = 12;

/**
 * Laws already on the books that a newer bill may share its name with. An
 * article that writes one of these almost always means the old law, so a bill
 * of the same name is never matched by it.
 */
const STANDING_LAWS = new Set(
  [
    "Voting Rights Act", "Civil Rights Act", "Clean Air Act", "Clean Water Act", "Social Security Act", "Endangered Species Act",
    "Patriot Act", "USA PATRIOT Act", "Freedom of Information Act", "Administrative Procedure Act", "National Labor Relations Act",
    "Americans with Disabilities Act", "Fair Housing Act", "Antiquities Act", "Insurrection Act", "Hatch Act", "Jones Act",
    "War Powers Act", "War Powers Resolution", "Espionage Act", "Alien Enemies Act", "Comstock Act", "Posse Comitatus Act",
    "Defense Production Act", "Higher Education Act", "Communications Act", "Controlled Substances Act", "Immigration and Nationality Act",
    "Fair Labor Standards Act", "Foreign Intelligence Surveillance Act", "Affordable Care Act", "Privacy Act", "Equal Pay Act",
    "National Environmental Policy Act", "Religious Freedom Restoration Act", "Congressional Review Act", "Budget Control Act",
    "Impoundment Control Act", "Presidential Records Act", "Federal Reserve Act", "National Security Act", "Stafford Act",
    "Taft-Hartley Act", "Sherman Act", "Clayton Act", "Lanham Act", "Dodd-Frank Act", "Sarbanes-Oxley Act", "Bank Secrecy Act",
    "Every Student Succeeds Act", "No Child Left Behind Act", "Farm Bill", "Violence Against Women Act", "Family and Medical Leave Act",
    "Electoral Count Act", "Logan Act", "Magnuson-Stevens Act", "Mann Act", "Lacey Act", "Davis-Bacon Act", "Homestead Act",
    "Federal Election Campaign Act", "Help America Vote Act", "National Voter Registration Act", "Railway Labor Act", "Tariff Act",
    "Trade Act", "Trade Expansion Act", "WARN Act", "HEROES Act", "First Step Act", "CARES Act", "STOCK Act", "International Emergency Economic Powers Act", "National Emergencies Act", "Arms Export Control Act",
  ].map((n) => key(words(n))),
);

export interface NameForm {
  /** The name in lower case with single spaces and no punctuation; what an article's words are compared with. */
  key: string;
  /** For each word, whether an article must write it in capitals. */
  capitals: boolean[];
  /** The year the name ends with in the record ("... Act of 2025"), which is dropped from the key. */
  year: number | null;
}

/**
 * The form of a bill's name that an article is searched for, or null for a
 * name too loose to link by. A year on the end is dropped ("Dream Act of
 * 2025" is written "Dream Act"), but not the year of a spending act ("Act,
 * 2026"), which is what tells one year's from the next. A title has to end in "Act" unless the
 * Library of Congress lists it as a popular name; a nickname is taken as given.
 */
export function nameForm(name: string, kind: "short" | "popular" | "nickname"): NameForm | null {
  if (/[“”"]/.test(name)) return null; // Two titles run together by a slip in the record.
  const dated = /,?\s+of\s+((?:19|20)\d\d)\.?\s*$/i.exec(name);
  const tokens = words(dated ? name.slice(0, dated.index) : name);
  if (tokens.length === 0 || tokens.length > NAME_MAX_WORDS) return null;
  const k = key(tokens);
  if (kind !== "nickname") {
    if (tokens.length < 2 || STANDING_LAWS.has(k)) return null;
    const last = tokens[tokens.length - 1].toLowerCase();
    const spendingAct = /^(19|20)\d\d$/.test(last) && tokens[tokens.length - 2].toLowerCase() === "act";
    if (kind === "short" && last !== "act" && !spendingAct) return null;
    // "Tax Act", "An Act": too little to go on.
    if (tokens.length === 2 && tokens[0].length < 4) return null;
  }
  // A whole title printed in capitals says nothing about how an article writes it.
  const allCapitals = tokens.length > 1 && tokens.every((t) => t === t.toUpperCase());
  return { key: k, capitals: tokens.map((t) => !allCapitals && isAcronym(t)), year: dated ? Number(dated[1]) : null };
}

export interface BillForNews {
  id: string;
  congress: number;
  type: string;
  number: number;
  introducedDate: Date | null;
  /** As the record stands now; it tells a bill still moving from one long set aside. */
  latestActionDate: Date | null;
  enacted: boolean;
  /** The title the bill is shown under, which is a name when no short title was ever enacted ("Inflation Reduction Act of 2022"). */
  title: string;
  shortTitles: string[];
  popularTitles: string[];
}

interface NamedBill {
  bill: BillForNews;
  /** The name as the record has it. */
  name: string;
  by: "name" | "nickname";
  capitals: boolean[];
  year: number | null;
}

export interface NewsIndex {
  byNumber: Map<string, BillForNews>;
  byName: Map<string, NamedBill[]>;
}

/** Everything needed to recognise bills in articles. `nicknames` maps a bill's id to the names kept by hand for it. */
export function buildIndex(bills: BillForNews[], nicknames: Record<string, string[]> = {}): NewsIndex {
  const byNumber = new Map<string, BillForNews>();
  const byName = new Map<string, NamedBill[]>();
  const add = (bill: BillForNews, name: string, kind: "short" | "popular" | "nickname") => {
    const form = nameForm(name, kind);
    if (!form) return;
    const list = byName.get(form.key) ?? [];
    if (list.some((n) => n.bill.id === bill.id)) return;
    list.push({ bill, name, by: kind === "nickname" ? "nickname" : "name", capitals: form.capitals, year: form.year });
    byName.set(form.key, list);
  };
  for (const bill of bills) {
    byNumber.set(bill.id, bill);
    for (const t of [...bill.shortTitles, bill.title]) add(bill, t, "short");
    for (const t of bill.popularTitles) add(bill, t, "popular");
    for (const t of nicknames[bill.id] ?? []) add(bill, t, "nickname");
  }
  return { byNumber, byName };
}

const DAY = 86_400_000;
/** More bills than this sharing one name in one Congress, and the name is passed over as too common to mean any one of them. */
export const SHARED_MAX = 6;
/** How long into a new Congress a name still points at a bill of the Congress before, which is what is still being written about. */
const CARRY_DAYS = 90;
/** A bill acted on within this long of an article is taken to be the one, among several of a name, that the article means. */
const ACTIVE_DAYS = 45;

const active = (n: NamedBill, publishedAt: Date) =>
  !!n.bill.latestActionDate && Math.abs(n.bill.latestActionDate.getTime() - publishedAt.getTime()) <= ACTIVE_DAYS * DAY;
const senate = (b: BillForNews) => b.type.startsWith("s");
/** One bill, or a House bill and a Senate bill: the two versions of one measure. */
const oneMeasure = (list: NamedBill[]) => list.length === 1 || (list.length === 2 && senate(list[0].bill) !== senate(list[1].bill));

/**
 * Which of the bills of one Congress that share a name an article means. The
 * one that became law, if any did. Otherwise a single bill, or a House and
 * Senate pair. When more share the name (the same acronym is often taken by
 * unrelated bills, and a bill in the news is often filed several times), only
 * those acted on near the article's date, and only if that leaves one bill or
 * one pair. Otherwise none: no link is better than a guess.
 */
function narrowed(sharing: NamedBill[], publishedAt: Date): NamedBill[] {
  if (sharing.length > SHARED_MAX) return [];
  const laws = sharing.filter((n) => n.bill.enacted);
  if (laws.length) return laws;
  if (oneMeasure(sharing)) return sharing;
  const moving = sharing.filter((n) => active(n, publishedAt));
  return oneMeasure(moving) ? moving : [];
}

/**
 * Which bills a name means in an article of a given date. Bills of the
 * Congress then sitting come first (see `narrowed`), unless the name is also
 * that of a law already passed. Failing those, a bill the name is kept for by
 * hand; failing that, the latest law of that name; failing that, in the first
 * weeks of a Congress, bills of the one before. A bill not
 * yet introduced on the day is never meant. When the article gives a year
 * after the name ("of 2024"), only a bill of that year is.
 */
export function billsNamed(named: NamedBill[], publishedAt: Date, year: number | null = null): NamedBill[] {
  const ofYear = (n: NamedBill) => {
    if (year === null) return true;
    if (n.year !== null) return n.year === year;
    const first = congressRange(n.bill.congress).start.getUTCFullYear();
    return year === first || year === first + 1;
  };
  const known = named.filter((n) => ofYear(n) && n.bill.introducedDate && n.bill.introducedDate.getTime() <= publishedAt.getTime() + DAY);
  const congress = congressForDate(publishedAt);
  const sitting = known.filter((n) => n.bill.congress === congress);
  const earlierLaws = known.filter((n) => n.bill.enacted && n.bill.congress < congress);
  const latest = Math.max(...earlierLaws.map((n) => n.bill.congress));
  const laws = earlierLaws.filter((n) => n.bill.congress === latest);
  if (sitting.length) {
    const own = narrowed(sitting, publishedAt);
    if (laws.length === 0 || year !== null || own.some((n) => n.bill.enacted)) return own;
    // A new bill has taken the name of a law already passed ("Inflation Reduction Act of 2025"). Written without
    // a year, the name means the law, unless the new bill is itself moving, and then there is no telling which.
    return sitting.some((n) => active(n, publishedAt)) ? [] : laws;
  }
  // A nickname is kept for one bill alone, and outlives its Congress.
  const nicknamed = known.filter((n) => n.by === "nickname");
  if (nicknamed.length) return nicknamed;
  if (laws.length) return laws;
  if (publishedAt.getTime() < congressRange(congress).start.getTime() + CARRY_DAYS * DAY) {
    return narrowed(known.filter((n) => n.bill.congress === congress - 1), publishedAt);
  }
  return [];
}

// ---------------------------------------------------------------------------
// Numbers

/**
 * How each kind of measure is written. "S." needs its full stop and must not
 * follow a letter, another full stop or an initial, so that neither "U.S. 50"
 * nor the court citation "600 U. S. 510" is a Senate bill.
 */
const NUMBER_FORMS: [type: string, label: string, form: RegExp][] = [
  ["hconres", "H.Con.Res.", /\bH\.?\s?Con\.?\s?Res\.?\s?(\d{1,4})\b/gi],
  ["sconres", "S.Con.Res.", /\bS\.?\s?Con\.?\s?Res\.?\s?(\d{1,4})\b/gi],
  ["hjres", "H.J.Res.", /\bH\.?\s?J\.?\s?Res\.?\s?(\d{1,4})\b/gi],
  ["sjres", "S.J.Res.", /\bS\.?\s?J\.?\s?Res\.?\s?(\d{1,4})\b/gi],
  ["hres", "H.Res.", /\bH\.?\s?Res\.?\s?(\d{1,4})\b/gi],
  ["sres", "S.Res.", /\bS\.?\s?Res\.?\s?(\d{1,4})\b/gi],
  ["hr", "H.R.", /\b(?:H\.\s?R\.|HR)\s?(\d{1,5})\b/g],
  ["s", "S.", /(?<![A-Za-z.\d])(?<!\b[A-Z]\.\s)S\.\s?(\d{1,4})\b/g],
];

/** The bill numbers a passage gives, as written in the record, with where each is written: { type: "hr", number: 1, label: "H.R. 1", at: [12] }. */
export function numbersIn(text: string): { type: string; number: number; label: string; at: number[] }[] {
  const out: { type: string; number: number; label: string; at: number[] }[] = [];
  for (const [type, label, form] of NUMBER_FORMS) {
    for (const m of text.matchAll(form)) {
      const number = Number(m[1]);
      if (number <= 0) continue;
      const same = out.find((o) => o.type === type && o.number === number);
      if (same) same.at.push(m.index);
      else out.push({ type, number, label: `${label} ${number}`, at: [m.index] });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Articles

export type Place = "headline" | "summary" | "text";

export interface Mention {
  billId: string;
  by: "number" | "name" | "nickname";
  /** The number or name it was recognised by, as the record has it. */
  matched: string;
  place: Place;
  /** How much the article is about the bill, from where and how often it names it. See `weigh`. */
  weight: number;
}

/** An article that names a bill once, far down its text, mentions it in passing. Below this weight it is kept but not listed. */
export const PASSING_BELOW = 10;
/** Named within this many words of the start, a bill is part of what the article opens with. */
const OPENING_WORDS = 150;

/**
 * How much an article is about a bill: 100 when the headline names it, 50
 * when the summary does. In the text, 5 for each time it is named up to five
 * times, and 20 more when the first is in the opening.
 */
export function weigh(place: Place, times: number, firstWord: number): number {
  if (place === "headline") return 100;
  if (place === "summary") return 50;
  return 5 * Math.min(times, 5) + (firstWord < OPENING_WORDS ? 20 : 0);
}

export interface ArticleToRead {
  headline: string;
  summary: string;
  text: string;
  publishedAt: Date;
}

/**
 * The bills an article names. The headline is read first, then the summary,
 * then the text, and a bill is recorded where it is first found. A number
 * means the bill of that number in the Congress sitting on the day.
 */
export function findMentions(article: ArticleToRead, index: NewsIndex): Mention[] {
  const found = new Map<string, Mention>();
  const congress = congressForDate(article.publishedAt);
  const places: [Place, string][] = [["headline", article.headline], ["summary", article.summary], ["text", article.text]];
  for (const [place, passage] of places) {
    if (!passage) continue;
    const here = new Map<string, { by: Mention["by"]; matched: string; times: number; first: number; end: number }>();
    // `end` is the word after the last name counted: a nickname inside a longer name of the same bill is one naming, not two.
    const note = (id: string, by: Mention["by"], matched: string, at: number, end = 0) => {
      const seen = here.get(id);
      if (!seen) here.set(id, { by, matched, times: 1, first: at, end });
      else if (end === 0 || at >= seen.end) {
        seen.times++;
        seen.end = Math.max(seen.end, end);
      }
    };

    const tokens = words(passage);
    for (const n of numbersIn(passage)) {
      const bill = index.byNumber.get(billId(congress, n.type, n.number));
      if (!bill?.introducedDate || bill.introducedDate.getTime() > article.publishedAt.getTime() + DAY) continue;
      for (const at of n.at) note(bill.id, "number", n.label, words(passage.slice(0, at)).length);
    }
    const lower = tokens.map((t) => t.toLowerCase());
    for (let i = 0; i < tokens.length; i++) {
      let k = "";
      for (let len = 1; len <= NAME_MAX_WORDS && i + len <= tokens.length; len++) {
        k = len === 1 ? lower[i] : `${k} ${lower[i + len - 1]}`;
        const named = index.byName.get(k);
        if (!named) continue;
        // "... Act of 2024": the year an article gives after a name says which bill of that name it means.
        const after = i + len;
        const year = lower[after] === "of" && /^(19|20)\d\d$/.test(lower[after + 1] ?? "") ? Number(lower[after + 1]) : null;
        for (const n of billsNamed(named, article.publishedAt, year)) {
          if (n.capitals.some((must, j) => must && tokens[i + j] !== tokens[i + j].toUpperCase())) continue;
          // "FIRST STEP Act" is not the STEP Act: a short name straight after another word in capitals is the tail of a longer one.
          if (len <= 2 && i > 0 && isAcronym(tokens[i - 1])) continue;
          note(n.bill.id, n.by, n.name, i, i + len);
        }
      }
    }
    for (const [id, m] of here) {
      if (!found.has(id)) found.set(id, { billId: id, by: m.by, matched: m.matched, place, weight: weigh(place, m.times, m.first) });
    }
  }
  return [...found.values()];
}
