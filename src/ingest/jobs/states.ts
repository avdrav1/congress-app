import pg from "pg";
import { fetchPolite } from "../http";
import { type ApiBill, type ApiPerson, billFromApi, billKind, castOf, dueForUpdate, dayOf, milestones, readerUrl, stateBillId, stateOfJurisdiction, stateSessionId, tally } from "../parsers/openstates";
import type { Db } from "../../lib/db";
import { type BillVersion, isAmendmentNote, pickFullVersion } from "../../lib/state-text";
import { chunk, type Job } from "./shared";

/**
 * Loads one state's legislature from a copy of the Open States database:
 * sessions, legislators, bills with their actions, sponsors and text, and
 * roll-call votes with each legislator's vote.
 *
 *   pnpm ingest state --state GA [--since 2021]      one state
 *   pnpm ingest state --state all                     every state, DC and the territories
 *
 * The source is Open States' public Postgres dump, restored locally (see the
 * README). OPENSTATES_DATABASE_URL points at it; by default it is a database
 * called "openstates" on the same server as the app's own.
 *
 * Each session is replaced whole, so the job can be run again at any time.
 */
function sourceUrl(): string {
  if (process.env.OPENSTATES_DATABASE_URL) return process.env.OPENSTATES_DATABASE_URL;
  const own = new URL(process.env.DATABASE_URL ?? "");
  own.pathname = "/openstates";
  own.search = "";
  return own.toString();
}

type Query = <T extends pg.QueryResultRow>(text: string, values?: unknown[]) => Promise<T[]>;

const EMPTY = { sessions: 0, legislators: 0, inOffice: 0, bills: 0, actions: 0, sponsors: 0, texts: 0, votes: 0, positions: 0, positionsMatched: 0 };

