// The editable application form. Plain HTML, so it works without any JavaScript: extra
// experience and qualification rows are revealed with "+ Add another" (nested <details>),
// and experience is put in date order each time the form is saved.
import { Plus } from 'lucide-react';
import { Field } from '@/components/ui';
import {
  DAYS, HISTORY_KINDS, MAX_HISTORY, MAX_QUALIFICATIONS, REFEREES, REFEREE_KINDS,
  historyKindLabels, refereeKindLabels, type ApplicationAnswers,
} from '@/lib/application-form';

export const APPLICATION_SECTIONS = [
  { id: 'about', title: 'About you' },
  { id: 'experience', title: 'Experience' },
  { id: 'qualifications', title: 'Qualifications' },
  { id: 'referees', title: 'Referees' },
  { id: 'statement', title: 'Personal statement' },
  { id: 'confirm', title: 'Confirm' },
] as const;

function Section({ id, intro, children }: { id: (typeof APPLICATION_SECTIONS)[number]['id']; intro?: React.ReactNode; children: React.ReactNode }) {
  const index = APPLICATION_SECTIONS.findIndex((s) => s.id === id);
  return (
    <fieldset className="af-section" id={id}>
      <legend><span className="af-step">{index + 1}</span>{APPLICATION_SECTIONS[index]!.title}</legend>
      {intro && <p className="af-intro">{intro}</p>}
      {children}
    </fieldset>
  );
}

/** Rows after the first few sit behind "+ Add another"; each one reveals the next. */
function More({ from, shown, max, label, row }: { from: number; shown: number; max: number; label: string; row: (i: number) => React.ReactNode }) {
  if (from >= max) return null;
  return (
    <details className="af-more" open={from < shown}>
      <summary><Plus size={15} aria-hidden="true" /> {label}</summary>
      {row(from)}
      <More from={from + 1} shown={shown} max={max} label={label} row={row} />
    </details>
  );
}

