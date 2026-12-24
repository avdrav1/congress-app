import type { Metadata } from "next";
import { addressed, clip, describe, TITLE_MAX } from "@/lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { billLabel, ordinal } from "@/lib/format";
import { getProvision } from "@/lib/queries";

const valid = (id: string, seq: string) => /^\d{1,3}-[a-z]{1,7}-\d{1,5}$/.test(id) && /^\d{1,6}$/.test(seq);

export async function generateMetadata({ params }: PageProps<"/omnibus/[id]/[seq]">): Promise<Metadata> {
  const { id, seq } = await params;
  const provision = valid(id, seq) ? await getProvision(id, Number(seq)) : null;
  if (!provision) return { title: "Provision not found" };
  return {
    title: clip(`${provision.heading}, ${provision.bill.title}`, TITLE_MAX),
    description: describe(`The words of "${clip(provision.heading, 80)}" in ${clip(provision.bill.title, 60)}, and the bills that share its wording`),
    ...addressed(`/omnibus/${id}/${Number(seq)}`),
  };
}

export default function ProvisionPage({ params }: PageProps<"/omnibus/[id]/[seq]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Provision params={params} />
    </Suspense>
  );
}

async function Provision({ params }: Pick<PageProps<"/omnibus/[id]/[seq]">, "params">) {
  const { id, seq } = await params;
  if (!valid(id, seq)) notFound();
  const provision = await getProvision(id, Number(seq));
  if (!provision) notFound();
  const { bill: law, lines, matches } = provision;

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          <div className="head">
            <h1>{provision.heading}</h1>
            <p className="lead">
              <Link href={`/omnibus/${law.id}`}>{law.title}</Link>
              <br />
              <span className="meta">
                {[`${law.lawType ?? "Public Law"} ${law.lawNumber}`, `${ordinal(law.congressNumber)} Congress`, ...provision.path].join(", ")}
              </span>
            </p>
          </div>
          <nav className="pager" aria-label="Neighbouring provisions">
            {provision.seq > 0 && (
              <Link className="btn btn--quiet" href={`/omnibus/${law.id}/${provision.seq - 1}`}>
                Previous provision
              </Link>
            )}
            {provision.seq < provision.count - 1 && (
              <Link className="btn btn--quiet" href={`/omnibus/${law.id}/${provision.seq + 1}`}>
                Next provision
              </Link>
            )}
          </nav>
        </div>
      </section>

      <section className="section">
        <div className="container opens split">
          <div className="split__main">
            <h2 className="side-head">What it says</h2>
            <ol className="provision">
              {lines.map((line, i) => (
                <li key={i} style={{ "--d": line.depth } as React.CSSProperties}>
                  {line.text}
                </li>
              ))}
            </ol>
            <p className="source meta">
              From <a href={provision.textUrl}>the text of the law on GovInfo</a>.
            </p>
          </div>
          <aside className="split__side">
            <h2 className="side-head">Bills with the same wording</h2>
            {matches.length ? (
              <>
                <ul className="timeline">
                  {matches.map((m) => (
                    <li key={m.bill.id}>
                      <Link href={`/bills/${m.bill.id}`}>
                        {billLabel(m.bill.type, m.bill.number)}, {m.bill.title}
                      </Link>
                      <span className="meta">
                        {m.bill.sponsor ? ` Introduced by ${m.bill.sponsor.fullName}. ` : " "}
                        {m.ofProvision >= m.ofBill
                          ? `About ${m.ofProvision}% of this provision's wording is in that bill.`
                          : `About ${m.ofBill}% of that bill's wording is in this provision.`}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="source note">
                  Found by comparing the words of this provision with other bills from the same Congress. It shows that the wording
                  overlaps, not which was written first.
                </p>
              </>
            ) : (
              <p className="note">
                No other bill from the same Congress whose text is loaded here shares most of this provision&rsquo;s wording.
              </p>
            )}
          </aside>
        </div>
      </section>
    </>
  );
}
