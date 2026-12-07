import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { unsubscribe } from "../actions";

export const metadata: Metadata = { title: "Stop the weekly digest", robots: { index: false } };

export default function UnsubscribePage({ searchParams }: PageProps<"/unsubscribe">) {
  return (
    <section className="section section--first">
      <div className="container">
        <Suspense fallback={<div className="skeleton" aria-busy="true" />}>
          <Unsubscribe searchParams={searchParams} />
        </Suspense>
      </div>
    </section>
  );
}

async function Unsubscribe({ searchParams }: Pick<PageProps<"/unsubscribe">, "searchParams">) {
  const { token, done } = await searchParams;
  if (done) {
    return (
      <>
        <div className="head">
          <h1>The digest has stopped</h1>
          <p className="lead">No more emails will be sent to that address.</p>
        </div>
        <Link className="btn" href="/">
          Back to Your Congress
        </Link>
      </>
    );
  }
  if (typeof token !== "string" || !token) {
    return (
      <div className="head">
        <h1>That link did not work</h1>
        <p className="lead">Use the link at the bottom of the most recent digest email.</p>
      </div>
    );
  }
  return (
    <>
      <div className="head">
        <h1>Stop the weekly digest?</h1>
        <p className="lead">You can sign up again at any time from the digest page.</p>
      </div>
      <form action={unsubscribe}>
        <input type="hidden" name="token" value={token} />
        <button type="submit" className="btn btn--primary">
          Stop the emails
        </button>
      </form>
    </>
  );
}
