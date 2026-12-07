import { saveIssues } from "@/app/actions";
import { ISSUES } from "@/lib/issues";

/** Tick boxes for the issues a visitor follows. Works without JavaScript. */
export function IssuePicker({ chosen, back }: { chosen: string[]; back?: "digest" }) {
  return (
    <form action={saveIssues} className="issues">
      {back && <input type="hidden" name="back" value={back} />}
      <fieldset>
        <legend className="visually-hidden">Issues you follow</legend>
        <ul className="issues__list">
          {ISSUES.map((i) => (
            <li key={i.slug}>
              <label className="check">
                <input type="checkbox" name="issue" value={i.slug} defaultChecked={chosen.includes(i.slug)} />
                <span>{i.label}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <button type="submit" className="btn">
        Save issues
      </button>
    </form>
  );
}
