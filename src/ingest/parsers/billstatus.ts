import { billId } from "../../lib/congress";
import { dateOnly, dateTime } from "../../lib/time";
import { int, items, text, xmlParser } from "./xml";

type Node = Record<string, unknown>;
type ChamberName = "HOUSE" | "SENATE";

export interface ParsedBill {
  id: string;
  congress: number;
  type: string;
  number: number;
  title: string;
  /** Short titles of the whole bill at any stage, as printed ("Laken Riley Act"). Not those of a part of it. */
  shortTitles: string[];
  /** Names the Library of Congress records the bill as known by. */
  popularTitles: string[];
  originChamber: ChamberName | null;
  introducedDate: Date | null;
  sponsorId: string | null;
  policyArea: string | null;
  subjects: string[];
  latestActionDate: Date | null;
  latestActionText: string | null;
  lawNumber: string | null;
  lawType: string | null;
  summaryHtml: string | null;
  summaryStage: string | null;
  summaryDate: Date | null;
  sourceUrl: string;
  sourceUpdatedAt: Date | null;
  committees: { systemCode: string; name: string; chamber: string | null; type: string | null }[];
  actions: {
    seq: number;
    actionDate: Date;
    text: string;
    type: string | null;
    actionCode: string | null;
    sourceSystem: string | null;
  }[];
  cosponsors: { memberId: string; sponsorshipDate: Date | null; isOriginal: boolean; withdrawnDate: Date | null }[];
  versions: { type: string; date: Date | null; url: string | null }[];
  amendments: {
    id: string;
    type: string;
    number: number;
    chamber: ChamberName | null;
    sponsorId: string | null;
    purpose: string | null;
    description: string | null;
    submittedDate: Date | null;
    latestActionDate: Date | null;
    latestActionText: string | null;
  }[];
}

const parser = xmlParser(["item", "summary", "amendment"]);

function chamber(value: string | null): ChamberName | null {
  if (!value) return null;
  const v = value.toLowerCase();
  if (v.startsWith("house") || v === "h") return "HOUSE";
  if (v.startsWith("senate") || v === "s") return "SENATE";
  return null;
}

/** Picks the most useful link for a text version: XML first, then HTML, then whatever is there. */
function bestUrl(formats: unknown): string | null {
  const urls = items<Node>(formats)
    .map((f) => text(f.url))
    .filter((u): u is string => !!u);
  return urls.find((u) => u.endsWith(".xml")) ?? urls.find((u) => /\.html?$/.test(u)) ?? urls[0] ?? null;
}

