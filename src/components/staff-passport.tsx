// The staff passport: one icon per requirement, green when achieved and red when not.
import { Briefcase, Check, FileCheck, Fingerprint, HeartPulse, ShieldCheck, Syringe, Utensils, X } from 'lucide-react';
import { fullyCompliant, type PassportItem, type PassportKey } from '@/lib/compliance';
import { formatDate } from '@/lib/labels';

const icons: Record<PassportKey, typeof Check> = {
  identity: Fingerprint,
  right_to_work: Briefcase,
  dbs: FileCheck,
  safeguarding: ShieldCheck,
  first_aid: HeartPulse,
  allergy: Syringe,
  food_hygiene: Utensils,
};

function detail(item: PassportItem): string {
  switch (item.state) {
    case 'verified': return 'Verified';
    case 'not_verified': return 'Not verified';
    case 'valid': return item.date ? `Valid · ${formatDate(item.date)}` : 'No expiry';
    case 'expired': return `Expired ${formatDate(item.date)}`;
    case 'missing': return 'Not achieved';
    case 'not_required': return 'Not required';
  }
}

/** Full passport for a person's record. */
export function StaffPassport({ items }: { items: PassportItem[] }) {
  const ok = fullyCompliant(items);
  const missing = items.filter((item) => !item.ok).length;
  return (
    <section className={`passport ${ok ? 'is-good' : 'is-bad'}`} aria-label="Staff passport">
      <div className="passport-head">
        <span className="passport-seal">{ok ? <Check size={22} aria-hidden="true" /> : <X size={22} aria-hidden="true" />}</span>
        <div>
          <h2>Staff passport</h2>
          <p>{ok ? 'Fully compliant' : `${missing} ${missing === 1 ? 'item' : 'items'} to sort`}</p>
        </div>
      </div>
      <ul className="passport-items">
        {items.map((item) => {
          const Icon = icons[item.key];
          return (
            <li key={item.key} className={`passport-item ${item.state === 'not_required' ? 'is-na' : item.ok ? 'is-good' : 'is-bad'}`}>
              <span className="passport-icon"><Icon size={20} aria-hidden="true" /></span>
              <strong>{item.label}</strong>
              <small>{detail(item)}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Row of small icons for lists. */
export function PassportIcons({ items }: { items: PassportItem[] }) {
  return (
    <span className="passport-row">
      {items.map((item) => {
        const Icon = icons[item.key];
        return (
          <span key={item.key} className={`passport-mini ${item.state === 'not_required' ? 'is-na' : item.ok ? 'is-good' : 'is-bad'}`} title={`${item.label}: ${detail(item)}`}>
            <Icon size={14} aria-hidden="true" />
            <span className="visually-hidden">{item.label}: {detail(item)}. </span>
          </span>
        );
      })}
    </span>
  );
}
