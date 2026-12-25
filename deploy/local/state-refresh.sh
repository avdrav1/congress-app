#!/bin/sh
# Keeps state bill summaries current. Runs on a machine where Claude Code is
# signed in with a Claude plan (the server is not one); see README.
#
#   1. When Open States has published a newer monthly download than the one
#      last loaded, fetch it, restore it and reload the recent sessions. That
#      is the only source of the words of new bills.
#   2. Summarize bills that passed a chamber or became law and have text but
#      no summary yet, through Claude Code.
#   3. Sort bills in current sessions that have no topic yet into topics from
#      their titles, also through Claude Code.
#   4. Copy the summaries and topics to the server.
#   5. Tell the server's run log how the round went, so its status page and
#      daily check know when this machine has stopped doing its part.
#
# Safe to run at any time and as often as you like: each step does only what
# is outstanding, and a second copy of the script exits at once.
#
# Settings (environment):
#   STATE_REFRESH_STOP_AT   stop summarizing at this share of a plan limit (default 0.7)
#   STATE_REFRESH_LIMIT     most summaries in one run (default 1500)
#   STATE_REFRESH_SERVER    ssh address to copy summaries to; empty to skip (default root@64.227.83.37)
#   STATE_REFRESH_TOPICS    most bills sorted into topics in one run (default 20000)
#   STATE_REFRESH_SKIP      steps to leave out, of: download summarize topics copy
set -u
APP="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$APP" || exit 1
export PATH="$HOME/.local/state/omarchy/agent-accounts/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:/usr/local/bin:/usr/bin:$PATH"

STOP_AT="${STATE_REFRESH_STOP_AT:-0.7}"
LIMIT="${STATE_REFRESH_LIMIT:-1500}"
TOPICS="${STATE_REFRESH_TOPICS:-20000}"
SERVER="${STATE_REFRESH_SERVER-root@64.227.83.37}"
SKIP=" ${STATE_REFRESH_SKIP:-} "
STARTED="$(date -u +%FT%TZ)"
STATE_DIR="$APP/data/state-refresh"
LOADED="$STATE_DIR/loaded-month"
BASE="https://data.openstates.org/postgres"
# By container name, not through "docker compose": compose refuses to start when it cannot parse .env.
DB="docker exec -i ${STATE_REFRESH_DB_CONTAINER:-congress-app-db-1}"

mkdir -p "$STATE_DIR"
exec 9> "$STATE_DIR/lock"
flock -n 9 || { echo "another state refresh is running"; exit 0; }
say() { echo "$(date -u +%FT%TZ) $*"; }
skipped() { case "$SKIP" in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

# --- 1. A newer monthly download -------------------------------------------
reload() {
  month="$(date -u +%Y-%m)"
  [ "$(cat "$LOADED" 2>/dev/null)" = "$month" ] && { say "the $month download is already loaded"; return 0; }
  # Open States publishes on the 1st; before that the address answers 403.
  curl -sfI "$BASE/monthly/$month-public.pgdump" > /dev/null || { say "the $month download is not published yet"; return 0; }
  say "fetching the $month download (about 11 GB)"
  tmp="$STATE_DIR/dump"
  rm -rf "$tmp" && mkdir -p "$tmp"
  curl -sf --retry 5 --retry-delay 30 -C - -o "$tmp/schema.pgdump" "$BASE/schema/$month-schema.pgdump" || { say "could not fetch the table definitions"; return 1; }
  curl -sf --retry 5 --retry-delay 30 -C - -o "$tmp/data.pgdump" "$BASE/monthly/$month-public.pgdump" || { say "could not fetch the data"; return 1; }

  # Restore beside the copy in use and swap only when the new one is whole.
  say "restoring it"
  $DB psql -q -U congress -d postgres -c 'DROP DATABASE IF EXISTS openstates_new' -c 'CREATE DATABASE openstates_new' || return 1
  # pg_restore reports the missing postgis extension as an error; the tables the load reads do not need it.
  $DB pg_restore -U congress -d openstates_new --no-owner --section=pre-data < "$tmp/schema.pgdump" 2> "$STATE_DIR/restore.log"
  $DB pg_restore -U congress -d openstates_new --no-owner --data-only < "$tmp/data.pgdump" 2>> "$STATE_DIR/restore.log"
  $DB pg_restore -U congress -d openstates_new --no-owner --section=post-data < "$tmp/schema.pgdump" 2>> "$STATE_DIR/restore.log"
  bills="$($DB psql -U congress -d openstates_new -At -c 'select count(*) from opencivicdata_bill' 2>/dev/null)"
  case "$bills" in ''|*[!0-9]*) bills=0 ;; esac
  if [ "$bills" -lt 1000000 ]; then
    say "the restored copy holds $bills bills, too few to trust; keeping the old one (see $STATE_DIR/restore.log)"
    $DB psql -q -U congress -d postgres -c 'DROP DATABASE IF EXISTS openstates_new'
    return 1
  fi
  $DB psql -q -U congress -d postgres -c 'DROP DATABASE IF EXISTS openstates' -c 'ALTER DATABASE openstates_new RENAME TO openstates' || return 1
  rm -rf "$tmp"

  # Sessions still running four months ago cover laws signed after a session closed.
  since="$(date -u -d '4 months ago' +%Y)"
  say "reloading sessions since $since ($bills bills in the download)"
  pnpm -s ingest state --state all --since "$since" > "$STATE_DIR/reload.log" 2>&1 || { say "the reload failed (see $STATE_DIR/reload.log)"; return 1; }
  echo "$month" > "$LOADED"
  say "reloaded"
}

