/**
 * Articles that name a state bill. Pure; the loading is in
 * src/ingest/jobs/news.ts, beside the reading for bills in Congress.
 *
 * "HB 12" is a different bill in every state and in every session, so only
 * an outlet that covers one state's capitol is read for state bills, and only
 * for that state's. Which session's bill is meant is told from the date: the
 * bill of that number that was moving when the article was published, and
 * only if the article shares words with that bill's title. As for Congress,
 * a link to the wrong bill is worse than no link.
 */
import { STATE_NAMES } from "./format";
import { FEEDS, nameForm, NAME_MAX_WORDS, weigh, words, type ArticleToRead, type Feed, type Mention, type Place } from "./news";

const newsroom = (state: string, outlet: string, host: string): Feed => ({ outlet, url: `https://${host}/feed/`, kind: "news", paged: true, state, sharedLimit: true });

/**
 * Outlets that each cover one state's government, with the state. The first
 * group are the States Newsroom's; their sites share one limit on requests,
 * so they are read one after another, slowly. Each feed was checked to answer.
 */
export const STATE_FEEDS: Feed[] = [
  newsroom("AL", "Alabama Reflector", "alabamareflector.com"),
  newsroom("AK", "Alaska Beacon", "alaskabeacon.com"),
  newsroom("AZ", "Arizona Mirror", "azmirror.com"),
  newsroom("AR", "Arkansas Advocate", "arkansasadvocate.com"),
  newsroom("CO", "Colorado Newsline", "coloradonewsline.com"),
  newsroom("FL", "Florida Phoenix", "floridaphoenix.com"),
  newsroom("GA", "Georgia Recorder", "georgiarecorder.com"),
  newsroom("ID", "Idaho Capital Sun", "idahocapitalsun.com"),
  newsroom("IN", "Indiana Capital Chronicle", "indianacapitalchronicle.com"),
  newsroom("IA", "Iowa Capital Dispatch", "iowacapitaldispatch.com"),
  newsroom("KS", "Kansas Reflector", "kansasreflector.com"),
  newsroom("KY", "Kentucky Lantern", "kentuckylantern.com"),
  newsroom("LA", "Louisiana Illuminator", "lailluminator.com"),
  newsroom("ME", "Maine Morning Star", "mainemorningstar.com"),
  newsroom("MD", "Maryland Matters", "marylandmatters.org"),
  newsroom("MI", "Michigan Advance", "michiganadvance.com"),
  newsroom("MN", "Minnesota Reformer", "minnesotareformer.com"),
  newsroom("MO", "Missouri Independent", "missouriindependent.com"),
  newsroom("MT", "Daily Montanan", "dailymontanan.com"),
  newsroom("NE", "Nebraska Examiner", "nebraskaexaminer.com"),
  newsroom("NV", "Nevada Current", "nevadacurrent.com"),
  newsroom("NH", "New Hampshire Bulletin", "newhampshirebulletin.com"),
  newsroom("NJ", "New Jersey Monitor", "newjerseymonitor.com"),
  newsroom("NM", "Source New Mexico", "sourcenm.com"),
  newsroom("NC", "NC Newsline", "ncnewsline.com"),
  newsroom("ND", "North Dakota Monitor", "northdakotamonitor.com"),
  newsroom("OH", "Ohio Capital Journal", "ohiocapitaljournal.com"),
  newsroom("OK", "Oklahoma Voice", "oklahomavoice.com"),
  newsroom("OR", "Oregon Capital Chronicle", "oregoncapitalchronicle.com"),
  newsroom("PA", "Pennsylvania Capital-Star", "penncapital-star.com"),
  newsroom("RI", "Rhode Island Current", "rhodeislandcurrent.com"),
  newsroom("SC", "SC Daily Gazette", "scdailygazette.com"),
  newsroom("SD", "South Dakota Searchlight", "southdakotasearchlight.com"),
  newsroom("TN", "Tennessee Lookout", "tennesseelookout.com"),
  newsroom("UT", "Utah News Dispatch", "utahnewsdispatch.com"),
  newsroom("VA", "Virginia Mercury", "virginiamercury.com"),
  newsroom("WA", "Washington State Standard", "washingtonstatestandard.com"),
  newsroom("WV", "West Virginia Watch", "westvirginiawatch.com"),
  newsroom("WI", "Wisconsin Examiner", "wisconsinexaminer.com"),
  // Others, each its own newsroom.
  { outlet: "CalMatters", url: "https://calmatters.org/feed/", kind: "news", paged: true, state: "CA" },
  { outlet: "The Colorado Sun", url: "https://coloradosun.com/feed/", kind: "news", paged: true, state: "CO" },
  { outlet: "CT Mirror", url: "https://ctmirror.org/feed/", kind: "news", paged: true, state: "CT" },
  { outlet: "Spotlight Delaware", url: "https://spotlightdelaware.org/feed/", kind: "news", paged: true, state: "DE" },
  { outlet: "Honolulu Civil Beat", url: "https://www.civilbeat.org/feed/", kind: "news", paged: true, state: "HI" },
  { outlet: "Capitol News Illinois", url: "https://capitolnewsillinois.com/feed/", kind: "news", paged: true, state: "IL" },
  { outlet: "CommonWealth Beacon", url: "https://commonwealthbeacon.org/feed/", kind: "news", paged: true, state: "MA" },
  { outlet: "Bridge Michigan", url: "https://www.bridgemi.com/rss.xml", kind: "news", state: "MI" },
  { outlet: "MinnPost", url: "https://www.minnpost.com/feed/", kind: "news", paged: true, state: "MN" },
  { outlet: "Mississippi Today", url: "https://mississippitoday.org/feed/", kind: "news", paged: true, state: "MS" },
  { outlet: "The Nevada Independent", url: "https://thenevadaindependent.com/feed", kind: "news", paged: true, state: "NV" },
  { outlet: "New York Focus", url: "https://nysfocus.com/feed", kind: "news", state: "NY" },
  { outlet: "Spotlight PA", url: "https://www.spotlightpa.org/feeds/full.xml", kind: "news", state: "PA" },
  { outlet: "The Texas Tribune", url: "https://feeds.texastribune.org/feeds/main/", kind: "news", state: "TX" },
  { outlet: "VTDigger", url: "https://vtdigger.org/feed/", kind: "news", paged: true, state: "VT" },
  { outlet: "Wisconsin Watch", url: "https://wisconsinwatch.org/feed/", kind: "news", paged: true, state: "WI" },
  { outlet: "WyoFile", url: "https://wyofile.com/feed/", kind: "news", paged: true, state: "WY" },
];

