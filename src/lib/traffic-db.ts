/** Writing and reading the counts of views and events. The rules for what is counted are in traffic.ts. */
import { db } from "./db";
import { byKind, countDay, countedPath, EVENTS, fillDays, type EventName } from "./traffic";

/** Adds one view. Never throws: a count that cannot be written must not break the page that asked. */
export async function countView(pathname: string, source: string, at = new Date()): Promise<boolean> {
  const path = countedPath(pathname);
  if (path === null) return false;
  const day = countDay(at);
  try {
    await db.pageCount.upsert({
      where: { day_path_source: { day, path, source } },
      create: { day, path, source, count: 1 },
      update: { count: { increment: 1 } },
    });
    return true;
  } catch (err) {
    console.error("Could not count a view", err);
    return false;
  }
}

/** Adds one to an event's count for the day. Never throws. */
export async function countEvent(name: EventName, at = new Date()): Promise<void> {
  const day = countDay(at);
  try {
    await db.eventCount.upsert({
      where: { day_name: { day, name } },
      create: { day, name, count: 1 },
      update: { count: { increment: 1 } },
    });
  } catch (err) {
    console.error("Could not count an event", err);
  }
}

export interface Traffic {
  days: { day: Date; count: number }[];
  total: number;
  kinds: { kind: string; count: number }[];
  pages: { path: string; count: number }[];
  sources: { source: string; count: number }[];
  events: { name: EventName; label: string; count: number; week: number }[];
}

/** The last `span` days of counts, today included. */
export async function getTraffic(now = new Date(), span = 30): Promise<Traffic> {
  const today = countDay(now);
  const since = new Date(today.getTime() - (span - 1) * 86_400_000);
  const weekAgo = new Date(today.getTime() - 6 * 86_400_000);
  const inSpan = { day: { gte: since } };
  const [perDay, perPath, perSource, perEvent, perEventWeek] = await Promise.all([
    db.pageCount.groupBy({ by: ["day"], where: inSpan, _sum: { count: true } }),
    db.pageCount.groupBy({ by: ["path"], where: inSpan, _sum: { count: true } }),
    db.pageCount.groupBy({ by: ["source"], where: { ...inSpan, source: { not: "" } }, _sum: { count: true } }),
    db.eventCount.groupBy({ by: ["name"], where: inSpan, _sum: { count: true } }),
    db.eventCount.groupBy({ by: ["name"], where: { day: { gte: weekAgo } }, _sum: { count: true } }),
  ]);
  const paths = perPath.map((r) => ({ path: r.path, count: r._sum.count ?? 0 })).sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
  const days = fillDays(perDay.map((r) => ({ day: r.day, count: r._sum.count ?? 0 })), today, span);
  const sum = (rows: { name: string; _sum: { count: number | null } }[], name: string) => rows.find((r) => r.name === name)?._sum.count ?? 0;
  return {
    days,
    total: days.reduce((n, d) => n + d.count, 0),
    kinds: byKind(paths),
    pages: paths.slice(0, 25),
    sources: perSource.map((r) => ({ source: r.source, count: r._sum.count ?? 0 })).sort((a, b) => b.count - a.count).slice(0, 25),
    events: (Object.keys(EVENTS) as EventName[]).map((name) => ({ name, label: EVENTS[name], count: sum(perEvent, name), week: sum(perEventWeek, name) })),
  };
}
