import { describe, expect, it } from "vitest";
import { BROWSER_EVENTS, byKind, countDay, countedPath, EVENTS, fillDays, isBot, pageKind, viewSource } from "../src/lib/traffic";

describe("which pages are counted", () => {
  it("names the kind of page and leaves the record out", () => {
    expect(pageKind("/")).toBe("/");
    expect(pageKind("/bills")).toBe("/bills");
    expect(pageKind("/bills/119-hr-1")).toBe("/bills/[id]");
    expect(pageKind("/bills/119-hr-1/changes")).toBe("/bills/[id]/changes");
    expect(pageKind("/members/C001035")).toBe("/members/[id]");
    expect(pageKind("/members/C001035/money")).toBe("/members/[id]/money");
    expect(pageKind("/members/C001035/works-with/K000383")).toBe("/members/[id]/works-with/[other]");
    expect(pageKind("/votes/119-s-2-293")).toBe("/votes/[id]");
    expect(pageKind("/hearings/CHRG-119shrg65876")).toBe("/hearings/[id]");
    expect(pageKind("/omnibus/119-hr-1/12")).toBe("/omnibus/[id]/[seq]");
    expect(pageKind("/state/oh")).toBe("/state/[state]");
    expect(pageKind("/state/topics/housing")).toBe("/state/topics/[topic]");
    expect(pageKind("/state/bills")).toBe("/state/bills");
    expect(pageKind("/trailer/")).toBe("/trailer");
  });

  it("does not count an address the site has no page for", () => {
    for (const path of ["/nothing", "/bills/not-a-bill", "/members/C001035/secrets", "/bills/119-hr-1/changes/more", "/state/zz", "/admin/traffic", "/api/count", "bills", `/${"a".repeat(200)}`]) {
      expect(pageKind(path), path).toBeNull();
    }
  });

  it("stores the address without what follows a question mark, so a search is never kept", () => {
    expect(countedPath("/bills?q=my+street+address")).toBe("/bills");
    expect(countedPath("/bills/119-hr-1/#votes")).toBe("/bills/119-hr-1");
    expect(countedPath("/")).toBe("/");
    expect(countedPath("/wp-login.php")).toBeNull();
  });
});

describe("where a view came from", () => {
  it("is the other site's host, without www", () => {
    expect(viewSource("https://www.example.com/story?id=4", "suffragia.net")).toBe("example.com");
    expect(viewSource("https://news.example.org/", "suffragia.net")).toBe("news.example.org");
  });

  it("is empty for this site, for no referrer and for nonsense", () => {
    expect(viewSource("https://suffragia.net/bills", "suffragia.net")).toBe("");
    expect(viewSource("http://localhost:3000/", "localhost:3000")).toBe("");
    expect(viewSource("", "suffragia.net")).toBe("");
    expect(viewSource(null, "suffragia.net")).toBe("");
    expect(viewSource("not a url", "suffragia.net")).toBe("");
  });

  it("prefers a name given in the link, when it is a plain name", () => {
    expect(viewSource("https://mail.example.com/", "suffragia.net", "Newsletter")).toBe("newsletter");
    expect(viewSource(null, "suffragia.net", "league-of-voters")).toBe("league-of-voters");
    expect(viewSource("https://example.com/", "suffragia.net", "<script>")).toBe("example.com");
    expect(viewSource(null, "suffragia.net", "x".repeat(200))).toHaveLength(60);
  });
});

describe("crawlers", () => {
  it("are told from browsers by what they call themselves", () => {
    expect(isBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(isBot("curl/8.5.0")).toBe(true);
    expect(isBot("")).toBe(true);
    expect(isBot(null)).toBe(true);
    expect(isBot("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")).toBe(false);
  });
});

describe("events", () => {
  it("lets a browser report only the ones the server cannot see", () => {
    expect(BROWSER_EVENTS).toEqual(["trailer-play"]);
    for (const name of BROWSER_EVENTS) expect(EVENTS[name]).toBeTruthy();
  });
});

describe("adding counts up", () => {
  it("files a moment under its UTC day", () => {
    expect(countDay(new Date("2027-01-01T23:59:59Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(countDay(new Date("2027-01-02T00:00:00Z")).toISOString()).toBe("2027-01-02T00:00:00.000Z");
  });

  it("adds views up by kind of page, the most viewed first", () => {
    const kinds = byKind([
      { path: "/bills/119-hr-1", count: 4 },
      { path: "/bills/119-hr-2", count: 3 },
      { path: "/", count: 5 },
      { path: "/gone", count: 1 },
    ]);
    expect(kinds).toEqual([
      { kind: "/bills/[id]", count: 7 },
      { kind: "/", count: 5 },
      { kind: "other", count: 1 },
    ]);
  });

  it("gives every day of the span, with nothing for a day without views", () => {
    const days = fillDays([{ day: new Date("2026-12-31T00:00:00Z"), count: 9 }], new Date("2027-01-01T15:00:00Z"), 3);
    expect(days.map((d) => [d.day.toISOString().slice(0, 10), d.count])).toEqual([["2026-12-30", 0], ["2026-12-31", 9], ["2027-01-01", 0]]);
  });
});
