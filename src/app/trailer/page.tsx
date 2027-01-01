import type { Metadata } from "next";
import Link from "next/link";
import { absoluteUrl, addressed } from "@/lib/site";

const WIDE = "/media/suffragia-trailer.mp4";
const TALL = "/media/suffragia-trailer-vertical.mp4";
const DESCRIPTION = "Under a minute on what Suffragia shows: your members of Congress and how they voted, bills in plain English, the money, and what state legislatures are working on.";

export const metadata: Metadata = {
  title: "Trailer",
  description: DESCRIPTION,
  ...addressed("/trailer"),
  openGraph: {
    title: "Suffragia, the trailer",
    description: DESCRIPTION,
    type: "video.other",
    url: "/trailer",
    images: [{ url: "/media/suffragia-trailer.jpg", width: 1920, height: 1080 }],
    videos: [{ url: absoluteUrl(WIDE), type: "video/mp4", width: 1920, height: 1080 }],
  },
};

const WHAT_IT_SHOWS =
  "The trailer has music and no speech. It shows that of 17,534 bills introduced in the 119th Congress 158 became law, then pages of this site: a ZIP code lookup, three members and their votes, a bill in plain English, what changed between its versions, a member's campaign money month by month, a map of spending under a law, and state bills by topic.";

/** Two cuts of the same film. The page shows the upright one on an upright phone and the wide one everywhere else. */
export default function TrailerPage() {
  return (
    <section className="section section--first trailer">
      <div className="container">
        <div className="head">
          <h1>Suffragia in under a minute</h1>
          <p className="lead">Every page in it is the site itself, with the figures as they stood in December 2026.</p>
        </div>
        <video className="trailer__film trailer__film--wide" width={1920} height={1080} poster="/media/suffragia-trailer.jpg" controls playsInline preload="none" aria-label={WHAT_IT_SHOWS}>
          <source src={WIDE} type="video/mp4" />
          <a href={WIDE}>Download the trailer</a>
        </video>
        <video className="trailer__film trailer__film--tall" width={1080} height={1920} poster="/media/suffragia-trailer-vertical.jpg" controls playsInline preload="none" aria-label={WHAT_IT_SHOWS}>
          <source src={TALL} type="video/mp4" />
          <a href={TALL}>Download the trailer</a>
        </video>
        <div className="trailer__foot">
          <Link href="/" className="btn btn--primary">
            Find my members
          </Link>
          <p className="meta">
            Music: <a href="https://www.youtube.com/watch?v=Ir3YFjKWJFM">Morningstar</a> by Avdrav. Download the <a href={WIDE}>wide</a> or the <a href={TALL}>upright</a> cut.
          </p>
        </div>
      </div>
    </section>
  );
}