# --- 2. Summaries ------------------------------------------------------------
summarize() {
  if pgrep -f "scripts/summarize-states.ts" > /dev/null; then say "a summary run is already going; leaving it to finish"; return 0; fi
  year="$(date -u -d '4 months ago' +%Y)"
  # Bills for which Open States holds only an amendment: fetch the full text from the state first.
  say "$(pnpm -s texts:states --year "$year" 2>&1 | tail -n 1)"
  say "summarizing bills since $year without a summary (at most $LIMIT, stopping at $STOP_AT of a plan limit)"
  pnpm -s summarize:states --year "$year" --limit "$LIMIT" --concurrency 3 --stop-at "$STOP_AT" 2>&1 | grep -vE "^  [0-9]+ written"
}

# --- 3. Topics ---------------------------------------------------------------
topics() {
  if pgrep -f "scripts/topics-states.ts" > /dev/null; then say "a topic run is already going; leaving it to finish"; return 0; fi
  say "sorting bills in current sessions without a topic (at most $TOPICS, stopping at $STOP_AT of a plan limit)"
  pnpm -s topics:states --limit "$TOPICS" --stop-at "$STOP_AT" 2>&1 | grep -vE "^  [0-9]+ sorted"
  server_topics
}

# The server hears of new bills every day and this machine only monthly, so sort the bills it has without a topic too.
server_topics() {
  [ -n "$SERVER" ] || return 0
  remote="docker exec -i congress-app-db-1 psql -q -U congress -d congress -v ON_ERROR_STOP=1"
  ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "$remote -At" > "$STATE_DIR/unsorted.jsonl" 2>/dev/null <<'SQL' || { say "could not list the server's unsorted bills"; return 0; }
select json_build_object('id', b.id, 'state', b.state, 'title', b.title)::text
from "StateBill" b join "StateSession" s on s.id = b."sessionId"
where s.active and b.kind in ('bill', 'proposed bill', 'constitutional amendment')
  and not exists (select 1 from "StateBillTopic" t where t."billId" = b.id and t."titleChars" = length(b.title))
order by b.state, b.id
SQL
  waiting="$(wc -l < "$STATE_DIR/unsorted.jsonl")"
  if [ "$waiting" -gt 0 ]; then
    say "sorting $waiting bill(s) the server has without a topic"
    pnpm -s topics:states --from "$STATE_DIR/unsorted.jsonl" --limit "$TOPICS" --stop-at "$STOP_AT" 2>&1 | grep -vE "^  [0-9]+ sorted"
  fi
  rm -f "$STATE_DIR/unsorted.jsonl"
}

# --- 4. Copy to the server -----------------------------------------------------
copy() {
  [ -n "$SERVER" ] || { say "no server set; not copying"; return 0; }
  remote="docker exec -i congress-app-db-1 psql -q -U congress -d congress -v ON_ERROR_STOP=1"
  has="$(ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "$remote -At -c \"select to_regclass('\\\"StateBillSummary\\\"') is not null\"" 2>/dev/null)"
  [ "$has" = "t" ] || { say "the server has no summary table yet (release the app first); not copying"; return 0; }
  # The whole table each time: it is small, and this also carries corrections.
  $DB psql -U congress -d congress -c 'copy (select "billId", headline, points, model, "textUrl", "textChars", "createdAt" from "StateBillSummary") to stdout' > "$STATE_DIR/summaries.tsv" || return 1
  rows="$(wc -l < "$STATE_DIR/summaries.tsv")"
  {
    echo 'begin;'
    echo 'create temp table incoming (like "StateBillSummary") on commit drop;'
    echo 'copy incoming ("billId", headline, points, model, "textUrl", "textChars", "createdAt") from stdin;'
    cat "$STATE_DIR/summaries.tsv"
    echo '\.'
    echo 'insert into "StateBillSummary" select * from incoming on conflict ("billId") do update set headline = excluded.headline, points = excluded.points, model = excluded.model, "textUrl" = excluded."textUrl", "textChars" = excluded."textChars", "createdAt" = excluded."createdAt" where "StateBillSummary"."createdAt" < excluded."createdAt";'
    # Summaries withdrawn here are withdrawn there, unless most of them are gone, which would be a fault on this side.
    echo 'delete from "StateBillSummary" s where not exists (select 1 from incoming i where i."billId" = s."billId") and (select count(*) from incoming) > 0.8 * (select count(*) from "StateBillSummary");'
    echo 'commit;'
  } | ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "$remote" || { say "copying to the server failed"; return 1; }
  copy_links || return 1
  copy_topics || return 1
  rm -f "$STATE_DIR/summaries.tsv"
  say "copied $rows summaries to the server"
}

