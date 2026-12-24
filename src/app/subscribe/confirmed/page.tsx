import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Subscription confirmed", robots: { index: false } };

export default function Confirmed() {
  return (
    <section className="section section--first">
      <div className="container">
        <div className="head">
          <h1>You are on the list</h1>
          <p className="lead">The weekly digest will arrive each Monday. Every message has a link to stop it.</p>
        </div>
        <Link className="btn" href="/digest">
          Read this week&rsquo;s digest
        </Link>
      </div>
    </section>
  );
}