export const stateJob: Job = async (db, opts) => {
  if (!opts.state) throw new Error("Say which state to load: --state GA, or --state all");
  const since = opts.since ?? 2021;
  // A small pool, so a session's tables can be read side by side.
  const source = new pg.Pool({ connectionString: sourceUrl(), max: 4 });
  const q: Query = async (text, values = []) => (await source.query(text, values)).rows;
  try {
    // States, the District of Columbia and the territories; Open States also holds cities, which are left out.
    const all = (await q<{ id: string }>(`select id from opencivicdata_jurisdiction where classification = 'state' order by id`)).flatMap((j) => {
      const state = stateOfJurisdiction(j.id);
      return state ? [{ state, jurisdictionId: j.id }] : [];
    });
    const wanted = opts.state === "ALL" ? all : all.filter((j) => j.state === opts.state);
    if (!wanted.length) throw new Error(`Open States has no legislature for "${opts.state}"`);
    const total: Record<string, number> = { states: 0, failed: 0, ...EMPTY };
    for (const j of wanted) {
      try {
        const stats = await loadState(db, q, j.state, j.jurisdictionId, since, opts.log);
        total.states++;
        for (const [k, v] of Object.entries(stats)) total[k] += v;
      } catch (err) {
        if (wanted.length === 1) throw err;
        total.failed++;
        opts.log(`state: ${j.state} FAILED: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return total;
  } finally {
    await source.end();
  }
};

async function loadState(db: Db, q: Query, state: string, jurisdictionId: string, since: number, log: (m: string) => void): Promise<typeof EMPTY> {
  {
    const [jurisdiction] = await q<{ name: string; url: string }>(`select name, url from opencivicdata_jurisdiction where id = $1`, [jurisdictionId]);
    if (!jurisdiction) throw new Error(`Open States has no legislature for ${state}`);
    const orgs = await q<{ id: string; name: string; classification: string }>(
      `select id, name, classification from opencivicdata_organization where jurisdiction_id = $1 and classification in ('legislature', 'upper', 'lower', 'executive')`,
      [jurisdictionId],
    );
    // Where there is one chamber (Nebraska, the District of Columbia), the legislature itself is the chamber.
    const oneChamber = !orgs.some((o) => o.classification === "upper" || o.classification === "lower");
    const chamberOf = new Map(orgs.filter((o) => oneChamber || o.classification !== "legislature").map((o) => [o.id, o.classification]));
    const named = (kind: string) => orgs.find((o) => o.classification === kind)?.name ?? null;
    const now = new Date();
    const legislature = {
      name: named("legislature") ?? jurisdiction.name,
      upperName: named("upper"),
      // A one-chamber legislature is recorded as the legislature itself.
      lowerName: named("lower"),
      url: jurisdiction.url || null,
      jurisdictionId,
      loadedAt: now,
    };
    await db.stateLegislature.upsert({ where: { state }, create: { state, ...legislature }, update: legislature });

    // Everyone Open States has for the state, in office or not: older votes and bills name people who have left.
    const people = await q<{ id: string; name: string; given_name: string; family_name: string; primary_party: string; current_role: { title?: string; district?: string | number; org_classification?: string } | null; email: string; image: string; current: boolean }>(
      `select p.id, p.name, p.given_name, p.family_name, p.primary_party, p."current_role", p.email, p.image, p.current_jurisdiction_id = $1 as current
         from opencivicdata_person p
        where p.current_jurisdiction_id = $1
           or p.id in (select m.person_id from opencivicdata_membership m join opencivicdata_organization o on o.id = m.organization_id where o.jurisdiction_id = $1)`,
      [jurisdictionId],
    );
    const known = new Set(people.map((p) => p.id));
    for (const group of chunk(people, 50)) {
      await db.$transaction(
        group.map((p) => {
          const role = p.current && p.current_role ? p.current_role : null;
          const seated = !!role && (role.org_classification === "upper" || role.org_classification === "lower" || role.org_classification === "legislature");
          const data = {
            state,
            name: p.name,
            givenName: p.given_name || null,
            familyName: p.family_name || null,
            party: p.primary_party || null,
            chamber: seated ? role.org_classification! : null,
            district: seated && role.district != null ? String(role.district) : null,
            title: seated ? (role.title ?? null) : null,
            inOffice: seated,
            email: p.email || null,
            imageUrl: p.image || null,
          };
          return db.stateLegislator.upsert({ where: { id: p.id }, create: { id: p.id, ...data }, update: data });
        }),
      );
    }

    const sessions = await q<{ id: string; identifier: string; name: string; classification: string; start_date: string; end_date: string; active: boolean }>(
      `select id, identifier, name, classification, start_date, end_date, active from opencivicdata_legislativesession
        where jurisdiction_id = $1
          and (coalesce(nullif(left(start_date, 4), ''), substring(name from '(?:19|20)[0-9]{2}'), '0') >= $2 or end_date >= $2 || '-02-01')
        order by start_date`,
      // The second test keeps a session that opened the year before and ran on, as California's 2021-22 did from December 2020,
      // but not one that only closed in the first days of January.
      [jurisdictionId, String(since)],
    );
    const stats = { ...EMPTY, sessions: sessions.length, legislators: people.length };
    const [{ through }] = await q<{ through: Date | null }>(
      `select max(b.updated_at) as through from opencivicdata_bill b join opencivicdata_legislativesession s on s.id = b.legislative_session_id where s.jurisdiction_id = $1`, [jurisdictionId]);
    await db.stateLegislature.update({ where: { state }, data: { dataThrough: through } });
    for (const s of sessions) {
      const sessionId = stateSessionId(state, s.identifier);
      const session = { state, identifier: s.identifier, name: s.name, special: s.classification === "special", startDate: dayOf(s.start_date), endDate: dayOf(s.end_date), active: s.active };

      const bills = await q<{ id: string; identifier: string; title: string; classification: string[]; subject: string[]; from_organization_id: string | null; first_action_date: string; latest_action_date: string; latest_action_description: string }>(
        `select id, identifier, title, classification, subject, from_organization_id, first_action_date, latest_action_date, latest_action_description
           from opencivicdata_bill where legislative_session_id = $1`,
        [s.id],
      );
      // Two measures can share a number after tidying ("HB 1" and "HB1"); the second keeps Open States' id to stay distinct.
      const idOf = new Map<string, string>();
      const taken = new Set<string>();
      for (const b of bills) {
        let id = stateBillId(sessionId, b.identifier);
        if (taken.has(id)) id = `${id}-${b.id.slice(-8)}`;
        taken.add(id);
        idOf.set(b.id, id);
      }
      const ofSession = `bill_id in (select id from opencivicdata_bill where legislative_session_id = $1)`;
      const [actions, sponsors, sources, votes] = await Promise.all([
        q<{ bill_id: string; description: string; date: string; classification: string[]; order: number; organization_id: string | null }>(
          `select bill_id, description, date, classification, "order", organization_id from opencivicdata_billaction where ${ofSession} order by bill_id, "order"`, [s.id]),
        q<{ bill_id: string; name: string; primary: boolean; person_id: string | null }>(
          `select bill_id, name, "primary", person_id from opencivicdata_billsponsorship where ${ofSession} order by bill_id, "primary" desc, id`, [s.id]),
        q<{ bill_id: string; url: string }>(`select bill_id, url from opencivicdata_billsource where ${ofSession} order by bill_id, id`, [s.id]),
        q<{ id: string; bill_id: string | null; motion_text: string; motion_classification: string[]; start_date: string; result: string; organization_id: string | null }>(
          `select id, bill_id, motion_text, motion_classification, start_date, result, organization_id from opencivicdata_voteevent where legislative_session_id = $1`, [s.id]),
      ]);
      const counts = await q<{ vote_event_id: string; option: string; value: number }>(
        `select vote_event_id, option, value from opencivicdata_votecount where vote_event_id in (select id from opencivicdata_voteevent where legislative_session_id = $1)`, [s.id]);

      const group = <T, K>(rows: T[], key: (r: T) => K) => {
        const out = new Map<K, T[]>();
        for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
        return out;
      };
      const actionsOf = group(actions, (a) => a.bill_id);
      const sourcesOf = group(sources, (x) => x.bill_id);
      const countsOf = group(counts, (c) => c.vote_event_id);

      const billRows = bills.map((b) => {
        const steps = (actionsOf.get(b.id) ?? []).flatMap((a) => {
          const date = dayOf(a.date);
          return date ? [{ date, kinds: a.classification ?? [], chamber: chamberOf.get(a.organization_id ?? "") ?? null }] : [];
        });
        return {
          id: idOf.get(b.id)!,
          ocdId: b.id,
          state,
          sessionId,
          identifier: b.identifier,
          title: b.title.replace(/\s+/g, " ").trim(),
          kind: billKind(b.classification),
          chamber: chamberOf.get(b.from_organization_id ?? "") ?? null,
          subjects: b.subject ?? [],
          introducedDate: dayOf(b.first_action_date),
          latestActionDate: dayOf(b.latest_action_date),
          latestActionText: b.latest_action_description || null,
          ...milestones(steps),
          sourceUrl: readerUrl((sourcesOf.get(b.id) ?? []).map((x) => x.url)),
        };
      });
      const actionRows = actions.flatMap((a, i) => {
        const date = dayOf(a.date);
        return date ? [{ billId: idOf.get(a.bill_id)!, seq: a.order ?? i, date, text: a.description, kinds: a.classification ?? [], chamber: chamberOf.get(a.organization_id ?? "") ?? null }] : [];
      });
      const sponsorRows = sponsors.map((x) => ({ billId: idOf.get(x.bill_id)!, name: x.name, legislatorId: x.person_id && known.has(x.person_id) ? x.person_id : null, primary: x.primary }));
      const voteRows = votes.flatMap((v) => {
        const votedAt = dayOf(v.start_date);
        if (!votedAt) return [];
        return [{
          id: v.id, state, sessionId,
          billId: v.bill_id ? (idOf.get(v.bill_id) ?? null) : null,
          chamber: chamberOf.get(v.organization_id ?? "") ?? null,
          votedAt, motion: v.motion_text, kinds: v.motion_classification ?? [], passed: v.result === "pass",
          ...tally(countsOf.get(v.id) ?? []),
        }];
      });
      // Replace the session whole. Deleting it takes its bills and votes with it.
      await db.stateSession.deleteMany({ where: { id: sessionId } });
      await db.stateSession.create({ data: { id: sessionId, ...session } });
      for (const rows of chunk(billRows, 2000)) await db.stateBill.createMany({ data: rows });
      for (const rows of chunk(actionRows, 5000)) await db.stateBillAction.createMany({ data: rows });
      for (const rows of chunk(sponsorRows, 5000)) await db.stateBillSponsor.createMany({ data: rows });
      for (const rows of chunk(voteRows, 2000)) await db.stateVote.createMany({ data: rows });
      // The words of the bills and the individual votes are the bulk of a session, so they are read and written a batch at a time.
      let texts = 0;
      for (const ids of chunk(bills.map((b) => b.id), 300)) {
        const rows = await q<{ bill_id: string; raw_text: string; url: string | null; note: string | null }>(
          `select t.bill_id, t.raw_text, l.url, v.note from opencivicdata_searchablebill t
             left join opencivicdata_billversionlink l on l.id = t.version_link_id
             left join opencivicdata_billversion v on v.id = l.version_id
            where t.bill_id = any($1) and not t.is_error and length(t.raw_text) > 200`, [ids]);
        // Where the stored words are an amendment, find the newest full version the state lists.
        const amended = rows.filter((t) => isAmendmentNote(t.note)).map((t) => t.bill_id);
        const versionsOf = new Map<string, Map<string, BillVersion>>();
        if (amended.length) {
          const links = await q<{ bill_id: string; id: string; note: string; date: string; url: string; media_type: string }>(
            `select v.bill_id, v.id, v.note, v.date, l.url, l.media_type from opencivicdata_billversion v
               join opencivicdata_billversionlink l on l.version_id = v.id where v.bill_id = any($1)`, [amended]);
          for (const l of links) {
            const versions = versionsOf.get(l.bill_id) ?? new Map<string, BillVersion>();
            const version = versions.get(l.id) ?? { note: l.note, date: l.date ?? "", links: [] };
            version.links.push({ url: l.url, mediaType: l.media_type });
            versions.set(l.id, version);
            versionsOf.set(l.bill_id, versions);
          }
        }
        await db.stateBillText.createMany({
          data: rows.map((t) => {
            const amendment = isAmendmentNote(t.note);
            const full = amendment ? pickFullVersion([...(versionsOf.get(t.bill_id)?.values() ?? [])]) : null;
            return { billId: idOf.get(t.bill_id)!, url: t.url, note: t.note, amendment, fullUrl: full?.url ?? null, fullNote: full?.note ?? null, text: t.raw_text.replace(/\u0000/g, "") };
          }),
          skipDuplicates: true,
        });
        texts += rows.length;
      }
      let positions = 0;
      let matched = 0;
      for (const ids of chunk(voteRows.map((v) => v.id), 500)) {
        const rows = await q<{ vote_event_id: string; option: string; voter_name: string; voter_id: string | null }>(
          `select vote_event_id, option, voter_name, voter_id from opencivicdata_personvote where vote_event_id = any($1)`, [ids]);
        const data = rows.map((p) => ({ voteId: p.vote_event_id, legislatorId: p.voter_id && known.has(p.voter_id) ? p.voter_id : null, voterName: p.voter_name, cast: castOf(p.option) }));
        for (const part of chunk(data, 10000)) await db.stateVotePosition.createMany({ data: part });
        positions += data.length;
        matched += data.filter((p) => p.legislatorId).length;
      }

      stats.bills += billRows.length;
      stats.actions += actionRows.length;
      stats.sponsors += sponsorRows.length;
      stats.texts += texts;
      stats.votes += voteRows.length;
      stats.positions += positions;
      stats.positionsMatched += matched;
      log(`state: ${state} ${s.identifier}: ${billRows.length} bills, ${voteRows.length} votes, ${positions} individual votes`);
    }
    stats.inOffice = await db.stateLegislator.count({ where: { state, inOffice: true } });
    return stats;
  }
}


const API = "https://v3.openstates.org";
/** The free key allows 10 requests a minute. */
const API_INTERVAL_MS = 6500;
/** A stop for one run, so a busy day cannot run for ever; the next run carries on from where this one ended. */
const MAX_PAGES_PER_STATE = 150;

/**
 * Brings the loaded states up to date from Open States' API: for each one,
 * the bills changed since the last read, with their actions, sponsors and
 * votes. Needs OPENSTATES_API_KEY. `--state GA` does one state.
 *
 * The free key allows few requests a day, so a legislature that is out of
 * session is read once a week instead of daily; see `dueForUpdate`.
 *
 * Progress is saved after every page, so a run that stops early (the request
 * limit, a failure) loses nothing. The API does not carry the words of a
 * bill; those come only with the monthly load.
 */
export const stateUpdatesJob: Job = async (db, opts) => {
  const key = process.env.OPENSTATES_API_KEY;
  if (!key) throw new Error("OPENSTATES_API_KEY is not set");
  const states = await db.stateLegislature.findMany({ where: opts.state && opts.state !== "ALL" ? { state: opts.state } : {}, orderBy: { dataThrough: { sort: "asc", nulls: "first" } } });
  // The stalest state goes first, so a run cut short by the request limit never leaves the same states waiting.
  const stats = { states: states.length, outOfSession: 0, requests: 0, bills: 0, votes: 0, newLegislators: 0, statesBehind: 0, failed: 0, hitRequestLimit: false };
  const now = new Date();
  const [latestActions, sessionStarts] = await Promise.all([
    // Some bills carry a date still to come, such as the day a law takes effect; those say nothing about activity now.
    db.stateBill.groupBy({ by: ["state"], where: { latestActionDate: { lte: new Date(now.getTime() + 86_400_000) } }, _max: { latestActionDate: true } }),
    db.stateSession.findMany({ select: { state: true, startDate: true } }),
  ]);

  const get = async <T>(path: string): Promise<T> => {
    stats.requests++;
    const res = await fetchPolite(`${API}${path}`, { headers: { "X-API-KEY": key }, accept: "application/json", minIntervalMs: API_INTERVAL_MS, retries: 6 });
    if (!res.body) throw new Error(`Open States answered ${res.status} for ${path.split("?")[0]}`);
    return JSON.parse(res.body.toString("utf8")) as T;
  };

  for (const leg of states) {
    // Requests are scarce, so a legislature that is out of session is read once a week. Naming a state reads it regardless.
    const signs = {
      latestAction: latestActions.find((a) => a.state === leg.state)?._max.latestActionDate ?? null,
      sessionStarts: sessionStarts.filter((x) => x.state === leg.state).map((x) => x.startDate),
      lastChange: leg.dataThrough,
      lastChecked: leg.updatesCheckedAt,
    };
    if ((!opts.state || opts.state === "ALL") && !dueForUpdate(signs, now)) {
      stats.outOfSession++;
      continue;
    }
    try {
      const code = leg.state.toLowerCase();
      const known = new Set((await db.stateLegislator.findMany({ where: { state: leg.state }, select: { id: true } })).map((l) => l.id));
      const sessions = new Map((await db.stateSession.findMany({ where: { state: leg.state }, select: { id: true, identifier: true } })).map((s) => [s.identifier, s.id]));
      let since = leg.dataThrough ?? new Date(leg.loadedAt.getTime() - 35 * 86_400_000);
      let page = 1;
      let pages = 0;
      for (; pages < MAX_PAGES_PER_STATE; pages++) {
        const include = ["sponsorships", "actions", "votes", "sources"].map((i) => `&include=${i}`).join("");
        const body = await get<{ results: ApiBill[]; pagination: { max_page: number } }>(
          `/bills?jurisdiction=${code}&updated_since=${since.toISOString().replace("Z", "")}&sort=updated_asc&per_page=20&page=${page}${include}`);
        let latest = since;
        for (const raw of body.results) {
          const b = billFromApi(raw);
          let sessionId = sessions.get(b.session);
          if (!sessionId) {
            // A session that began after the last full load.
            sessionId = stateSessionId(leg.state, b.session);
            await db.stateSession.upsert({ where: { id: sessionId }, create: { id: sessionId, state: leg.state, identifier: b.session, name: b.session, active: true }, update: {} });
            sessions.set(b.session, sessionId);
          }
          const fresh = b.people.filter((p) => !known.has(p.id));
          if (fresh.length) {
            await db.stateLegislator.createMany({ data: fresh.map((p: ApiPerson) => ({ id: p.id, state: leg.state, name: p.name, party: p.party ?? null })), skipDuplicates: true });
            for (const p of fresh) known.add(p.id);
            stats.newLegislators += fresh.length;
          }
          const existing = await db.stateBill.findUnique({ where: { ocdId: b.bill.ocdId }, select: { id: true } });
          let id = existing?.id ?? stateBillId(sessionId, b.bill.identifier);
          if (!existing && (await db.stateBill.findUnique({ where: { id }, select: { id: true } }))) id = `${id}-${b.bill.ocdId.slice(-8)}`;
          const data = { ...b.bill, state: leg.state, sessionId };
          // The bill is kept (and its text with it); its history and votes are replaced.
          await db.$transaction([
            db.stateBill.upsert({ where: { id }, create: { id, ...data }, update: data }),
            db.stateBillAction.deleteMany({ where: { billId: id } }),
            db.stateBillSponsor.deleteMany({ where: { billId: id } }),
            db.stateVote.deleteMany({ where: { OR: [{ billId: id }, { id: { in: b.votes.map((v) => v.id) } }] } }),
            db.stateBillAction.createMany({ data: b.actions.map((a) => ({ billId: id, ...a })) }),
            db.stateBillSponsor.createMany({ data: b.sponsors.map((x) => ({ billId: id, ...x })) }),
            db.stateVote.createMany({ data: b.votes.map(({ positions, ...v }) => { void positions; return { ...v, state: leg.state, sessionId: sessionId!, billId: id }; }) }),
            db.stateVotePosition.createMany({ data: b.votes.flatMap((v) => v.positions.map((p) => ({ voteId: v.id, ...p }))) }),
          ]);
          stats.bills++;
          stats.votes += b.votes.length;
          if (b.updatedAt > latest) latest = b.updatedAt;
        }
        const last = page >= body.pagination.max_page || body.results.length === 0;
        if (latest > since) {
          // Everything up to the newest bill on this page is stored, so the next request starts from there, at page one.
          since = latest;
          page = 1;
          await db.stateLegislature.update({ where: { state: leg.state }, data: { dataThrough: since } });
        } else {
          // A page of bills that all changed in the same instant: go on to the next page.
          page++;
        }
        if (last) break;
      }
      if (pages >= MAX_PAGES_PER_STATE) stats.statesBehind++;
      else await db.stateLegislature.update({ where: { state: leg.state }, data: { updatesCheckedAt: now } });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("HTTP 429")) {
        // Out of requests for now. What was read is saved; the next run carries on.
        stats.hitRequestLimit = true;
        opts.log(`state updates: request limit reached at ${leg.state}; the rest wait for the next run`);
        break;
      }
      stats.failed++;
      opts.log(`state updates: ${leg.state} stopped: ${message}`);
    }
  }
  if (states.length && stats.failed === states.length) throw new Error("No state could be updated; see the lines above");
  return stats;
};