export function ApplicationFields({ answers }: { answers: ApplicationAnswers }) {
  const a = answers;
  const shownHistory = Math.max(1, a.history?.length ?? 0);
  const shownQuals = Math.max(1, a.qualifications?.length ?? 0);

  const historyRow = (i: number) => {
    const h = a.history?.[i];
    return (
      <div className="af-entry" key={i}>
        <div className="af-grid is-history">
          <Field label="Type">
            <select name={`history.${i}.kind`} defaultValue={h?.kind ?? 'job'}>
              {HISTORY_KINDS.map((k) => <option key={k} value={k}>{historyKindLabels[k]}</option>)}
            </select>
          </Field>
          <Field label="Employer or school"><input name={`history.${i}.organisation`} defaultValue={h?.organisation} maxLength={120} /></Field>
          <Field label="Job title or course"><input name={`history.${i}.role`} defaultValue={h?.role} maxLength={120} /></Field>
          <Field label="From"><input name={`history.${i}.from`} type="month" defaultValue={h?.from} /></Field>
          <Field label="To"><input name={`history.${i}.to`} type="month" defaultValue={h?.to} /></Field>
        </div>
        <div className="af-ticks">
          <label className="checkbox"><input type="checkbox" name={`history.${i}.current`} defaultChecked={h?.current} /><span>I’m still here</span></label>
          <label className="checkbox"><input type="checkbox" name={`history.${i}.with_children`} defaultChecked={h?.with_children} /><span>Involved working with children</span></label>
        </div>
        <div className="af-grid is-two">
          <Field label="What you did (optional)"><input name={`history.${i}.summary`} defaultValue={h?.summary} maxLength={600} placeholder="Age groups, activities, responsibilities" /></Field>
          <div className="af-leaving"><Field label="Reason for leaving (optional)"><input name={`history.${i}.reason_leaving`} defaultValue={h?.reason_leaving} maxLength={300} /></Field></div>
        </div>
      </div>
    );
  };

  const qualificationRow = (i: number) => {
    const q = a.qualifications?.[i];
    return (
      <div className="af-grid is-qual" key={i}>
        <Field label="Qualification or course"><input name={`qualifications.${i}.title`} defaultValue={q?.title} maxLength={160} placeholder="e.g. FA Level 1, GCSE PE" /></Field>
        <Field label="Level or grade"><input name={`qualifications.${i}.level`} defaultValue={q?.level ?? q?.provider} maxLength={60} placeholder="e.g. Level 2, Pass, 7" /></Field>
        <Field label="When"><input name={`qualifications.${i}.achieved`} type="month" defaultValue={q?.achieved} /></Field>
      </div>
    );
  };

  return (
    <div className="af">
      <nav className="af-nav" aria-label="Sections of the form">
        {APPLICATION_SECTIONS.map((s, i) => <a key={s.id} href={`#${s.id}`}><span>{i + 1}</span>{s.title}</a>)}
      </nav>

      <Section id="about">
        <div className="af-grid is-three">
          <Field label="Phone"><input name="phone" type="tel" autoComplete="tel" defaultValue={a.phone} maxLength={30} /></Field>
          <Field label="Date of birth"><input name="date_of_birth" type="date" autoComplete="bday" defaultValue={a.date_of_birth} /></Field>
          <Field label="Postcode"><input name="postcode" autoComplete="postal-code" defaultValue={a.postcode} maxLength={10} /></Field>
        </div>
        <div className="af-grid is-three">
          <Field label="Address"><input name="address_line1" autoComplete="address-line1" defaultValue={a.address_line1} maxLength={120} /></Field>
          <Field label="Address line 2 (optional)"><input name="address_line2" autoComplete="address-line2" defaultValue={a.address_line2} maxLength={120} /></Field>
          <Field label="Town"><input name="town" autoComplete="address-level2" defaultValue={a.town} maxLength={80} /></Field>
        </div>
        <div className="af-grid is-three">
          <Field label="Emergency contact"><input name="emergency_name" defaultValue={a.emergency_name} maxLength={120} placeholder="Their name" /></Field>
          <Field label="Relationship to you"><input name="emergency_relationship" defaultValue={a.emergency_relationship} maxLength={60} /></Field>
          <Field label="Their phone"><input name="emergency_phone" type="tel" defaultValue={a.emergency_phone} maxLength={30} /></Field>
        </div>
        <div className="af-grid is-three">
          <Field label="Right to work in the UK?">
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
          <Field label="Availability notes (optional)"><input name="availability_notes" defaultValue={a.availability_notes} maxLength={500} placeholder="e.g. term time only" /></Field>
        </div>
        <div className="af-days">
          <span>Days you could work</span>
          <div className="af-pills">
            {DAYS.map((d) => (
              <label key={d}>
                <input type="checkbox" name="days" value={d} defaultChecked={a.days?.includes(d)} />
                <span>{d[0]!.toUpperCase() + d.slice(1, 3)}</span>
              </label>
            ))}
          </div>
        </div>
      </Section>

      <Section id="experience" intro="Jobs, education and volunteering since you left school. Add them in any order; we’ll put them in date order when you save.">
        {historyRow(0)}
        <More from={1} shown={shownHistory} max={MAX_HISTORY} label="Add another" row={historyRow} />
        <Field label="Any gaps of 3 months or more? (optional)" hint="Tell us what you were doing, such as travel, caring or looking for work.">
          <input name="gaps" defaultValue={a.gaps} maxLength={3000} />
        </Field>
      </Section>

      <Section id="qualifications" intro="Coaching badges, first aid, safeguarding, and school or college qualifications.">
        {qualificationRow(0)}
        <More from={1} shown={shownQuals} max={MAX_QUALIFICATIONS} label="Add another" row={qualificationRow} />
      </Section>

      <Section
        id="referees"
        intro="Two people we can ask about you, and they can’t be relatives. Ideally your current or most recent employer. Just left school or college? Choose “Teacher or tutor” and give a teacher who knows you well. We’ll email each of them a short form."
      >
        {Array.from({ length: REFEREES }, (_, i) => {
          const r = a.referees?.[i];
          return (
            <div className="af-entry" key={i}>
              <div className="af-grid is-referee">
                <Field label={`Referee ${i + 1}`}>
                  <select name={`referees.${i}.kind`} defaultValue={r?.kind ?? 'employer'}>
                    {REFEREE_KINDS.map((k) => <option key={k} value={k}>{refereeKindLabels[k]}</option>)}
                  </select>
                </Field>
                <Field label="Their name"><input name={`referees.${i}.name`} defaultValue={r?.name} maxLength={120} /></Field>
                <Field label="Their email"><input name={`referees.${i}.email`} type="email" defaultValue={r?.email} maxLength={254} /></Field>
                <Field label="Workplace or school"><input name={`referees.${i}.organisation`} defaultValue={r?.organisation} maxLength={120} /></Field>
                <Field label="How they know you"><input name={`referees.${i}.relationship`} defaultValue={r?.relationship} maxLength={120} placeholder="e.g. my manager, my PE teacher" /></Field>
                <Field label="Contact before an offer?">
                  <select name={`referees.${i}.contact_before_offer`} defaultValue={r?.contact_before_offer ?? 'yes'}>
                    <option value="yes">Yes</option>
                    <option value="no">Only after an offer</option>
                  </select>
                </Field>
              </div>
            </div>
          );
        })}
        <label className="checkbox af-agree">
          <input type="checkbox" name="referees_consent" defaultChecked={a.referees_consent} />
          <span>I’ve told my referees I’m giving their details, and I agree to Onside contacting them for a reference.</span>
        </label>
      </Section>

      <Section id="statement" intro="Tell us about you in a few short paragraphs: why you want to work with children, your experience of sport, play or childcare (paid or not), and what you’d bring to the team.">
        <Field label="Personal statement">
          <textarea name="statement" defaultValue={a.statement} maxLength={4000} rows={7} />
        </Field>
      </Section>

      <Section id="confirm">
        <label className="checkbox af-agree">
          <input type="checkbox" name="confirm_true" defaultChecked={a.confirm_true} />
          <span>The information I’ve given is true and complete. I understand false or missing information may lead to an offer being withdrawn.</span>
        </label>
        <label className="checkbox af-agree">
          <input type="checkbox" name="confirm_checks" defaultChecked={a.confirm_checks} />
          <span>
            I understand this role works with children, so the club will check my identity, right to work, references and an
            enhanced DBS with barred list check before I start.
          </span>
        </label>
      </Section>
    </div>
  );
}
