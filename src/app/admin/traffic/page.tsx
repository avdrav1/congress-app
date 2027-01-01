import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { formatDay } from "@/lib/format";
import { getTraffic } from "@/lib/traffic-db";

export const metadata: Metadata = { title: "Traffic", robots: { index: false, follow: false } };

const number = (n: number) => n.toLocaleString("en-US");

/** How much the site is read. `src/proxy.ts` asks for the admin password before this is served. */
export default function AdminTrafficPage() {
  return (
    <section className="section section--first">
      <div className="container">
        <div className="head">
          <h1>Traffic</h1>
          <p className="lead">
            Pages opened in the last 30 days, counted without cookies. These are views, not visitors: nothing ties two views to one
            person. Days are in UTC.
          </p>
        </div>
        <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
          <Counts />
        </Suspense>
      </div>
    </section>
  );
}

/** A count with a bar as long as its share of the largest count in the table. */
function Bar({ count, most }: { count: number; most: number }) {
  return (
    <span className="traffic__bar" aria-hidden="true">
      <span style={{ width: `${most > 0 ? (count / most) * 100 : 0}%` }} />
    </span>
  );
}

function Table<T>({ caption, head, rows, name, count }: { caption: string; head: string; rows: T[]; name: (row: T) => React.ReactNode; count: (row: T) => number }) {
  const most = Math.max(0, ...rows.map(count));
  return (
    <div className="traffic__table">
      <h2 className="traffic__caption">{caption}</h2>
      {rows.length === 0 ? (
        <p className="note">Nothing counted yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">{head}</th>
              <th scope="col" className="figure">
                Views
              </th>
              <th scope="col" aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <td>{name(row)}</td>
                <td className="figure">{number(count(row))}</td>
                <td className="traffic__cell">
                  <Bar count={count(row)} most={most} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

async function Counts() {
  await connection();
  const now = new Date();
  const { days, total, kinds, pages, sources, events } = await getTraffic(now);
  const week = days.slice(-7).reduce((n, d) => n + d.count, 0);
  const most = Math.max(0, ...days.map((d) => d.count));
  const today = days[days.length - 1];

  return (
    <>
      <dl className="facts">
        <div>
          <dt>Views, last 30 days</dt>
          <dd>{number(total)}</dd>
        </div>
        <div>
          <dt>Views, last 7 days</dt>
          <dd>{number(week)}</dd>
        </div>
        <div>
          <dt>Views today so far</dt>
          <dd>{number(today.count)}</dd>
        </div>
        <div>
          <dt>Districts looked up, 30 days</dt>
          <dd>{number(events.find((e) => e.name === "lookup")?.count ?? 0)}</dd>
        </div>
      </dl>

      <div className="traffic__table">
        <h2 className="traffic__caption">Day by day</h2>
        <ol className="traffic__days" aria-label="Views on each of the last 30 days, oldest first">
          {days.map((d) => (
            <li key={d.day.toISOString()} title={`${formatDay(d.day)}: ${number(d.count)} views`}>
              <span style={{ height: `${most > 0 ? Math.max(d.count > 0 ? 2 : 0, (d.count / most) * 100) : 0}%` }} />
              <span className="visually-hidden">
                {formatDay(d.day)}: {number(d.count)}
              </span>
            </li>
          ))}
        </ol>
        <p className="meta traffic__span">
          <span>{formatDay(days[0].day)}</span>
          <span>most in a day: {number(most)}</span>
          <span>{formatDay(today.day)}</span>
        </p>
      </div>

      <div className="traffic__table">
        <h2 className="traffic__caption">What visitors did</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col" className="figure">
                Last 7 days
              </th>
              <th scope="col" className="figure">
                Last 30 days
              </th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.name}>
                <td>{e.label}</td>
                <td className="figure">{number(e.week)}</td>
                <td className="figure">{number(e.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="traffic__pair">
        <Table caption="Where views came from" head="Site or link name" rows={sources} name={(r) => r.source} count={(r) => r.count} />
        <Table caption="By kind of page" head="Page" rows={kinds} name={(r) => r.kind} count={(r) => r.count} />
      </div>
      <Table caption="The 25 most viewed pages" head="Address" rows={pages} name={(r) => <Link href={r.path}>{r.path}</Link>} count={(r) => r.count} />
      <p className="meta traffic__foot">
        A link with <code>?utm_source=name</code> on the end is counted under that name. Views from this site’s own links, and from
        visitors whose browser gives no referrer, have no source and are left out of the first table. Programs that say they are
        crawlers are not counted.
      </p>
    </>
  );
}
