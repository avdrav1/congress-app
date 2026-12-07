"use client";

import { useActionState } from "react";
import { subscribe, type SubscribeState } from "@/app/actions";

export function SubscribeForm() {
  const [state, action, pending] = useActionState<SubscribeState, FormData>(subscribe, {});
  const helpId = "subscribe-help";

  if (state.done) {
    return (
      <p className="lead" role="status">
        Check your inbox. The digest starts once you open the link in the message we just sent.
      </p>
    );
  }
  return (
    <form action={action} className="lookup">
      <div className="lookup__row">
        <div className="field">
          <label htmlFor="email">Email address</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={state.email ?? ""}
            aria-invalid={state.error ? true : undefined}
            aria-describedby={helpId}
            required
            maxLength={254}
          />
        </div>
        <button type="submit" className="btn btn--primary" disabled={pending}>
          {pending ? "Sending…" : "Email me the digest"}
        </button>
      </div>
      <p id={helpId} className="lookup__help label" role={state.error ? "alert" : undefined}>
        {state.error ?? "One email a week. Every message has a link to stop."}
      </p>
    </form>
  );
}
