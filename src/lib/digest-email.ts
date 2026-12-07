import type { Digest } from "./digest";
import { weekKey } from "./digest";
import { appUrl, unsubscribeHeaders, type Mail } from "./email";
import { billLabel, castLabel, districtLabel, formatDay, formatMoment } from "./format";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function weekLabel(d: { weekStart: Date; weekEnd: Date }): string {
  return `${formatDay(d.weekStart)} to ${formatDay(d.weekEnd)}`;
}

interface Section {
  heading: string;
  /** Each item is a title, an optional link for it, and a line of detail. */
  items: { title: string; href?: string; detail: string }[];
}

function sections(d: Digest, headlines: Record<string, string>): Section[] {
  const bill = (b: { id: string; type: string; number: number; title: string }, detail: string) => ({
    title: b.title,
    href: appUrl(`/bills/${b.id}`),
    detail: [billLabel(b.type, b.number), detail, headlines[b.id]].filter(Boolean).join(". "),
  });
  const out: Section[] = [];
  if (d.votes.length) {
    out.push({
      heading: d.members.length ? "How your members voted" : "Votes in Congress",
      items: d.votes.map((v) => {
        const casts = d.members
          .map((m) => {
            const p = v.positions.find((x) => x.memberId === m.bioguideId);
            return p ? `${m.fullName}: ${castLabel(p.cast, p.rawCast)}` : null;
          })
          .filter(Boolean);
        const about = v.bill ? `${billLabel(v.bill.type, v.bill.number)}, ${v.bill.title}` : (v.description ?? v.measureRef ?? "");
        return {
          title: v.question,
          href: v.bill ? appUrl(`/bills/${v.bill.id}`) : undefined,
          detail: [
            `${v.chamber === "HOUSE" ? "House" : "Senate"}, ${formatMoment(v.votedAt)}`,
            about,
            `${v.result}, ${v.yeas} to ${v.nays}`,
            casts.join("; "),
          ]
            .filter(Boolean)
            .map((part) => part.replace(/\.$/, ""))
            .join(". "),
        };
      }),
    });
  }
  if (d.laws.length) {
    out.push({ heading: "Became law", items: d.laws.map((b) => bill(b, `${b.lawType ?? "Public Law"} ${b.lawNumber ?? ""}`.trim())) });
  }
  if (d.moved.length) {
    out.push({ heading: "Bills that moved", items: d.moved.map((b) => bill(b, `${b.step}, ${formatDay(b.when)}`)) });
  }
  if (d.sponsored.length) {
    out.push({
      heading: "Introduced by your members",
      items: d.sponsored.map((b) => bill(b, d.members.find((m) => m.bioguideId === b.sponsorId)?.fullName ?? "")),
    });
  }
  return out;
}

/** The weekly digest as an email for one subscriber. */
export function digestMail(
  to: { email: string; token: string; state: string; district: number },
  d: Digest,
  headlines: Record<string, string> = {},
): Mail {
  const place = districtLabel(to.state, to.district);
  const web = appUrl(`/digest?week=${weekKey(d.weekStart)}`);
  const unsubscribe = appUrl(`/unsubscribe?token=${to.token}`);
  const parts = sections(d, headlines);
  const intro = `Congress, ${weekLabel(d)}, for ${place}.`;
  const quiet = "Neither chamber held a roll call this week and no bill we track moved.";

  const text = [
    intro,
    "",
    ...(parts.length ? [] : [quiet, ""]),
    ...parts.flatMap((s) => [
      s.heading.toUpperCase(),
      "",
      ...s.items.flatMap((i) => [i.title, `  ${i.detail}`, ...(i.href ? [`  ${i.href}`] : []), ""]),
    ]),
    `Read this on the web: ${web}`,
    `Stop these emails: ${unsubscribe}`,
  ].join("\n");

  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f7f5f0;color:#1c1b22;font:16px/1.5 Georgia,serif">
<div style="max-width:640px;margin:0 auto">
<p style="font:800 22px/1.1 Arial,sans-serif;margin:0 0 8px">Your Congress</p>
<p style="margin:0 0 24px;border-bottom:4px solid #1c1b22;padding-bottom:16px">${esc(intro)}</p>
${parts.length ? "" : `<p>${esc(quiet)}</p>`}
${parts
  .map(
    (s) => `<h2 style="font:800 20px/1.2 Arial,sans-serif;margin:32px 0 8px">${esc(s.heading)}</h2>
${s.items
  .map(
    (i) => `<p style="margin:0;padding:12px 0;border-top:1px solid #d5d1c8"><strong style="font-family:Arial,sans-serif">${
      i.href ? `<a href="${esc(i.href)}" style="color:#1c1b22">${esc(i.title)}</a>` : esc(i.title)
    }</strong><br><span style="color:#45434c">${esc(i.detail)}</span></p>`,
  )
  .join("\n")}`,
  )
  .join("\n")}
<p style="margin:32px 0 0;border-top:4px solid #1c1b22;padding-top:16px;font:14px/1.5 Arial,sans-serif;color:#6b665c">
<a href="${esc(web)}" style="color:#1c1b22">Read this on the web</a>. Every line comes from the official record of Congress.<br>
You are receiving this because you asked for the weekly digest for ${esc(place)}. <a href="${esc(unsubscribe)}" style="color:#1c1b22">Stop these emails</a>.</p>
</div></body></html>`;

  return { to: to.email, subject: `Your Congress this week: ${weekLabel(d)}`, text, html, headers: unsubscribeHeaders(to.token) };
}
