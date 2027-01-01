import type { Metadata } from "next";
import { siteUrl } from "@/lib/site";
import { Bricolage_Grotesque, Source_Serif_4 } from "next/font/google";
import Link from "next/link";
import { CallCenter } from "@/components/call-center";
import "./globals.css";

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  axes: ["opsz", "wdth"],
  variable: "--font-bricolage",
  display: "swap",
});

const body = Source_Serif_4({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
  variable: "--font-source-serif",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "Suffragia: how your members of Congress voted", template: "%s | Suffragia" },
  description: "Find your representative and senators, and see how they voted, in plain English from the official record.",
  // What a link to any page shows when it is shared. Each page's own title and description fill the card;
  // the picture is src/app/opengraph-image.png unless a page names its own.
  openGraph: { siteName: "Suffragia", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <header className="site-nav">
          <div className="container">
            <Link href="/" className="wordmark" aria-label="Suffragia, home">
              Suffragia
            </Link>
            <nav className="site-nav__links" aria-label="Main">
              <Link href="/bills">Bills</Link>
              <Link href="/digest">Weekly digest</Link>
              <Link href="/funnel">How far bills get</Link>
              <Link href="/omnibus">Biggest laws</Link>
              <Link href="/hearings">Hearings</Link>
              <Link href="/laws">After laws pass</Link>
              <Link href="/state/bills">State bills</Link>
              <Link href="/state/topics">State topics</Link>
              <Link href="/news">In the news</Link>
              <Link href="/trailer">Trailer</Link>
              <a href="#sources">Sources</a>
            </nav>
          </div>
        </header>
        <main>
          <CallCenter>{children}</CallCenter>
        </main>
        <footer className="site-footer" id="sources">
          <div className="container">
            <p className="statement">From the official record, except where it says otherwise.</p>
            <div className="sources">
              <span className="label">Sources</span>
              <ul>
                <li>
                  <a href="https://www.govinfo.gov/bulkdata/BILLSTATUS">Bills, GovInfo</a>
                </li>
                <li>
                  <a href="https://www.govinfo.gov/app/collection/bills">Bill text, GovInfo</a>
                </li>
                <li>
                  <a href="https://clerk.house.gov/Votes">House votes, the Clerk</a>
                </li>
                <li>
                  <a href="https://www.senate.gov/legislative/votes_new.htm">Senate votes, senate.gov</a>
                </li>
                <li>
                  <a href="https://github.com/unitedstates/congress-legislators">Members, congress-legislators</a>
                </li>
                <li>
                  <a href="https://geocoding.geo.census.gov/geocoder/">Districts, Census Bureau</a>
                </li>
                <li>
                  <a href="https://www.fec.gov/data/browse-data/?tab=bulk-data">Campaign money, FEC</a>
                </li>
                <li>
                  <a href="https://disclosures-clerk.house.gov/FinancialDisclosure">House trades, the Clerk</a>
                </li>
                <li>
                  <a href="https://lda.gov/">Lobbying reports, lda.gov</a>
                </li>
                <li>
                  <a href="https://www.govinfo.gov/app/collection/crec">Floor remarks, the Congressional Record</a>
                </li>
                <li>
                  <a href="https://www.govinfo.gov/app/collection/chrg">Hearing transcripts, GovInfo</a>
                </li>
                <li>
                  <a href="https://www.federalregister.gov/">Rules, the Federal Register</a>
                </li>
                <li>
                  <a href="https://www.usaspending.gov/">Spending, USAspending.gov</a>
                </li>
                <li>
                  <a href="https://open.pluralpolicy.com/">State legislatures, Open States</a>
                </li>
                <li>News coverage: other outlets&rsquo; own articles, linked and marked on bill pages</li>
                <li>Calls to offices: reported by visitors, and marked wherever shown</li>
              </ul>
            </div>
            <p className="legal label">
              Not affiliated with Congress or any party. Your address is used once to find your districts and is never stored. Page views are counted without cookies or anything that identifies you. What
              visitors report about calls to offices is theirs, not the official record, and is marked where it appears.{" "}
              <Link href="/status">When each source was last fetched</Link>
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
