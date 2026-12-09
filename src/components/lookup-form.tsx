"use client";

import { useActionState } from "react";
import { chooseDistrict, findDistrict, type LookupState } from "@/app/actions";
import { districtLabel } from "@/lib/format";

export function LookupForm() {
  const [state, action, pending] = useActionState<LookupState, FormData>(findDistrict, {});
  const helpId = "lookup-help";

  return (
    <div className="lookup">
      <form action={action} className="lookup">
        <div className="lookup__row">
          <div className="field">
            <label htmlFor="q">Street address or ZIP code</label>
            <input
              id="q"
              name="q"
              type="text"
              autoComplete="street-address"
              defaultValue={state.query ?? ""}
              aria-invalid={state.error ? true : undefined}
              aria-describedby={helpId}
              required
              maxLength={200}
            />
          </div>
          <button type="submit" className="btn btn--primary" disabled={pending}>
            {pending ? "Looking…" : "Find my members"}
          </button>
        </div>
        <p id={helpId} className="lookup__help label" role={state.error ? "alert" : undefined}>
          {state.error ?? (state.choices ? "That ZIP code covers more than one district. Choose yours." : "Used once to find your districts, then discarded. A street address also finds your state legislators.")}
        </p>
      </form>
      {state.choices && (
        <ul className="choices">
          {state.choices.map((c) => (
            <li key={`${c.state}-${c.district}`}>
              <form action={chooseDistrict}>
                <input type="hidden" name="state" value={c.state} />
                <input type="hidden" name="district" value={c.district} />
                <button type="submit" className="btn">
                  {districtLabel(c.state, c.district)}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
