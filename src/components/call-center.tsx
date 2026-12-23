"use client";

import { createContext, useActionState, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { reportCall, startCall, type ReportState } from "@/app/call-actions";
import { OUTCOMES, OUTCOME_LABELS, POSITIONS, POSITION_LABELS, REASON_MAX, REPORT_WINDOW_DAYS, suggestedQuestion, type Office, type Outcome, type Position } from "@/lib/calls";

export interface CallOfficeInfo {
  kind: Office;
  label: string;
  phone: string;
}

/** What the call card needs to know about one member and one vote. */
export interface CallInfo {
  memberId: string;
  memberName: string;
  voteId: string;
  /** What the vote was on, short enough to say aloud. */
  about: string;
  /** The member's recorded position: YEA, NAY and so on. */
  cast: string;
  /** The same position in everyday words. */
  castLabel: string;
  offices: CallOfficeInfo[];
}

/** A call the visitor may have made and has not yet reported, kept in this browser only. */
interface Pending {
  token: string;
  memberId: string;
  memberName: string;
  voteId: string;
  about: string;
  at: number;
  /** Set once a number was tapped; the office that was dialed. */
  dialed?: Office;
}

type View =
  | { kind: "prompt"; info: CallInfo; token?: string; limited?: boolean; error?: string }
  | { kind: "report"; pending: Pending }
  | { kind: "done"; held: boolean };

const STORE = "calls:pending";
const SNOOZE = "calls:later";

function readPending(): Pending[] {
  try {
    const cutoff = Date.now() - REPORT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const list = JSON.parse(localStorage.getItem(STORE) ?? "[]") as Pending[];
    return Array.isArray(list) ? list.filter((p) => p && typeof p.token === "string" && p.at > cutoff) : [];
  } catch {
    return [];
  }
}

function writePending(list: Pending[]): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(list.slice(-20)));
  } catch {
    // Private browsing can refuse storage. The call still works; only the reminder to report is lost.
  }
}

function snoozed(): boolean {
  try {
    return sessionStorage.getItem(SNOOZE) === "1";
  } catch {
    return false;
  }
}

function setSnoozed(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(SNOOZE, "1");
    else sessionStorage.removeItem(SNOOZE);
  } catch {
    // Nothing to do.
  }
}

const CallContext = createContext<(info: CallInfo) => void>(() => {});

/** Opens the call card for a member and a vote. */
export function useCall(): (info: CallInfo) => void {
  return useContext(CallContext);
}

/**
 * Holds the one call dialog for the whole site. A button anywhere opens it
 * with the call card; when the visitor comes back to the tab after dialing,
 * or opens the site again later, the same dialog asks what happened. It sits
 * above the page, so nothing on the page moves when it appears.
 */
