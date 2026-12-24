import type { Metadata } from "next";
import { addressed } from "@/lib/site";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { billLabel, formatDay, formatMoment, ordinal } from "@/lib/format";
import { getBill, getComparableVersions, getRedline } from "@/lib/queries";
import { amendmentUrl, type Row } from "@/lib/redline";

const validId = (id: string) => /^\d{1,3}-[a-z]{1,7}-\d{1,5}$/.test(id);

export async function generateMetadata({ params }: PageProps<"/bills/[id]/changes">): Promise<Metadata> {
  const { id } = await params;
  const bill = validId(id) ? await getBill(id) : null;
  return {
    title: bill ? `What changed in ${billLabel(bill.type, bill.number)}` : "Bill not found",
    description: bill ? `The wording of ${bill.title}, compared between two of its published versions.` : undefined,
    // Every pair of versions is the same page with a different choice made.
    ...addressed(`/bills/${id}/changes`),
  };
}

export default function ChangesPage(props: PageProps<"/bills/[id]/changes">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Changes {...props} />
    </Suspense>
  );
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const MARK = { add: "Added", del: "Removed", change: "Reworded", same: "" } as const;

function RedlineRow({ row }: { row: Row }) {
  if (row.kind === "gap") {
    return <li className="redline__gap label">{count(row.count, "unchanged provision")} not shown</li>;
  }
  return (
    <li className={`redline__row redline__row--${row.kind}`} style={{ "--d": row.depth } as React.CSSProperties}>
      <span className="redline__mark label">{MARK[row.kind]}</span>
      <span className="redline__text">
        {row.kind === "add" ? (
          <ins>{row.text}</ins>
        ) : row.kind === "del" ? (
          <del>{row.text}</del>
        ) : row.kind === "change" ? (
          row.parts.map((p, i) =>
            p.op === 1 ? <ins key={i}>{p.text}</ins> : p.op === -1 ? <del key={i}>{p.text}</del> : <span key={i}>{p.text}</span>,
          )
        ) : (
          row.text
        )}
      </span>
    </li>
  );
}

async function Changes({ params, searchParams }: PageProps<"/bills/[id]/changes">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!validId(id)) notFound();
  const bill = await getBill(id);
  if (!bill) notFound();
  const label = billLabel(bill.type, bill.number);
  const versions = await getComparableVersions(bill.id);

  const head = (
    <div className="head">
      <h1>What changed between versions</h1>
      <p className="lead">
        <Link href={`/bills/${bill.id}`}>{bill.title}</Link>
        <br />
        <span className="meta">
          {label}, {ordinal(bill.congressNumber)} Congress
        </span>
      </p>
    </div>
  );

  if (versions.length < 2) {
    return (
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          {head}
          <p className="note">
            {bill.versions.length < 2
              ? "Only one version of this bill has been published, so there is nothing to compare yet."
              : "The text of this bill's versions has not been loaded yet, so they cannot be compared here."}{" "}
            <a href={`${bill.sourceUrl}/text`}>Read the text on Congress.gov</a>
          </p>
        </div>
      </section>
    );
  }

  // Anything that does not name two different stored versions falls back to first against last.
  const pick = (value: unknown) => versions.findIndex((v) => v.code === value);
  let a = pick(query.from);
  let b = pick(query.to);
  if (a < 0 || b < 0 || a === b) {
    a = 0;
    b = versions.length - 1;
  }
  if (a > b) [a, b] = [b, a];
  const result = await getRedline(bill.id, versions[a].code, versions[b].code);
  if (!result) notFound();
  const { from, to, diff, amendments } = result;
  const option = (v: (typeof versions)[number]) => `${v.versionType}${v.date ? `, ${formatMoment(v.date)}` : ""}`;
  const partial = [from, to].filter((v) => v.code === "eas" || v.code === "eah");

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          {head}
          <Form action={`/bills/${bill.id}/changes`} className="compare">
            <div className="field">
              <label htmlFor="from">Earlier version</label>
              <select id="from" name="from" defaultValue={from.code}>
                {versions.map((v) => (
                  <option key={v.code} value={v.code}>
                    {option(v)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="to">Later version</label>
              <select id="to" name="to" defaultValue={to.code}>
                {versions.map((v) => (
                  <option key={v.code} value={v.code}>
                    {option(v)}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn btn--primary">
              Compare
            </button>
          </Form>
          {diff && (
            <dl className="facts source">
              <div>
                <dt>Added</dt>
                <dd>{diff.added.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt>Removed</dt>
                <dd>{diff.removed.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt>Reworded</dt>
                <dd>{diff.changed.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt>Unchanged</dt>
                <dd>{diff.unchanged.toLocaleString("en-US")}</dd>
              </div>
            </dl>
          )}
          <p className="source meta">
            Counted in provisions: the numbered and lettered pieces a bill is made of. A change in capital letters or
            punctuation alone is not counted. Compared from the published text of <a href={from.url}>{from.versionType}</a> and{" "}
            <a href={to.url}>{to.versionType}</a>.
          </p>
          {amendments.length === 0 && (
            <p className="note">
              The record shows no amendment agreed to on the floor between these two versions. Changes made in committee are not
              recorded as amendments.
            </p>
          )}
          {partial.map((v) => (
            <p className="note" key={v.code}>
              “{v.versionType}” is the text of one chamber&rsquo;s amendment to the bill. It can replace the whole bill or only
              part of it, so a comparison with it can show more removed than was really taken out.
            </p>
          ))}
        </div>
      </section>

      {amendments.length > 0 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>Amendments agreed to in between</h2>
              <p className="lead">
                The record does not say which words each one changed. Changes made in committee are not recorded as amendments.
              </p>
            </div>
            <ul className="rows">
              {amendments.map((am) => {
                const url = amendmentUrl(am);
                const name = `${am.chamber === "SENATE" ? "Senate" : am.chamber === "HOUSE" ? "House" : ""} amendment ${am.number}`.trim();
                return (
                  <li key={am.id}>
                    <span className="rows__title">
                      {url ? <a href={url}>{name}</a> : name}
                      <span className="rows__gist">{am.purpose ?? am.description ?? "The record gives no description."}</span>
                    </span>
                    <span className="rows__fact label">
                      {am.sponsor ? <Link href={`/members/${am.sponsor.bioguideId}`}>{am.sponsor.fullName}</Link> : "Sponsor not recorded"}
                    </span>
                    <time className="rows__when meta">{formatDay(am.latestActionDate)}</time>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}

      <section className="section section--wide">
        <div className="container opens">
          <div className="head">
            <h2>The changes</h2>
            <p className="lead">
              <ins>Words that were added</ins> and <del>words that were removed</del>, in the order they appear in the bill.
            </p>
          </div>
          {!diff ? (
            <p className="note">
              These two versions differ too much to line up provision by provision. Read <a href={from.url}>{from.versionType}</a>{" "}
              and <a href={to.url}>{to.versionType}</a> side by side instead.
            </p>
          ) : diff.added + diff.removed + diff.changed === 0 ? (
            <p className="note">The wording of these two versions is the same.</p>
          ) : (
            <>
              <ol className="redline">
                {diff.rows.map((row, i) => (
                  <RedlineRow key={i} row={row} />
                ))}
              </ol>
              {diff.truncated && (
                <p className="source note">
                  This comparison is too long to show in full, so it stops here. The counts above cover the whole bill. The
                  complete text of <a href={from.url}>{from.versionType}</a> and <a href={to.url}>{to.versionType}</a> is on
                  GovInfo.
                </p>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}
