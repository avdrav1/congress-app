"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

type Item = { href: string; name: string };
type Entry = Item | { name: string; items: Item[] };

/** The main navigation: a few links, and three short menus for the rest. */
const MENU: Entry[] = [
  { href: "/bills", name: "Bills" },
  {
    name: "Congress",
    items: [
      { href: "/funnel", name: "How far bills get" },
      { href: "/omnibus", name: "Biggest laws" },
      { href: "/hearings", name: "Hearings" },
      { href: "/laws", name: "After laws pass" },
    ],
  },
  {
    name: "States",
    items: [
      { href: "/state/bills", name: "State bills" },
      { href: "/state/topics", name: "State topics" },
    ],
  },
  { href: "/news", name: "In the news" },
  { href: "/digest", name: "Weekly digest" },
  {
    name: "About",
    items: [
      { href: "/trailer", name: "Trailer" },
      { href: "#sources", name: "Sources" },
      { href: "/status", name: "Data status" },
    ],
  },
];

/**
 * Each menu is a <details>, so it opens without script. Script only tidies
 * up: one menu open at a time, and shut on Escape, on a click elsewhere and
 * on arriving at a page.
 */
export function SiteMenu() {
  const nav = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const shut = (except?: Element | null) => nav.current?.querySelectorAll("details[open]").forEach((d) => d !== except && d.removeAttribute("open"));

  useEffect(() => shut(), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && shut();
    const onClick = (e: MouseEvent) => !nav.current?.contains(e.target as Node) && shut();
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, []);

  const here = (href: string) => href !== "#sources" && (pathname === href || pathname.startsWith(`${href}/`));
  const link = ({ href, name }: Item) =>
    href.startsWith("#") ? (
      <a href={href} onClick={() => shut()}>
        {name}
      </a>
    ) : (
      <Link href={href} aria-current={here(href) ? "page" : undefined} onClick={() => shut()}>
        {name}
      </Link>
    );

  return (
    <nav className="site-nav__links" aria-label="Main" ref={nav}>
      {MENU.map((entry) =>
        "items" in entry ? (
          <details key={entry.name} className="menu" onToggle={(e) => e.currentTarget.open && shut(e.currentTarget)}>
            <summary>{entry.name}</summary>
            <ul>
              {entry.items.map((item) => (
                <li key={item.href}>{link(item)}</li>
              ))}
            </ul>
          </details>
        ) : (
          <span key={entry.href}>{link(entry)}</span>
        ),
      )}
    </nav>
  );
}
