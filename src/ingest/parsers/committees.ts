export interface ParsedSeat {
  memberId: string;
  committeeId: string;
  committeeName: string;
  committeeUrl: string | null;
  title: string | null;
  rank: number | null;
}

interface RawCommittee {
  thomas_id: string;
  name: string;
  url?: string;
}

interface RawSeat {
  bioguide?: string;
  title?: string;
  rank?: number;
}

/**
 * Joins the two committee files from the unitedstates/congress-legislators
 * project (committees-current.json and committee-membership-current.json)
 * into one row per member per full committee. Subcommittees are left out:
 * their codes are the parent's code plus digits and are not in the first file's
 * top level.
 */
export function parseCommitteeSeats(committeesJson: string, membershipJson: string): ParsedSeat[] {
  const committees = new Map<string, RawCommittee>();
  for (const c of JSON.parse(committeesJson) as RawCommittee[]) committees.set(c.thomas_id, c);
  const membership = JSON.parse(membershipJson) as Record<string, RawSeat[]>;

  const seats = new Map<string, ParsedSeat>();
  for (const [code, people] of Object.entries(membership)) {
    const committee = committees.get(code);
    if (!committee) continue;
    for (const p of people) {
      if (!p.bioguide) continue;
      seats.set(`${p.bioguide}|${code}`, {
        memberId: p.bioguide,
        committeeId: code,
        committeeName: committee.name,
        committeeUrl: committee.url ?? null,
        title: p.title ?? null,
        rank: p.rank ?? null,
      });
    }
  }
  return [...seats.values()];
}