/** Every feed read: those that cover Congress and the country, then those that cover one state. */
export const ALL_FEEDS: Feed[] = [...FEEDS, ...STATE_FEEDS];
export const ALL_OUTLETS = [...new Set(ALL_FEEDS.map((f) => f.outlet))];
/**
 * Whether the state outlets are read. Off until NEWS_STATES=1 is set, so that
 * the reading for state bills can be switched on by itself.
 */
export const STATE_NEWS_ON = process.env.NEWS_STATES === "1";
/** The feeds the daily run reads, and the outlets a page may say are read. */
export const READ_FEEDS: Feed[] = STATE_NEWS_ON ? ALL_FEEDS : FEEDS;
export const READ_OUTLETS = [...new Set(READ_FEEDS.map((f) => f.outlet))];
/** The outlets read for one state's bills. */
export const stateOutlets = (state: string) => [...new Set(STATE_FEEDS.filter((f) => f.state === state).map((f) => f.outlet))];

// ---------------------------------------------------------------------------
// Bills

export interface StateBillForNews {
  id: string;
  state: string;
  /** As the state writes it: "HB 651". */
  identifier: string;
  title: string;
  /** When it was introduced, or failing that when its session opened. */
  introducedDate: Date | null;
  latestActionDate: Date | null;
}

/**
 * Letters before a number that do not mark a measure someone would write
 * about: drafting requests, dockets, nominations, messages from a governor.
 */
const NOT_MEASURES = new Set(["LC", "BR", "BDR", "HD", "SD", "GM", "AM", "SN", "GRP", "SPB", "CER", "PR", "IP"]);
/** A single letter is matched only for these, and only written tightly ("S. 12", "A1234"). */
const SINGLE_LETTERS = new Set(["A", "S", "H"]);
/**
 * Abbreviations never matched, only the words in full. "SR 520" is a state
 * route and "AR-15" a rifle far more often than either is a resolution, and
 * "HR 1" in a story about Washington is a bill in Congress.
 */