# Which document each bill's "Read the text" link goes to, where Open States holds an amendment.
copy_links() {
  has="$(ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "$remote -At -c \"select count(*) from information_schema.columns where table_name = 'StateBillText' and column_name = 'fullUrl'\"" 2>/dev/null)"
  [ "$has" = "1" ] || { say "the server does not have the full-version columns yet (release the app first); not copying links"; return 0; }
  $DB psql -U congress -d congress -c 'copy (select "billId", note, "fullUrl", "fullNote" from "StateBillText" where amendment) to stdout' > "$STATE_DIR/links.tsv" || return 1
  links="$(wc -l < "$STATE_DIR/links.tsv")"
  {
    echo 'begin;'
    echo 'create temp table incoming ("billId" text, note text, "fullUrl" text, "fullNote" text) on commit drop;'
    echo 'copy incoming from stdin;'
    cat "$STATE_DIR/links.tsv"
    echo '\.'
    echo 'update "StateBillText" t set amendment = true, note = i.note, "fullUrl" = i."fullUrl", "fullNote" = i."fullNote" from incoming i where i."billId" = t."billId" and (not t.amendment or t."fullUrl" is distinct from i."fullUrl");'
    echo 'commit;'
  } | ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "$remote" || { say "copying text links to the server failed"; return 1; }
  rm -f "$STATE_DIR/links.tsv"
  say "copied $links text links to the server"
}

# The topic each bill in a current session was sorted into.
copy_topics() {
  has="$(ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "$remote -At -c \"select to_regclass('\\\"StateBillTopic\\\"') is not null\"" 2>/dev/null)"
  [ "$has" = "t" ] || { say "the server has no topic table yet (release the app first); not copying topics"; return 0; }
  $DB psql -U congress -d congress -c 'copy (select "billId", topic, model, "titleChars", "createdAt" from "StateBillTopic") to stdout' > "$STATE_DIR/topics.tsv" || return 1
  sorted="$(wc -l < "$STATE_DIR/topics.tsv")"
  {
    echo 'begin;'
    echo 'create temp table incoming (like "StateBillTopic") on commit drop;'
    echo 'copy incoming ("billId", topic, model, "titleChars", "createdAt") from stdin;'
    cat "$STATE_DIR/topics.tsv"
    echo '\.'
    echo 'insert into "StateBillTopic" select * from incoming on conflict ("billId") do update set topic = excluded.topic, model = excluded.model, "titleChars" = excluded."titleChars", "createdAt" = excluded."createdAt" where "StateBillTopic"."createdAt" < excluded."createdAt";'
    echo 'commit;'
  } | ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "$remote" || { say "copying topics to the server failed"; return 1; }
  rm -f "$STATE_DIR/topics.tsv"
  say "copied $sorted topics to the server"
}

# --- 5. Tell the server how it went ---------------------------------------------
record() {
  [ -n "$SERVER" ] || return 0
  if [ -n "$failed" ]; then ok=false; error="'These steps failed:$failed. See data/state-refresh/refresh.log on the machine that ran it.'"; else ok=true; error=null; fi
  ssh -o BatchMode=yes -o ConnectTimeout=20 "$SERVER" "docker exec -i congress-app-db-1 psql -q -U congress -d congress -v ON_ERROR_STOP=1" <<SQL || say "could not record the run on the server"
insert into "IngestRun" (job, "startedAt", "finishedAt", ok, error) values ('state-refresh', '$STARTED', now(), $ok, $error);
SQL
}

failed=""
skipped download || reload || failed="$failed download"
skipped summarize || summarize || failed="$failed summarize"
skipped topics || topics || failed="$failed topics"
skipped copy || copy || failed="$failed copy"
record
[ -z "$failed" ]
