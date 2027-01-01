/**
 * Tells the site a page was opened, so views can be counted. It sends the
 * page's address and, for the first page of a visit, the site the visitor came
 * from. No cookie is set and nothing identifies the visitor; see
 * src/lib/traffic.ts. The admin pages are not reported.
 */
function report(body: Record<string, string>) {
  try {
    const data = JSON.stringify(body);
    if (!navigator.sendBeacon?.("/api/count", data)) void fetch("/api/count", { method: "POST", body: data, keepalive: true });
  } catch {
    // Counting must never get in a reader's way.
  }
}

function view(pathname: string, first: boolean) {
  if (pathname.startsWith("/admin")) return;
  const body: Record<string, string> = { path: pathname };
  if (first) {
    if (document.referrer) body.referrer = document.referrer;
    const named = new URLSearchParams(location.search).get("utm_source");
    if (named) body.named = named;
  }
  report(body);
}

let last = location.pathname;
view(last, true);

// The trailer starting to play, once for each time the page is opened.
let played = false;
document.addEventListener(
  "play",
  (e) => {
    if (played || !(e.target instanceof HTMLVideoElement) || !location.pathname.startsWith("/trailer")) return;
    played = true;
    report({ event: "trailer-play" });
  },
  true,
);

/** Called by Next.js when a link inside the site is followed. A change of search or page number on one list is not a new view. */
export function onRouterTransitionStart(url: string) {
  let pathname: string;
  try {
    pathname = new URL(url, location.href).pathname;
  } catch {
    return;
  }
  if (pathname === last) return;
  last = pathname;
  played = false;
  view(pathname, false);
}