const ONLY_IN_FULL = new Set(["HR", "SR", "AR"]);

/** How a measure is written out in words, and the letters it may stand for; the first that the state uses is the one meant. */
const IN_FULL: [words: string, letters: string[]][] = [
  ["House Bill", ["HB", "H", "HF"]],
  ["Senate Bill", ["SB", "S", "SF"]],
  ["Assembly Bill", ["AB", "A"]],
  ["House File", ["HF"]],
  ["Senate File", ["SF"]],
  ["House Study Bill", ["HSB"]],
  ["Senate Study Bill", ["SSB"]],
  ["Legislative Bill", ["LB"]],
  ["Legislative Document", ["LD"]],
  ["Legislative Resolution", ["LR"]],
  ["House Joint Resolution", ["HJR", "HJ"]],
  ["Senate Joint Resolution", ["SJR", "SJ"]],
  ["Assembly Joint Resolution", ["AJR"]],
  ["House Concurrent Resolution", ["HCR", "HC"]],
  ["Senate Concurrent Resolution", ["SCR", "SC"]],
  ["Assembly Concurrent Resolution", ["ACR"]],
  ["House Resolution", ["HR"]],
  ["Senate Resolution", ["SR"]],
  ["Assembly Resolution", ["AR"]],
  ["House Joint Memorial", ["HJM"]],
  ["Senate Joint Memorial", ["SJM"]],
  ["House Memorial", ["HM"]],
  ["Senate Memorial", ["SM"]],
  ["Assembly Constitutional Amendment", ["ACA"]],
  ["Senate Constitutional Amendment", ["SCA"]],
];

/** "HB 651" gives HB and 651; Colorado's "HB 25-1234" gives HB, 1234 and the year 25. Null for anything else. */
export function readIdentifier(identifier: string): { letters: string; year: string | null; number: number } | null {
  const m = /^([A-Z]{1,6}) ?(?:(\d\d)-)?0*(\d{1,6})(?:-\d+)?$/.exec(identifier.trim());
  if (!m || NOT_MEASURES.has(m[1]) || (m[1].length === 1 && !SINGLE_LETTERS.has(m[1]))) return null;
  return { letters: m[1], year: m[2] ?? null, number: Number(m[3]) };
}

interface NamedStateBill {
  bill: StateBillForNews;
  name: string;
  capitals: boolean[];
}

export interface StateIndex {
  state: string;
  /** Bills by letters and number ("HB651"), and for Colorado by year too ("HB25-1234"). */
  byNumber: Map<string, StateBillForNews[]>;
  byName: Map<string, NamedStateBill[]>;
  /** How this state's measures are written, each giving the letters and the number. */
  forms: { letters: string; form: RegExp }[];
  /** Whether the state has measures numbered "HR", which written so in its own press are not bills in Congress. */
  ownHR: boolean;
}

/**
 * The name in a state bill's title, if the title is a name: "Enact the
 * Rental Home Marketplace Guarantees Act" gives the act's name, and "Revise
 * laws relating to elections" gives nothing.
 */
export function titleName(title: string): string | null {
  const name = title
    .trim()
    .replace(/^[HS]\.[BJCR.]*\s?\d+\s+/, "")
    .replace(/^(?:to\s+)?(?:enacts?|enacting|adopts?|adopting|establish(?:es|ing)?|creates?|creating)\s+(?:the\s+)?/i, "");
  return /\bact$/i.test(name) && words(name).length >= 3 ? name : null;
}

/**
 * Everything needed to recognise one state's bills. `taken` says whether a
 * name is also that of a bill in Congress; such a name is left to Congress.
 */
