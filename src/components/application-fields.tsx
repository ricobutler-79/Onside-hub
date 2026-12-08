// The editable application form. Plain HTML form fields with fixed slots for
// history, qualifications and referees, so it works without any JavaScript.
import { Field } from '@/components/ui';
import { DAYS, MAX_HISTORY, MAX_QUALIFICATIONS, REFEREES, type ApplicationAnswers } from '@/lib/application-form';

export function ApplicationFields({ answers }: { answers: ApplicationAnswers }) {
  const a = answers;
  const history = Array.from({ length: MAX_HISTORY }, (_, i) => a.history?.[i]);
  const quals = Array.from({ length: MAX_QUALIFICATIONS }, (_, i) => a.qualifications?.[i]);
  const shownHistory = Math.max(3, (a.history?.length ?? 0) + 1);
  const shownQuals = Math.max(2, (a.qualifications?.length ?? 0) + 1);

  return (
    <>
      <fieldset className="form-section">
        <legend>About you</legend>
        <div className="form-row">
          <Field label="Phone"><input name="phone" type="tel" autoComplete="tel" defaultValue={a.phone} maxLength={30} /></Field>
          <Field label="Date of birth"><input name="date_of_birth" type="date" autoComplete="bday" defaultValue={a.date_of_birth} /></Field>
        </div>
        <Field label="Address line 1"><input name="address_line1" autoComplete="address-line1" defaultValue={a.address_line1} maxLength={120} /></Field>
        <Field label="Address line 2 (optional)"><input name="address_line2" autoComplete="address-line2" defaultValue={a.address_line2} maxLength={120} /></Field>
        <div className="form-row">
          <Field label="Town"><input name="town" autoComplete="address-level2" defaultValue={a.town} maxLength={80} /></Field>
          <Field label="Postcode"><input name="postcode" autoComplete="postal-code" defaultValue={a.postcode} maxLength={10} /></Field>
        </div>
        <div className="form-row">
          <Field label="Emergency contact name"><input name="emergency_name" defaultValue={a.emergency_name} maxLength={120} /></Field>
          <Field label="Their relationship to you"><input name="emergency_relationship" defaultValue={a.emergency_relationship} maxLength={60} /></Field>
        </div>
        <Field label="Emergency contact phone"><input name="emergency_phone" type="tel" defaultValue={a.emergency_phone} maxLength={30} /></Field>
        <div className="form-row">
          <Field label="Do you have the right to work in the UK?">
            <select name="right_to_work" defaultValue={a.right_to_work ?? ''}>
              <option value="">Choose…</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </Field>
          <Field label="Driving licence">
            <select name="driving_licence" defaultValue={a.driving_licence ?? ''}>
              <option value="">Choose…</option>
              <option value="full">Full</option>
              <option value="provisional">Provisional</option>
              <option value="none">None</option>
            </select>
          </Field>
        </div>
        <div className="field">
          <span>Which days could you work?</span>
          <div className="button-row">
            {DAYS.map((d) => (
              <label key={d} className="checkbox">
                <input type="checkbox" name="days" value={d} defaultChecked={a.days?.includes(d)} />
                <span>{d[0]!.toUpperCase() + d.slice(1, 3)}</span>
              </label>
            ))}
          </div>
        </div>
        <Field label="Anything else about your availability? (optional)">
          <textarea name="availability_notes" defaultValue={a.availability_notes} maxLength={500} />
        </Field>
      </fieldset>

      <fieldset className="form-section">
        <legend>Your experience: work, education and volunteering</legend>
        <p className="muted small">
          Start with the most recent. Include everything since leaving school, so there are no unexplained gaps.
          Leave unused rows empty.
        </p>
        {history.map((h, i) =>
          i < shownHistory ? (
            <div className="entry" key={i}>
              <div className="form-row">
                <Field label="Organisation or school"><input name={`history.${i}.organisation`} defaultValue={h?.organisation} maxLength={120} /></Field>
                <Field label="Role or course"><input name={`history.${i}.role`} defaultValue={h?.role} maxLength={120} /></Field>
              </div>
              <div className="form-row">
                <Field label="From"><input name={`history.${i}.from`} type="month" defaultValue={h?.from} /></Field>
                <Field label="To"><input name={`history.${i}.to`} type="month" defaultValue={h?.to} /></Field>
              </div>
              <div className="button-row">
                <label className="checkbox"><input type="checkbox" name={`history.${i}.current`} defaultChecked={h?.current} /><span>I’m still here</span></label>
                <label className="checkbox"><input type="checkbox" name={`history.${i}.with_children`} defaultChecked={h?.with_children} /><span>This involved working with children</span></label>
              </div>
              <Field label="What you did there (optional)" hint="A sentence or two: the age groups, activities or responsibilities.">
                <textarea name={`history.${i}.summary`} defaultValue={h?.summary} maxLength={600} rows={2} />
              </Field>
              <Field label="Reason for leaving (optional)"><input name={`history.${i}.reason_leaving`} defaultValue={h?.reason_leaving} maxLength={300} /></Field>
            </div>
          ) : null,
        )}
        {shownHistory < MAX_HISTORY && <p className="small muted">Save to add another row.</p>}
        <Field label="Gaps in your history" hint="Explain any time of 3 months or more not covered above, such as travel, caring or looking for work.">
          <textarea name="gaps" defaultValue={a.gaps} maxLength={3000} />
        </Field>
      </fieldset>

      <fieldset className="form-section">
        <legend>Qualifications and training</legend>
        {quals.map((q, i) =>
          i < shownQuals ? (
            <div className="form-row three" key={i}>
              <Field label="Qualification"><input name={`qualifications.${i}.title`} defaultValue={q?.title} maxLength={160} /></Field>
              <Field label="Awarded by"><input name={`qualifications.${i}.provider`} defaultValue={q?.provider} maxLength={120} /></Field>
              <Field label="When"><input name={`qualifications.${i}.achieved`} type="month" defaultValue={q?.achieved} /></Field>
            </div>
          ) : null,
        )}
      </fieldset>

      <fieldset className="form-section">
        <legend>Referees</legend>
        <p className="muted small">
          Two people who can comment on your work, ideally your current or most recent employer. They can’t be relatives.
          We’ll email each of them a short online form to fill in.
        </p>
        {Array.from({ length: REFEREES }, (_, i) => {
          const r = a.referees?.[i];
          return (
            <div className="entry" key={i}>
              <div className="form-row">
                <Field label={`Referee ${i + 1} name`}><input name={`referees.${i}.name`} defaultValue={r?.name} maxLength={120} /></Field>
                <Field label="Email"><input name={`referees.${i}.email`} type="email" defaultValue={r?.email} maxLength={254} /></Field>
              </div>
              <div className="form-row">
                <Field label="Organisation"><input name={`referees.${i}.organisation`} defaultValue={r?.organisation} maxLength={120} /></Field>
                <Field label="How they know you"><input name={`referees.${i}.relationship`} defaultValue={r?.relationship} maxLength={120} /></Field>
              </div>
              <Field label="May we contact them before an offer?">
                <select name={`referees.${i}.contact_before_offer`} defaultValue={r?.contact_before_offer ?? 'yes'}>
                  <option value="yes">Yes</option>
                  <option value="no">No, only after an offer</option>
                </select>
              </Field>
            </div>
          );
        })}
        <label className="checkbox">
          <input type="checkbox" name="referees_consent" defaultChecked={a.referees_consent} />
          <span>I’ve told my referees I’m giving their details, and I agree to Onside contacting them for a reference.</span>
        </label>
      </fieldset>

      <fieldset className="form-section">
        <legend>Your personal statement</legend>
        <p className="muted small">
          This is your chance to tell us about you. A few short paragraphs is plenty. You might cover:
        </p>
        <ul className="muted small prompts">
          <li>why you want to work with children and young people</li>
          <li>your experience of sport, play, coaching or childcare, paid or not</li>
          <li>what you’re like to work with, and what you’d bring to the team</li>
        </ul>
        <Field label="Personal statement" hint="At least a few sentences. You can save and come back to it.">
          <textarea name="statement" defaultValue={a.statement} maxLength={4000} rows={10} />
        </Field>
      </fieldset>

      <fieldset className="form-section">
        <legend>Confirm</legend>
        <label className="checkbox">
          <input type="checkbox" name="confirm_true" defaultChecked={a.confirm_true} />
          <span>The information I’ve given is true and complete. I understand false or missing information may lead to an offer being withdrawn.</span>
        </label>
        <label className="checkbox">
          <input type="checkbox" name="confirm_checks" defaultChecked={a.confirm_checks} />
          <span>
            I understand this role works with children, so the club will check my identity, right to work, references and an
            enhanced DBS with barred list check before I start.
          </span>
        </label>
      </fieldset>
    </>
  );
}
