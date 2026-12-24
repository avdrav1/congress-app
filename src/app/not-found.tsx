import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <section className="section section--first">
      <div className="container">
        <div className="head">
          <h1>Page not found</h1>
          <p className="lead">
            Nothing is on record at this address. The member, bill or vote may be written differently, or the link may be out of date.
          </p>
        </div>
        <p className="source label">
          <Link href="/">Look up your members</Link> · <Link href="/state/bills">Search state bills</Link> ·{" "}
          <Link href="/hearings">Search hearings</Link>
        </p>
      </div>
    </section>
  );
}