export function buildStateIndex(state: string, bills: StateBillForNews[], taken: (key: string) => boolean = () => false): StateIndex {
  const byNumber = new Map<string, StateBillForNews[]>();
  const byName = new Map<string, NamedStateBill[]>();
  const lettersUsed = new Set<string>();
  const push = (k: string, bill: StateBillForNews) => {
    const list = byNumber.get(k);
    if (list) list.push(bill);
    else byNumber.set(k, [bill]);
  };
  for (const bill of bills) {
    const id = readIdentifier(bill.identifier);
    if (!id) continue;
    lettersUsed.add(id.letters);
    push(`${id.letters}${id.number}`, bill);
    if (id.year) push(`${id.letters}${id.year}-${id.number}`, bill);
    const name = titleName(bill.title);
    const form = name ? nameForm(name, "short") : null;
    if (name && form && !taken(form.key)) {
      const list = byName.get(form.key) ?? [];
      list.push({ bill, name, capitals: form.capitals });
      byName.set(form.key, list);
    }
  }

  const number = String.raw`(?:(\d\d)-)?(\d{1,5})(?![a-z\d])`;
  const forms: StateIndex["forms"] = [];
  for (const letters of lettersUsed) {
    if (ONLY_IN_FULL.has(letters)) continue;
    const source =
      letters.length === 1
        ? // "S. 12", "S.12", "S1234", "S-1234", never "S 12"; not after an initial, so not "U. S. 12".
          String.raw`(?<![A-Za-z.\d'’-])(?<!\b[A-Z]\.\s)${letters}(?:\.\s?(?=\d)|-?(?=\d{3}))${number}`
        : String.raw`(?<![A-Za-z.\d'’-])${[...letters].join(String.raw`\.?\s?`)}\.?\s?${number}`;
    forms.push({ letters, form: new RegExp(source, "g") });
  }
  for (const [phrase, candidates] of IN_FULL) {
    const letters = candidates.find((c) => lettersUsed.has(c));
    if (letters) forms.push({ letters, form: new RegExp(String.raw`\b${phrase.replace(/ /g, String.raw`\s`)}\s(?:No\.\s?)?${number}`, "gi") });
  }
  return { state, byNumber, byName, forms, ownHR: lettersUsed.has("HR") };
}

const DAY = 86_400_000;
/** A bill is still being written about as current for this long after the last thing that happened to it. */
const LIVE_DAYS = 45;
/** With no bill of the number moving, the last one is meant, unless it has lain still longer than this. */
const STALE_DAYS = 400;

/**
 * Which of the bills sharing a number or a name an article of a given date
 * means. One not yet introduced is never meant. Of the rest, the one that was
 * moving then: between its introduction and a few weeks after its latest
 * action. If two sessions' bills were both moving, none. If none was, the
 * latest one, unless it had lain still for over a year.
 */
export function stateBillsMeant<T extends { bill: StateBillForNews }>(sharing: T[], publishedAt: Date): T[] {
  const at = publishedAt.getTime();
  const known = sharing.filter((n) => n.bill.introducedDate && n.bill.introducedDate.getTime() <= at + DAY);
  const rested = (n: T) => (n.bill.latestActionDate ?? n.bill.introducedDate!).getTime();
  const live = known.filter((n) => at <= rested(n) + LIVE_DAYS * DAY);
  if (live.length === 1) return live;
  if (live.length === 2) {
    // The same act filed in each chamber.
    const [a, b] = live.map((n) => readIdentifier(n.bill.identifier)?.letters[0]);
    const sameSession = live[0].bill.id.slice(0, live[0].bill.id.lastIndexOf("-")) === live[1].bill.id.slice(0, live[1].bill.id.lastIndexOf("-"));
    return a && b && a !== b && sameSession ? live : [];
  }
  if (live.length > 2) return [];
  const last = known.sort((x, y) => y.bill.introducedDate!.getTime() - x.bill.introducedDate!.getTime())[0];
  return last && at <= rested(last) + STALE_DAYS * DAY ? [last] : [];
}

/** Words a bill's title shares with almost any article from a capitol, which say nothing about its subject. */
const COMMON = new Set(
  `act acts bill bills law laws relating relates relate concerning regarding providing provide provides provisions provision certain
   state states general public program programs department board commission office fund funds year years code title section
   amend amends amending revise revises revising modify modifies requirements require requires required establish establishes
   create creates authorize authorizes prohibit prohibits make makes making other with that this from into under their such
   county counties city local government legislature legislative senate house assembly committee governor
   ${Object.values(STATE_NAMES).join(" ").toLowerCase()}
   review report reports services service people person persons review time date`.split(/\s+/),
);
/** A word cut to its first five letters, so that "firearm" and "firearms", "insurer" and "insurance" count as one. */
const stem = (w: string) => w.toLowerCase().slice(0, 5);
const subjectStems = (text: string) =>
  new Set(words(text).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !COMMON.has(w.toLowerCase())).map(stem));

