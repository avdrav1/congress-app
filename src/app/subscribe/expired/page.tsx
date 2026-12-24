import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Link not recognised", robots: { index: false } };

export default function Expired() {
  return (
    <section className="section section--first">
      <div className="container">
        <div className="head">
          <h1>That link did not work</h1>
          <p className="lead">It may be an old one: asking for the digest again replaces the link. Sign up once more to get a new one.</p>
        </div>
        <Link className="btn" href="/digest">
          Go to the digest
        </Link>
      </div>
    </section>
  );
}
