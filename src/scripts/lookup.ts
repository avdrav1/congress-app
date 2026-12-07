/**
 * Try the district lookup from the command line:
 *   pnpm lookup "100 Congress Ave, Austin, TX 78701"
 *   pnpm lookup 78701
 */
import "dotenv/config";
import { currentCongress } from "../lib/congress";
import { db } from "../lib/db";
import { lookupAddress, lookupZip, membersForDistrict, type District } from "../lib/district";

async function show(d: District, note = "") {
  const { representative, senators } = await membersForDistrict(db, d);
  console.log(`\n${d.state}-${d.district === 0 ? "at large" : d.district} ${note}`);
  console.log(`  House:  ${representative ? `${representative.fullName} (${representative.party})` : "vacant"}`);
  for (const s of senators) console.log(`  Senate: ${s.fullName} (${s.party})`);
  if (!senators.length) console.log("  Senate: none (not a state)");
}

async function main() {
  const query = process.argv.slice(2).join(" ").trim();
  if (!query) {
    console.error('Usage: pnpm lookup "<street address>" | <5-digit ZIP>');
    process.exit(2);
  }
  const congress = currentCongress();
  if (/^\d{5}$/.test(query)) {
    const candidates = await lookupZip(db, query, congress);
    if (!candidates.length) console.log(`No district found for ZIP ${query}`);
    for (const c of candidates) await show(c, `(${Math.round(c.share * 100)}% of the ZIP's area)`);
  } else {
    const match = await lookupAddress(query, congress);
    if (!match) console.log("The Census geocoder could not place that address.");
    else await show(match, `<- ${match.matchedAddress}`);
  }
  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
