import type { Metadata } from "next";
import { addressed, anySet, clip, describe, TITLE_MAX } from "@/lib/site";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProvisionHits } from "@/components/provision-hits";
import { billLabel, formatDay, ordinal } from "@/lib/format";
import { getOmnibusOutline, searchProvisions } from "@/lib/queries";

const validId = (id: string) => /^\d{1,3}-[a-z]{1,7}-\d{1,5}$/.test(id);

export async function generateMetadata({ params, searchParams }: PageProps<"/omnibus/[id]">): Promise<Metadata> {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const outline = validId(id) ? await getOmnibusOutline(id) : null;
  if (!outline) return { title: "Law not found" };
  return {
    title: clip(`Inside ${outline.law.title}`, TITLE_MAX),
    description: describe(`${clip(outline.law.title, 90)}, split into its parts and provisions, with a search across all of them`),
    ...addressed(`/omnibus/${id}`, anySet(query, ["q", "part"])),
  };
}

export default function LawPage(props: PageProps<"/omnibus/[id]">) {
  return (
    <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
      <Law {...props} />
    </Suspense>
  );
}

const number = (n: number) => n.toLocaleString("en-US");
const FRONT = "Opening sections";

async function Law({ params, searchParams }: PageProps<"/omnibus/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!validId(id)) notFound();
  const outline = await getOmnibusOutline(id);
  if (!outline) notFound();
  const { law, provisions } = outline;
  const q = typeof query.q === "string" ? query.q.trim() : "";
  const hits = q ? await searchProvisions(q, law.id) : [];

  // The outermost grouping (a division, or a title when there are no divisions) is one part.
  const parts: { name: string; provisions: typeof provisions }[] = [];
  for (const p of provisions) {
    const name = p.path[0] ?? FRONT;
    const last = parts[parts.length - 1];
    if (last && last.name === name) last.provisions.push(p);
    else parts.push({ name, provisions: [p] });
  }
  const asked = Number(query.part);
  const open = parts.length === 1 ? 0 : Number.isInteger(asked) && asked >= 1 && asked <= parts.length ? asked - 1 : -1;
  const matched = provisions.filter((p) => p.matches > 0).length;

  return (
    <>
      <section className="section section--first record-head record-head--bill">
        <div className="container">
          <div className="head">
            <h1>{law.title}</h1>
            <p className="lead">
              {law.lawType ?? "Public Law"} {law.lawNumber}, {ordinal(law.congressNumber)} Congress
              <br />
              <span className="meta">
                <Link href={`/bills/${law.id}`}>{billLabel(law.type, law.number)}</Link>
                {law.latestActionDate ? `, ${formatDay(law.latestActionDate)}` : ""}
              </span>
            </p>
          </div>
          <dl className="facts">
            <div>
              <dt>Provisions</dt>
              <dd>{number(provisions.length)}</dd>
            </div>
            <div>
              <dt>Parts</dt>
              <dd>{number(parts.length)}</dd>
            </div>
            <div>
              <dt>Wording also in another bill</dt>
              <dd>{number(matched)}</dd>
            </div>
          </dl>
          <Form action={`/omnibus/${law.id}`} className="lookup source">
            <div className="lookup__row">
              <div className="field">
                <label htmlFor="q">Search this law</label>
                <input id="q" name="q" type="search" defaultValue={q} />
              </div>
              <button type="submit" className="btn btn--primary">
                Search
              </button>
            </div>
          </Form>
          <p className="source meta">
            Split from <a href={outline.textUrl}>the text of the law on GovInfo</a>. A provision is one section, or one account
            in a spending title.
          </p>
        </div>
      </section>

      {q && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>{hits.length ? `Provisions that mention “${q}”` : `Nothing in this law mentions “${q}”`}</h2>
              <p className="lead">
                {hits.length >= 40
                  ? "The 40 closest matches. Add a word to narrow the search."
                  : hits.length
                    ? `${number(hits.length)} ${hits.length === 1 ? "provision" : "provisions"}, closest match first.`
                    : "Try fewer words, or a different word for the same thing."}
              </p>
            </div>
            <ProvisionHits hits={hits} />
          </div>
        </section>
      )}

      {parts.length > 1 && (
        <section className="section">
          <div className="container opens">
            <div className="head">
              <h2>What is in it</h2>
              <p className="lead">Pick a part to see its provisions.</p>
            </div>
            <ul className="rows">
              {parts.map((part, i) => (
                <li key={i}>
                  <span className="rows__title">
                    {i === open ? part.name : <Link href={`/omnibus/${law.id}?part=${i + 1}#part`}>{part.name}</Link>}
                  </span>
                  <span className="rows__fact label">
                    {number(part.provisions.length)} {part.provisions.length === 1 ? "provision" : "provisions"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {open >= 0 && (
        <section className="section" id="part">
          <div className="container opens">
            <div className="head">
              <h2>{parts[open].name}</h2>
              <p className="lead">
                {number(parts[open].provisions.length)} {parts[open].provisions.length === 1 ? "provision" : "provisions"}, in the
                order they appear.
              </p>
            </div>
            <ol className="outline">
              {parts[open].provisions.map((p, i, list) => {
                const group = p.path.slice(1).join(", ");
                const before = i > 0 ? list[i - 1].path.slice(1).join(", ") : "";
                return (
                  <li key={p.seq}>
                    {group && group !== before && <h3 className="outline__group label">{group}</h3>}
                    <Link href={`/omnibus/${law.id}/${p.seq}`}>{p.heading}</Link>
                    {p.matches > 0 && <span className="meta"> Wording also in {p.matches === 1 ? "another bill" : `${p.matches} other bills`}</span>}
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      )}
    </>
  );
}
