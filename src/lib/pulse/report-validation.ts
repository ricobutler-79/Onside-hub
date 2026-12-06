// Validation for Pulse weekly reports — ported from Onside Hub v1 (lib/report-validation.ts).
import { z } from 'zod';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

const reportCellSchema = z.object({
  booked: z.number({ error: 'Enter a whole number of bookings.' })
    .finite('Enter a whole number of bookings.')
    .int('Enter a whole number of bookings.')
    .min(0, 'Bookings cannot be negative.')
    .max(100000, 'Bookings cannot exceed 100,000.'),
  capacity: z.number({ error: 'Enter a whole number for capacity, or leave it unspecified.' })
    .finite('Enter a whole number for capacity.')
    .int('Enter a whole number for capacity.')
    .min(1, 'Capacity must be at least 1, or left unspecified.')
    .max(100000, 'Capacity cannot exceed 100,000.')
    .nullable(),
  closed: z.literal(true).optional(),
  // v1 only allowed *.onsidelive.co.uk; any club can now use its own booking site over https.
  url: z.string().url('Enter a valid register link.').optional()
    .refine(value => !value || value.startsWith('https://'), 'Register links must use https.'),
}).refine(cell=>!cell.closed || (cell.booked===0 && cell.capacity===null && !cell.url), 'A closed day cannot contain bookings, capacity or a register link.');

// A label is not an activity identifier: booking reports can contain several
// separate source rows with the same name. Keep every row and its figures.
export const reportRowsSchema = z.array(z.object({
  name: z.string().trim().min(1, 'Enter an activity name.').max(100, 'Use 100 characters or fewer.')
    .refine(value => !/^\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\.?)?$/i.test(value), 'This field contains a session time. Reload the dashboard and upload the original report with its Club column.'),
  group: z.enum(['Breakfast', 'After school', 'Late club']),
  gross: z.number({ error: issue => issue.input === undefined ? 'Enter the gross sales amount.' : 'Enter a valid gross sales amount.' })
    .finite('Enter a valid gross sales amount.')
    .min(0, 'Gross sales cannot be negative.')
    .max(10000000, 'Gross sales cannot exceed £10,000,000.'),
  days: z.array(reportCellSchema).length(5, 'Include exactly five days, Monday to Friday.'),
})).min(1, 'Add at least one activity.').max(100, 'A report can contain up to 100 activities.');

export const reportSchema = z.object({
  id: z.string().min(1).max(100),
  setting: z.string().trim().min(1, 'Enter the setting name.').max(80, 'Use 80 characters or fewer.'),
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a valid week commencing date.')
    .refine(value => {
      const date = new Date(value + 'T12:00:00Z');
      return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && date.getUTCDay() === 1;
    }, 'Choose a Monday for the week commencing date.'),
  dateConfirmed: z.boolean(),
  notes: z.string().max(4000, 'Use 4,000 characters or fewer.'),
  revision: z.string().max(100),
  updatedAt: z.string(),
  rows: reportRowsSchema,
});

/** Format both whole-report and rows-only validation failures for the import UI. */
export function formatReportValidationError(error: z.ZodError, rows?: readonly { name?: string }[]): string {
  const fields: Record<string, string> = {
    id: 'Report', setting: 'Setting', week: 'Week commencing', dateConfirmed: 'Week confirmation',
    notes: 'Manager notes', revision: 'Report revision', updatedAt: 'Update time', rows: 'Activities',
    name: 'Activity name', group: 'Session type', gross: 'Gross sales', days: 'Days',
    booked: 'Bookings', capacity: 'Capacity', url: 'Register link',
  };
  return [...new Set(error.issues.map(issue => {
    const path = issue.path[0] === 'rows' ? issue.path.slice(1) : issue.path;
    const rowIndex = typeof path[0] === 'number' ? path[0] : null;
    if (rowIndex === null) {
      const field = fields[String(issue.path[0])] || 'Activities';
      return `${field}: ${issue.message}`;
    }
    const suppliedName = rows?.[rowIndex]?.name;
    const name = typeof suppliedName === 'string' ? suppliedName.trim().replace(/\s+/g, ' ') : '';
    const shortName = name.length > 60 ? name.slice(0, 57) + '…' : name;
    const rowLabel = `Row ${rowIndex + 1}${shortName ? ` (“${shortName}”)` : ''}`;
    const fieldKey = String(path[path.length - 1]);
    const field = fields[fieldKey] || 'Activity';
    const day = path[1] === 'days' && typeof path[2] === 'number' ? DAY_NAMES[path[2]] : undefined;
    return `${rowLabel}, ${day ? day + ' ' : ''}${field.toLowerCase()}: ${issue.message}`;
  }))].join(' ');
}
