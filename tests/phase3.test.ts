import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fecDate, parseFecCommittees, parseFecContributions, parseFecTotals } from "../src/ingest/parsers/fec";
import { billMentions, parseLobbyingPage } from "../src/ingest/parsers/lobbying";
import { isElectronic, parseFdIndex, parsePtrText } from "../src/ingest/parsers/ptr";
import { actionNamesCommittee, amountRange, buildTimeline, countNear, giverKind, tradeKind } from "../src/lib/money";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("FEC bulk files", () => {
  it("reads dates written month first", () => {
    expect(fecDate("06232025")).toEqual(day("2025-06-23"));
    expect(fecDate("02/13/2026")).toEqual(day("2026-02-13"));
    expect(fecDate("13012025")).toBeNull();
    expect(fecDate("")).toBeNull();
  });

  it("reads committees", () => {
    const [c] = parseFecCommittees("C00000059|HALLMARK CARDS, INC. PAC (HALLPAC)|KLEIN, CASSIE MS.|2501 MCGEE, MD853||KANSAS CITY|MO|64108|B|Q|UNK|M|C|HALLMARK CARDS, INC.|\n");
    expect(c).toEqual({ id: "C00000059", name: "HALLMARK CARDS, INC. PAC (HALLPAC)", designation: "B", type: "Q", orgType: "C", connectedOrg: "HALLMARK CARDS, INC." });
  });

  it("keeps direct contributions and drops independent spending and memo lines", () => {
    const line = (type: string, memo: string, id: string) =>
      `C00345173|A|M4|P2026|202505059759032226|${type}|CCM|CELESTE FOR CONGRESS|CEDAR CITY|UT|84721|||03032025|2500|C00842765|H4UT02296|SB23.4504|1891061|${memo}||${id}`;
    const rows = parseFecContributions([line("24K", "", "1"), line("24E", "", "2"), line("24K", "X", "3"), line("24Z", "", "4")].join("\n"));
    expect(rows.map((r) => String(r.id))).toEqual(["1", "4"]);
    expect(rows[0]).toMatchObject({ committeeId: "C00345173", candidateId: "H4UT02296", amount: 2500, inKind: false, date: day("2025-03-03") });
    expect(rows[1].inKind).toBe(true);
  });

  it("reads campaign totals", () => {
    const [t] = parseFecTotals("H2AK01158|PELTOLA, MARY|C|1|DEM|152304.86|0|232791.29|0|83969.49|3483.06|0|0|0|0|0|0|63252.17|AK|00||||||13500|0|02/13/2026|18521.85|0\n");
    expect(t).toEqual({
      candidateId: "H2AK01158", receipts: 152305, fromCandidate: 0, fromIndividuals: 63252, fromCommittees: 13500, fromParty: 0, coverageEnd: day("2026-02-13"),
    });
  });
});

describe("House trade reports", () => {
  it("reads the Clerk's index", () => {
    const rows = parseFdIndex(
      "<FinancialDisclosure><Member><Prefix /><Last>Allen</Last><First>Richard W.</First><Suffix /><FilingType>P</FilingType><StateDst>GA12</StateDst><Year>2026</Year><FilingDate>1/15/2026</FilingDate><DocID>20033751</DocID></Member></FinancialDisclosure>",
    );
    expect(rows).toEqual([{ docId: "20033751", last: "Allen", first: "Richard W.", filingType: "P", state: "GA", district: 12, filedDate: day("2026-01-15") }]);
    expect(isElectronic("20033751")).toBe(true);
    expect(isElectronic("8220747")).toBe(false);
  });

  it("reads every transaction in a report", () => {
    const trades = parsePtrText(readFileSync(path.join(__dirname, "fixtures/ptr-20034327.txt"), "utf8"));
    expect(trades).toHaveLength(8);
    expect(trades[0]).toMatchObject({ owner: null, asset: "Amcor plc Ordinary Shares (AMCR)", ticker: "AMCR", assetType: "ST", kind: "P", partial: false, amountLow: 1001, amountHigh: 15000 });
    expect(trades[0].tradeDate).toEqual(day("2026-03-31"));
    expect(trades[1]).toMatchObject({ ticker: "CB", kind: "S", partial: true, amountLow: 15001, amountHigh: 50000 });
  });

  it("reads wrapped names, open-ended ranges and exact sums", () => {
    const text = [
      "     SP          U.S. Treasury Note due 2/28/2029           P                 12/15/2025 12/16/2025            Spouse/DC Over",
      "                 [GS]                                                                                          $1,000,000",
      "                 F      S      : New",
      "                 D           : A note that mentions $5,000",
      "     JT          Ferguson Enterprises Inc. Common           S (partial)       12/12/2025 01/06/2026             $15,001 -",
      "                 Stock (FERG) [ST]                                                                              $50,000",
      "                 Kyndryl Holdings, Inc. Common Stock (KD)   S                 01/02/2026 01/06/2026             $224.00",
    ].join("\n");
    const trades = parsePtrText(text);
    expect(trades.map((t) => [t.owner, t.asset, t.assetType, t.amountLow, t.amountHigh])).toEqual([
      ["SP", "U.S. Treasury Note due 2/28/2029", "GS", 1000000, null],
      ["JT", "Ferguson Enterprises Inc. Common Stock (FERG)", "ST", 15001, 50000],
      [null, "Kyndryl Holdings, Inc. Common Stock (KD)", null, 224, 224],
    ]);
    expect(trades[1].partial).toBe(true);
  });
});

