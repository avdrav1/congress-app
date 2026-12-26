import { describe, expect, it } from "vitest";
import { billLabel, castLabel, districtLabel, ordinal, roleLabel, sanitizeSummary, votePage } from "../src/lib/format";
import { decodeDistrict, encodeDistrict } from "../src/lib/location";

describe("sanitizeSummary", () => {
  it("keeps basic formatting and strips attributes", () => {
    expect(sanitizeSummary('<p class="x"><strong>Act</strong></p><ul><li>One</li></ul>')).toBe(
      "<p><strong>Act</strong></p><ul><li>One</li></ul>",
    );
  });

  it("removes scripts, links, images and event handlers", () => {
    const out = sanitizeSummary('<p onclick="x()">Hi <a href="javascript:x">link</a><img src=x onerror=y><script>alert(1)</script></p>');
    expect(out).toBe("<p>Hi linkalert(1)</p>");
  });

  it("escapes stray angle brackets that are not tags", () => {
    expect(sanitizeSummary("a < b and <script src=x")).toBe("a &lt; b and &lt;script src=x");
    expect(sanitizeSummary("<<script>script>")).not.toContain("<script");
  });
});

describe("labels", () => {
  it("writes ordinals and districts", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 37].map(ordinal)).toEqual(
      ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "37th"],
    );
    expect(districtLabel("TX", 37)).toBe("Texas, 37th district");
    expect(districtLabel("WY", 0)).toBe("Wyoming, at large");
  });

  it("names roles without regard to party", () => {
    expect(roleLabel({ chamber: "SENATE", state: "TX" })).toBe("Senator");
    expect(roleLabel({ chamber: "HOUSE", state: "TX" })).toBe("Representative");
    expect(roleLabel({ chamber: "HOUSE", state: "DC" })).toBe("Delegate");
    expect(roleLabel({ chamber: "HOUSE", state: "PR" })).toBe("Resident Commissioner");
  });

  it("puts positions in everyday words", () => {
    expect(castLabel("YEA", "Aye")).toBe("Yes");
    expect(castLabel("NAY", "No")).toBe("No");
    expect(castLabel("NOT_VOTING", "Not Voting")).toBe("Did not vote");
    expect(castLabel("OTHER", "Jeffries")).toBe("Jeffries");
  });

  it("labels bills and links votes to their public pages", () => {
    expect(billLabel("hr", 144)).toBe("H.R. 144");
    expect(billLabel("sjres", 5)).toBe("S.J.Res. 5");
    const at = new Date("2026-02-24T19:18:00Z");
    expect(votePage({ chamber: "HOUSE", sourceUrl: "https://clerk.house.gov/evs/2026/roll074.xml", rollNumber: 74, votedAt: at })).toBe(
      "https://clerk.house.gov/Votes/202674",
    );
    expect(
      votePage({ chamber: "SENATE", sourceUrl: "https://www.senate.gov/x/vote_119_2_00125.xml", rollNumber: 125, votedAt: at }),
    ).toBe("https://www.senate.gov/x/vote_119_2_00125.htm");
  });
});

describe("district cookie", () => {
  it("round-trips and rejects junk", () => {
    expect(decodeDistrict(encodeDistrict({ state: "TX", district: 37 }))).toEqual({ state: "TX", district: 37 });
    expect(decodeDistrict("WY-0")).toEqual({ state: "WY", district: 0 });
    for (const bad of [undefined, "", "tx-37", "TX37", "TX-abc", "<script>", "TX-123"]) {
      expect(decodeDistrict(bad)).toBeNull();
    }
  });
});

describe("reading a bill number", () => {
  it("reads the ways people write one", async () => {
    const { readBillNumber } = await import("../src/lib/format");
    expect(readBillNumber("H.R. 4405")).toEqual({ type: "hr", number: 4405 });
    expect(readBillNumber("hr4405")).toEqual({ type: "hr", number: 4405 });
    expect(readBillNumber(" S 2557 ")).toEqual({ type: "s", number: 2557 });
    expect(readBillNumber("H. Con. Res. 14")).toEqual({ type: "hconres", number: 14 });
    expect(readBillNumber("S.J.Res. 7")).toEqual({ type: "sjres", number: 7 });
  });
  it("leaves words alone", async () => {
    const { readBillNumber } = await import("../src/lib/format");
    expect(readBillNumber("Epstein Files Transparency")).toBeNull();
    expect(readBillNumber("section 230")).toBeNull();
    expect(readBillNumber("hr")).toBeNull();
    expect(readBillNumber("")).toBeNull();
  });
});
