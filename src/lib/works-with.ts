/**
 * Who a member works with: counts of shared cosponsorships and of roll calls
 * where two members voted the same way. Pure functions; the queries pass in
 * rows already counted by the database.
 */

/** Two members' roll calls: how many both voted yes or no on, and how many of those the same way. */
export interface VotePair {
  memberId: string;
  party: string | null;
  both: number;
  same: number;
}

/** A pair is compared only when both voted on at least this many roll calls... */
export const MIN_SHARED_VOTES = 20;
/** ...and on at least this share of the roll calls the member voted on. */
export const MIN_SHARED_SHARE = 0.25;

export function minShared(ownVotes: number): number {
  return Math.max(MIN_SHARED_VOTES, Math.ceil(ownVotes * MIN_SHARED_SHARE));
}

const TWO_PARTIES = new Set(["Democrat", "Republican"]);

export interface VoteLists {
  /** Colleagues with enough shared roll calls to compare. */
  compared: number;
  /** Whether the lists are split by party; they are not for an independent. */
  byParty: boolean;
  /** Members of another party who voted the same way most often. */
  otherMost: VotePair[];
  /** Members of the same party who voted the same way least often. */
  ownLeast: VotePair[];
  /** Any colleague, most often and least often the same; used when there is no party split. */
  most: VotePair[];
  least: VotePair[];
}

/** Orders by the share of roll calls voted the same way; ties go to the pair with more roll calls in common. */
function bySame(a: VotePair, b: VotePair): number {
  const diff = b.same * a.both - a.same * b.both;
  if (diff) return diff;
  return b.both - a.both || (a.memberId < b.memberId ? -1 : 1);
}

export function voteLists(pairs: VotePair[], ownParty: string | null, ownVotes: number, take = 8): VoteLists {
  const floor = minShared(ownVotes);
  const ranked = pairs.filter((p) => p.both >= floor).sort(bySame);
  const byParty = !!ownParty && TWO_PARTIES.has(ownParty);
  const own = ranked.filter((p) => p.party === ownParty);
  const other = ranked.filter((p) => p.party !== ownParty);
  return {
    compared: ranked.length,
    byParty,
    otherMost: byParty ? other.slice(0, take) : [],
    ownLeast: byParty ? own.slice(-take).reverse() : [],
    most: byParty ? [] : ranked.slice(0, take),
    least: byParty ? [] : ranked.slice(-take).reverse(),
  };
}

/** One colleague and the bills the two have backed for each other. */
export interface BillPartner {
  memberId: string;
  /** Bills this member introduced that the colleague signed on to. */
  signedMine: number;
  /** Bills the colleague introduced that this member signed on to. */
  signedTheirs: number;
}

/** Joins the two directions of cosponsoring into one row per colleague, the busiest pairs first. */
export function billPartners(
  signedMine: { memberId: string; bills: number }[],
  signedTheirs: { memberId: string; bills: number }[],
): BillPartner[] {
  const rows = new Map<string, BillPartner>();
  const row = (memberId: string) => {
    let r = rows.get(memberId);
    if (!r) rows.set(memberId, (r = { memberId, signedMine: 0, signedTheirs: 0 }));
    return r;
  };
  for (const s of signedMine) row(s.memberId).signedMine += s.bills;
  for (const s of signedTheirs) row(s.memberId).signedTheirs += s.bills;
  return [...rows.values()].sort(
    (a, b) =>
      b.signedMine + b.signedTheirs - (a.signedMine + a.signedTheirs) ||
      Math.min(b.signedMine, b.signedTheirs) - Math.min(a.signedMine, a.signedTheirs) ||
      (a.memberId < b.memberId ? -1 : 1),
  );
}