describe("lobbying reports", () => {
  it("finds bill numbers however they are written", () => {
    const refs = billMentions("H.R. 1234, HR5; S. 12 and S.345 (the Example Act); H.J.Res. 7; S. Con. Res. 3; H. Res. 99; H.R.1234 again");
    expect(refs.map((r) => `${r.type}-${r.number}`)).toEqual(["hr-1234", "hr-5", "s-12", "s-345", "hjres-7", "sconres-3", "hres-99"]);
  });

  it("does not take other numbers for bills", () => {
    expect(billMentions("U.S. 301 corridor; items 5 and 6; FY2026 appropriations; Section 232; P.L. 119-21; S. 1,000 jobs")).toEqual([]);
    expect(billMentions(null)).toEqual([]);
  });

  it("reads a page of filings", () => {
    const page = {
      next: "https://lda.gov/api/v1/filings/?page=2",
      results: [
        {
          filing_uuid: "a934e791", filing_year: 2026, filing_period: "third_quarter", filing_document_url: "https://lda.gov/filings/public/filing/a934e791/print/",
          income: "50000.00", expenses: null, dt_posted: "2026-10-01T15:01:39-04:00", registrant: { name: "EXAMPLE FIRM" }, client: { name: "EXAMPLE CLIENT" },
          lobbying_activities: [{ description: "H.R. 1 implementation" }, { description: "S. 2 and general issues" }],
        },
        { filing_uuid: "b", filing_year: 2026, filing_period: "mid_year", dt_posted: "2026-10-01T15:01:39-04:00" },
      ],
    };
    const { reports, more } = parseLobbyingPage(JSON.stringify(page));
    expect(more).toBe(true);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ id: "a934e791", year: 2026, quarter: 3, client: "EXAMPLE CLIENT", registrant: "EXAMPLE FIRM", amount: 50000 });
    expect(reports[0].mentions).toEqual([{ type: "hr", number: 1 }, { type: "s", number: 2 }]);
  });
});

describe("money and timing", () => {
  it("sorts committees into kinds from what they told the FEC", () => {
    expect(giverKind({ type: "Q", designation: "B", orgType: "C" })).toBe("company");
    expect(giverKind({ type: "Q", designation: "B", orgType: "L" })).toBe("labor");
    expect(giverKind({ type: "Q", designation: "D", orgType: null })).toBe("leadership");
    expect(giverKind({ type: "Y", designation: "U", orgType: null })).toBe("party");
    expect(giverKind({ type: "H", designation: "P", orgType: null })).toBe("candidate");
    expect(giverKind({ type: "Q", designation: "U", orgType: null })).toBe("other");
  });

  it("writes value ranges the way they were reported", () => {
    expect(amountRange(1001, 15000)).toBe("$1,001 to $15,000");
    expect(amountRange(1000000, null)).toBe("Over $1,000,000");
    expect(amountRange(224, 224)).toBe("$224");
    expect(tradeKind("S", true)).toBe("Sale of part");
    expect(tradeKind("P", false)).toBe("Purchase");
  });

  it("puts each record in its month", () => {
    const months = buildTimeline({
      start: day("2025-01-03"),
      end: day("2025-05-10"),
      contributions: [{ date: day("2025-01-31"), amount: 1000 }, { date: day("2025-01-05"), amount: -200 }, { date: day("2025-04-01"), amount: 5000 }, { date: day("2024-12-31"), amount: 9 }],
      votes: { "2025-02": 40 },
      introduced: [day("2025-03-01"), day("2025-03-31")],
      reported: [day("2025-05-01")],
      trades: [day("2025-02-14")],
      lobbying: { "2025-1": 3 },
    });
    expect(months.map((m) => m.key)).toEqual(["2025-01", "2025-02", "2025-03", "2025-04", "2025-05"]);
    expect(months[0]).toMatchObject({ given: 800, gifts: 2, quarter: 1, lobbying: 3 });
    expect(months[1]).toMatchObject({ votes: 40, trades: 1 });
    expect(months[2].introduced).toBe(2);
    expect(months[3]).toMatchObject({ given: 5000, quarter: 2, lobbying: null });
    expect(months[4].reported).toBe(1);
  });

  it("tells which committee an action names", () => {
    expect(actionNamesCommittee("Reported (Amended) by the Committee on Education and Workforce. H. Rept. 119-84.", "Education and the Workforce Committee")).toBe(true);
    expect(actionNamesCommittee("Reported by the Committee on Agriculture. H. Rept. 119-1.", "Education and the Workforce Committee")).toBe(false);
    expect(actionNamesCommittee("Committee on the Judiciary. Reported by Senator Grassley without amendment.", "Judiciary Committee")).toBe(true);
  });

  it("counts events within a window either side of a day", () => {
    const events = [day("2025-03-02"), day("2025-03-31"), day("2025-05-01")];
    expect(countNear(day("2025-03-15"), events, 30)).toBe(2);
    expect(countNear(day("2025-04-01"), events, 30)).toBe(3);
  });
});