/** Parses one GovInfo BILLSTATUS XML document. Throws if it is not a bill status file. */
export function parseBillStatus(xml: string): ParsedBill {
  const doc = parser.parse(xml) as Node;
  const bill = (doc.billStatus as Node | undefined)?.bill as Node | undefined;
  if (!bill) throw new Error("Not a BILLSTATUS document: no <billStatus><bill>");

  const congress = int(bill.congress);
  const type = text(bill.type)?.toLowerCase();
  const number = int(bill.number);
  if (congress == null || !type || number == null) {
    throw new Error("BILLSTATUS document is missing congress, type or number");
  }
  const id = billId(congress, type, number);

  const sponsor = items<Node>(bill.sponsors)[0];
  const latestAction = bill.latestAction as Node | undefined;
  const law = items<Node>(bill.laws)[0];

  // The summary for the latest stage of the bill is the one readers want.
  const summaries = items<Node>(bill.summaries, "summary")
    .map((s) => ({
      html: text(s.text),
      stage: text(s.actionDesc),
      date: dateOnly(text(s.actionDate)),
      updated: dateTime(text(s.updateDate)),
    }))
    .filter((s) => s.html)
    .sort(
      (a, b) =>
        (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0) ||
        (b.updated?.getTime() ?? 0) - (a.updated?.getTime() ?? 0),
    );
  const summary = summaries[0];

  const subjects = items<Node>((bill.subjects as Node | undefined)?.legislativeSubjects)
    .map((s) => text(s.name))
    .filter((s): s is string => !!s);

  const committees = new Map<string, ParsedBill["committees"][number]>();
  for (const c of items<Node>(bill.committees)) {
    const systemCode = text(c.systemCode);
    const name = text(c.name);
    if (systemCode && name) {
      committees.set(systemCode, { systemCode, name, chamber: text(c.chamber), type: text(c.type) });
    }
  }

  const actions: ParsedBill["actions"] = [];
  items<Node>(bill.actions).forEach((a, seq) => {
    const actionDate = dateOnly(text(a.actionDate));
    const body = text(a.text);
    if (!actionDate || !body) return;
    actions.push({
      seq,
      actionDate,
      text: body,
      type: text(a.type),
      actionCode: text(a.actionCode),
      sourceSystem: text((a.sourceSystem as Node | undefined)?.name),
    });
  });

  // A member can appear twice (withdrew, then signed on again); the last entry wins.
  const cosponsors = new Map<string, ParsedBill["cosponsors"][number]>();
  for (const c of items<Node>(bill.cosponsors)) {
    const memberId = text(c.bioguideId);
    if (!memberId) continue;
    cosponsors.set(memberId, {
      memberId,
      sponsorshipDate: dateOnly(text(c.sponsorshipDate)),
      isOriginal: text(c.isOriginalCosponsor)?.toLowerCase() === "true",
      withdrawnDate: dateOnly(text(c.sponsorshipWithdrawnDate)),
    });
  }

  const versions: ParsedBill["versions"] = [];
  for (const v of items<Node>(bill.textVersions)) {
    const vType = text(v.type);
    if (!vType) continue;
    versions.push({ type: vType, date: dateTime(text(v.date)), url: bestUrl(v.formats) });
  }

  const amendments = new Map<string, ParsedBill["amendments"][number]>();
  const amendmentNodes = [...items<Node>(bill.amendments, "amendment"), ...items<Node>(bill.amendments)];
  for (const a of amendmentNodes) {
    const aType = text(a.type)?.toLowerCase();
    const aNumber = int(a.number);
    const aCongress = int(a.congress) ?? congress;
    if (!aType || aNumber == null) continue;
    const aLatest = a.latestAction as Node | undefined;
    const aId = `${aCongress}-${aType}-${aNumber}`;
    amendments.set(aId, {
      id: aId,
      type: aType,
      number: aNumber,
      chamber: chamber(text(a.chamber)),
      sponsorId: text(items<Node>(a.sponsors)[0]?.bioguideId),
      purpose: text(a.purpose),
      description: text(a.description),
      submittedDate: dateOnly(text(a.submittedDate)),
      latestActionDate: dateOnly(text(aLatest?.actionDate)),
      latestActionText: text(aLatest?.text),
    });
  }

  // A title can be printed at several stages; each is kept once. A short title of one part of a
  // bill is left out, since an article naming the part is not about the whole bill.
  const shortTitles = new Set<string>();
  const popularTitles = new Set<string>();
  for (const t of items<Node>(bill.titles)) {
    const kind = text(t.titleType) ?? "";
    const name = text(t.title);
    if (!name) continue;
    if (/^Popular Title/i.test(kind)) popularTitles.add(name);
    else if (/^Short Title/i.test(kind) && !/portions? of this bill/i.test(kind)) shortTitles.add(name);
  }

  return {
    id,
    congress,
    type,
    number,
    title: text(bill.title) ?? `${type.toUpperCase()} ${number}`,
    shortTitles: [...shortTitles],
    popularTitles: [...popularTitles],
    originChamber: chamber(text(bill.originChamber)),
    introducedDate: dateOnly(text(bill.introducedDate)),
    sponsorId: text(sponsor?.bioguideId),
    policyArea: text((bill.policyArea as Node | undefined)?.name),
    subjects,
    latestActionDate: dateOnly(text(latestAction?.actionDate)),
    latestActionText: text(latestAction?.text),
    lawNumber: text(law?.number),
    lawType: text(law?.type),
    summaryHtml: summary?.html ?? null,
    summaryStage: summary?.stage ?? null,
    summaryDate: summary?.date ?? null,
    sourceUrl:
      text(bill.legislationUrl) ?? `https://www.congress.gov/bill/${congress}th-congress/${type}/${number}`,
    sourceUpdatedAt: dateTime(text(bill.updateDate)),
    committees: [...committees.values()],
    actions,
    cosponsors: [...cosponsors.values()],
    versions,
    amendments: [...amendments.values()],
  };
}