/**
 * Whether an article that gives a bill's number is on the bill's subject, as
 * far as its words show: it has to share two words of substance with the
 * bill's title, or the one such word when the title has only one. This is what tells this
 * session's AB 32, on tribal judges, from the climate law of 2006 that
 * California's press still calls AB 32. A title with no words of substance
 * cannot be checked and is let through.
 */
export function onTheSubject(title: string, articleStems: Set<string>): boolean {
  const title_ = subjectStems(title);
  if (title_.size === 0) return true;
  let shared = 0;
  for (const s of title_) if (articleStems.has(s)) shared++;
  return shared >= Math.min(2, title_.size);
}

const blank = (text: string, from: number, to: number) => text.slice(0, from) + " ".repeat(to - from) + text.slice(to);

/**
 * The state bills an article names, read as findMentions reads for Congress:
 * headline, then summary, then text. Also gives the article back with those
 * bill numbers blanked out, so that "S. 12" found to be a bill of the state
 * is not then read as a bill of the Senate in Washington.
 */
export function findStateMentions(article: ArticleToRead, index: StateIndex): { mentions: Mention[]; rest: ArticleToRead } {
  const found = new Map<string, Mention>();
  const rest = { ...article };
  const stems = subjectStems(`${article.headline} ${article.summary} ${article.text}`);
  for (const place of ["headline", "summary", "text"] as Place[]) {
    let passage = article[place];
    if (!passage) continue;
    const here = new Map<string, { by: Mention["by"]; matched: string; times: number; first: number; end: number }>();
    const note = (bill: StateBillForNews, by: Mention["by"], matched: string, at: number, end = 0) => {
      const seen = here.get(bill.id);
      if (!seen) here.set(bill.id, { by, matched, times: 1, first: at, end });
      else if (end === 0 || at >= seen.end) {
        seen.times++;
        seen.end = Math.max(seen.end, end);
      }
    };

    const original = passage;
    for (const { letters, form } of index.forms) {
      // Read from the passage as blanked so far: "House Bill 12" once taken is not read again as "Bill 12" of something else.
      for (const m of [...passage.matchAll(form)]) {
        const sharing = (m[1] && index.byNumber.get(`${letters}${m[1]}-${Number(m[2])}`)) || index.byNumber.get(`${letters}${Number(m[2])}`);
        if (!sharing) continue;
        // A number the state uses is the state's in its own press, whether or not the bill can be told: never one of Congress's.
        passage = blank(passage, m.index, m.index + m[0].length);
        const meant = stateBillsMeant(sharing.map((bill) => ({ bill })), article.publishedAt);
        if (meant.length !== 1 || !onTheSubject(meant[0].bill.title, stems)) continue;
        note(meant[0].bill, "number", meant[0].bill.identifier, words(original.slice(0, m.index)).length);
      }
    }
    rest[place] = index.ownHR ? passage.replace(/\bHR\s?\d+/g, (m) => " ".repeat(m.length)) : passage;

    const tokens = words(original);
    const lower = tokens.map((t) => t.toLowerCase());
    for (let i = 0; i < tokens.length; i++) {
      let k = "";
      for (let len = 1; len <= NAME_MAX_WORDS && i + len <= tokens.length; len++) {
        k = len === 1 ? lower[i] : `${k} ${lower[i + len - 1]}`;
        const named = len >= 3 ? index.byName.get(k) : undefined;
        if (!named) continue;
        for (const n of stateBillsMeant(named, article.publishedAt)) {
          if (n.capitals.some((must, j) => must && tokens[i + j] !== tokens[i + j].toUpperCase())) continue;
          note(n.bill, "name", n.name, i, i + len);
        }
      }
    }
    for (const [id, m] of here) {
      if (!found.has(id)) found.set(id, { billId: id, by: m.by, matched: m.matched, place, weight: weigh(place, m.times, m.first) });
    }
  }
  return { mentions: [...found.values()], rest };
}
