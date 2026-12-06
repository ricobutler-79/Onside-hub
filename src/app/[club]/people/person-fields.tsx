// The person form fields, shared by "Add person" and the edit form on a record.
import { Field } from '@/components/ui';
import { workAreaLabels } from '@/lib/labels';
import type { Person } from '@/lib/types';

export function PersonFields({ person }: { person?: Person }) {
  return (
    <>
      <div className="form-row">
        <Field label="First name">
          <input name="first_name" defaultValue={person?.first_name} maxLength={80} required />
        </Field>
        <Field label="Last name">
          <input name="last_name" defaultValue={person?.last_name} maxLength={80} required />
        </Field>
      </div>
      <Field label="Job title" hint="e.g. Wraparound Activity Leader">
        <input name="job_title" defaultValue={person?.job_title ?? ''} maxLength={120} />
      </Field>
      <div className="form-row">
        <Field label="Email">
          <input name="email" type="email" defaultValue={person?.email ?? ''} maxLength={254} />
        </Field>
        <Field label="Phone">
          <input name="phone" type="tel" defaultValue={person?.phone ?? ''} maxLength={30} />
        </Field>
      </div>
      <div className="form-row">
        <Field label="Work area">
          <select name="work_area" defaultValue={person?.work_area ?? ''}>
            <option value="">Not set</option>
            {Object.entries(workAreaLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Setting" hint="The school or club they work at">
          <input name="setting" defaultValue={person?.setting ?? ''} maxLength={80} />
        </Field>
      </div>
      <Field label="Start date">
        <input name="start_date" type="date" defaultValue={person?.start_date ?? ''} />
      </Field>
    </>
  );
}