export function CallCenter({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const viewRef = useRef<View | null>(null);
  // A number tapped before the server has answered with the token.
  const dialedEarly = useRef<Office | null>(null);

  useEffect(() => {
    viewRef.current = view;
    const el = dialog.current;
    if (!el) return;
    if (view && !el.open) el.showModal();
    if (!view && el.open) el.close();
  }, [view]);

  const open = useCallback((info: CallInfo) => {
    dialedEarly.current = null;
    const existing = readPending().find((p) => p.memberId === info.memberId && p.voteId === info.voteId);
    if (existing) {
      setView({ kind: "prompt", info, token: existing.token });
      return;
    }
    setView({ kind: "prompt", info });
    startCall(info.memberId, info.voteId)
      .then((res) => {
        if (res.token) {
          const pending: Pending = { token: res.token, memberId: info.memberId, memberName: info.memberName, voteId: info.voteId, about: info.about, at: Date.now() };
          if (dialedEarly.current) pending.dialed = dialedEarly.current;
          writePending([...readPending(), pending]);
        }
        setView((v) => (v?.kind === "prompt" && v.info === info ? { ...v, token: res.token, limited: res.limited, error: res.error } : v));
      })
      .catch(() => {
        setView((v) => (v?.kind === "prompt" && v.info === info ? { ...v, error: "The call could not be recorded, so there will be nothing to report. You can still call." } : v));
      });
  }, []);

  const markDialed = useCallback((info: CallInfo, office: Office) => {
    dialedEarly.current = office;
    setSnoozed(false);
    writePending(readPending().map((p) => (p.memberId === info.memberId && p.voteId === info.voteId ? { ...p, dialed: office } : p)));
  }, []);

  // Coming back to the tab after a call, or opening the site with a call still unreported.
  useEffect(() => {
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      const current = viewRef.current;
      if (current && current.kind !== "prompt") return;
      const dialed = readPending().filter((p) => p.dialed);
      const latest = dialed[dialed.length - 1];
      if (!latest) return;
      // An open call card turns into the form only for the call it was opened for.
      if (current && (current.info.memberId !== latest.memberId || current.info.voteId !== latest.voteId)) return;
      if (!current && snoozed()) return;
      setView({ kind: "report", pending: latest });
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("pageshow", ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("pageshow", ask);
    };
  }, []);

  const close = useCallback(() => {
    if (viewRef.current?.kind === "report") setSnoozed(true);
    setView(null);
  }, []);

  const finished = useCallback((token: string, held: boolean) => {
    writePending(readPending().filter((p) => p.token !== token));
    setView({ kind: "done", held });
  }, []);

  return (
    <CallContext.Provider value={open}>
      {children}
      <dialog ref={dialog} className="call-dialog" aria-labelledby="call-dialog-title" onClose={close}>
        {view?.kind === "prompt" && (
          <Prompt
            view={view}
            onDial={(office) => markDialed(view.info, office)}
            onReport={() => {
              const pending = readPending().find((p) => p.token === view.token);
              if (pending) setView({ kind: "report", pending });
            }}
            onClose={close}
          />
        )}
        {view?.kind === "report" && <Report key={view.pending.token} pending={view.pending} onDone={finished} onClose={close} />}
        {view?.kind === "done" && (
          <div className="call-card">
            <h2 id="call-dialog-title" tabIndex={-1}>
              Thank you
            </h2>
            <p role="status">
              Your report is counted with the others for this office.
              {view.held ? " What you wrote will be read by a person before it is shown." : ""}
            </p>
            <div className="call-card__actions">
              <button type="button" className="btn btn--primary" onClick={close}>
                Done
              </button>
            </div>
          </div>
        )}
      </dialog>
    </CallContext.Provider>
  );
}

function Prompt({ view, onDial, onReport, onClose }: { view: Extract<View, { kind: "prompt" }>; onDial: (office: Office) => void; onReport: () => void; onClose: () => void }) {
  const { info } = view;
  return (
    <div className="call-card">
      <h2 id="call-dialog-title">Call {info.memberName}</h2>
      <dl className="call-card__facts">
        <div>
          <dt>The vote</dt>
          <dd>{info.about}</dd>
        </div>
        <div>
          <dt>How {info.memberName} voted</dt>
          <dd>{info.castLabel}</dd>
        </div>
        <div>
          <dt>A question you could ask</dt>
          <dd className="call-card__question">{suggestedQuestion(info.about, info.cast)}</dd>
        </div>
      </dl>
      <ul className="call-card__offices">
        {info.offices.map((o) => (
          <li key={`${o.kind}-${o.label}-${o.phone}`}>
            <a className={`btn ${o.kind === "DC" ? "btn--primary" : ""}`} href={`tel:${o.phone}`} onClick={() => onDial(o.kind)}>
              <span className="call-card__office">{o.label}</span>
              <span className="num">{o.phone}</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="call-card__help label" role={view.error || view.limited ? "alert" : undefined}>
        {view.error ??
          (view.limited
            ? "You have opened as many call cards as one person can in a day, so this call cannot be reported. You can still call."
            : "Tap a number to call from your phone. Afterwards, tell us what happened. Suffragia does not place, record or listen to the call.")}
      </p>
      <div className="call-card__actions">
        <button type="button" className="btn" onClick={onReport} disabled={!view.token}>
          I called. Report what happened
        </button>
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function Report({ pending, onDone, onClose }: { pending: Pending; onDone: (token: string, held: boolean) => void; onClose: () => void }) {
  const [state, action, busy] = useActionState<ReportState, FormData>(reportCall, {});
  const [outcome, setOutcome] = useState<Outcome | "">("");
  const [position, setPosition] = useState<Position | "">("");
  const [length, setLength] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);
  useEffect(() => {
    if (state.done) onDone(pending.token, Boolean(state.held));
  }, [state, pending.token, onDone]);

  const spoke = outcome === "SPOKE";
  const quoted = spoke && position === "YES";
  return (
    <form action={action} className="call-card">
      <h2 id="call-dialog-title" tabIndex={-1} ref={heading}>
        What happened when you called {pending.memberName}?
      </h2>
      <p className="meta">About {pending.about}</p>
      <input type="hidden" name="token" value={pending.token} />
      <input type="hidden" name="office" value={pending.dialed ?? ""} />

      <fieldset className="call-card__group">
        <legend>What happened?</legend>
        {OUTCOMES.map((o) => (
          <label className="check" key={o}>
            <input type="radio" name="outcome" value={o} required checked={outcome === o} onChange={() => setOutcome(o)} />
            <span>{OUTCOME_LABELS[o]}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="call-card__group" hidden={!spoke} disabled={!spoke}>
        <legend>Did the office give a position or a reason for the vote?</legend>
        {POSITIONS.map((p) => (
          <label className="check" key={p}>
            <input type="radio" name="position" value={p} required={spoke} checked={position === p} onChange={() => setPosition(p)} />
            <span>{POSITION_LABELS[p]}</span>
          </label>
        ))}
      </fieldset>

      <div className="field call-card__group" hidden={!quoted}>
        <label htmlFor="call-reason">What did they say?</label>
        <textarea
          id="call-reason"
          name="reason"
          rows={4}
          maxLength={REASON_MAX}
          disabled={!quoted}
          aria-describedby="call-reason-help"
          onChange={(e) => setLength(e.target.value.length)}
        />
        <p id="call-reason-help" className="label call-card__help">
          Do not name the person you spoke to. A person reads this before it is shown. {REASON_MAX - length} characters left.
        </p>
      </div>

      <p className="call-card__help label" role={state.error ? "alert" : undefined}>
        {state.error ?? "No account, name or phone number is asked for or kept."}
      </p>
      <div className="call-card__actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Sending…" : "Send report"}
        </button>
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          Not now
        </button>
      </div>
    </form>
  );
}

/** The button that opens the call card. `context` names the vote for screen readers where many buttons share a page. */
export function CallButton({ info, context }: { info: CallInfo; context?: string }) {
  const open = useCall();
  return (
    <button type="button" className="btn btn--quiet" onClick={() => open(info)}>
      Call about this vote
      {context && <span className="visually-hidden">: {context}</span>}
    </button>
  );
}
