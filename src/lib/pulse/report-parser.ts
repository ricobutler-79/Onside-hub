// Pulse weekly report parser — ported from Onside Hub v1 (lib/reports.ts) with
// its behaviour unchanged. It reads the weekly activity table copied from the
// booking website in any of the forms browsers produce (TSV, Markdown, wrapped
// plain text, availability badges, BT/Byfield/Oakley layouts). Every rule here
// is pinned by report-parser.test.ts (v1's own cases): change it only with a
// failing test first.
//
// Removed from v1: the hard-coded settings list and "managed setting" check
// (settings are now the `sites` table) and the Coten End alerts switch (now
// sites.capacity_alerts). Kept: Brookhurst's session rule below.

import { formatReportValidationError, reportRowsSchema } from './report-validation.ts';

export type Group = 'Breakfast' | 'After school' | 'Late club';
export type Cell = { booked: number; capacity: number | null; closed?: true; url?: string };
export type Activity = { name: string; group: Group; days: Cell[]; gross?: number };
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
export const GROUPS: Group[] = ['Breakfast', 'After school', 'Late club'];
export const groupFor = (name: string): Group => /breakfast/i.test(name) ? 'Breakfast' : /late/i.test(name) ? 'Late club' : 'After school';
// Brookhurst's booking export labels Chess as an afternoon club and still
// includes Forest School. Apply the confirmed Pulse corrections consistently
// to saved reports and new imports, without changing the supplied Chess figures.
export function applyPulseSessionRules(setting: string, rows: Activity[]): Activity[] {
  if(setting.trim().toLowerCase()!=='brookhurst')return rows;
  return rows.filter(row=>!/^forest[\s-]*schools?(?:\s+club)?$/i.test(row.name.trim())).map(row=>
    /^chess(?:\s+club)?$/i.test(row.name.trim()) && row.group!=='Breakfast' ? {...row,group:'Breakfast'} : row
  );
}
export function formatWeek(week: string) { return new Date(week+'T12:00:00Z').toLocaleDateString('en-GB', {day:'numeric',month:'short',year:'numeric',timeZone:'Europe/London'}); }
export function summarise(rows: Activity[]) {
  const daily = DAYS.map((_,i)=> rows.reduce((s,r)=>s+r.days[i]!.booked,0));
  const closed = DAYS.map((_, i) => rows.length > 0 && rows.every(row => row.days[i]!.closed));
  const bookings = daily.reduce((a,b)=>a+b,0);
  const capacity = rows.reduce((s,r)=>s+r.days.reduce((a,c)=>a+(c.capacity||0),0),0);
  const bookedWithCapacity = rows.reduce((s,r)=>s+r.days.reduce((a,c)=>a+(c.capacity ? c.booked : 0),0),0);
  const gross = rows.reduce((s,r)=>s+Math.round((r.gross??0)*100),0)/100;
  const alerts = rows.flatMap(r=>r.days.flatMap((c,i)=>c.capacity && c.booked>=c.capacity ? [{name:r.name,day:DAYS[i],...c}] : []));
  return {daily,closed,bookings,capacity,bookedWithCapacity,gross,occupancy:capacity ? bookedWithCapacity/capacity*100 : 0,alerts};
}
export function cellText(c: Cell) { return c.closed ? 'Closed' : c.capacity ? `${c.booked}/${c.capacity}` : String(c.booked); }
export function parseCell(value: string): Cell | null {
  if(!/^\d+(?:\s*\/\s*\d+)?$/.test(value.trim())) return null;
  const [booked = 0, capacity] = value.split('/').map(Number);
  if(booked>100000 || (capacity!==undefined && capacity>100000)) return null;
  // Booking reports use 0/0 for an inactive day with no listed capacity.
  // Keep nonzero/0 intact so row validation identifies it instead of dropping it.
  return {booked,capacity:booked===0 && capacity===0 ? null : capacity ?? null};
}
const cellPattern = /^\d+(?:\s*\/\s*\d+)?$/;
const closedCellPattern = /^(?:closed|[-–—])$/i;
const isDayFigure = (value: string) => cellPattern.test(value) || closedCellPattern.test(value);
const weekdayPattern = /^(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)$/i;
const grossHeadingPattern = /^(?:Totals?|Total\s*\(gross\)|Gross(?: sales)?|Income)$/i;
const liveWeeklyHeadingPattern = /^Currently weekly unit sales\s*\(live\)$/i;
const relativeTimePattern = /^(?:(?:\d+|a|an)\s+)?(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago$/i;
type ClubColumns = { club: number; school: number; session: number; time: number };

function groupForSession(session: string, name: string): Group {
  if(/^Breakfast(?: Club)?$/i.test(session))return 'Breakfast';
  if(/^After School 1(?: Specialist)?$/i.test(session))return 'After school';
  if(/^After School 2$/i.test(session))return 'Late club';
  if(/^Session\s*1$/i.test(session))return 'After school';
  if(/^Session\s*2$/i.test(session))return 'Late club';
  throw new Error(`Check “${name}”: the Session column must identify Breakfast, After School 1, After School 1 Specialist, After School 2, Session1 or Session2.`);
}

type SalesWeekday = (name: string) => number | undefined;

// The booking site copies availability badges alongside booked/capacity figures.
// A comma inside one day cell introduces its text label. Flattened or linked
// badges can also follow the ratio directly, including on the next line.
const labelledCapacityCell = /(^|[\t|])([ ]*\d+ *\/ *\d+) *, *[\p{L}][\p{L} ’'-]*(?=\r?$|[\t|])/gmu;
const availabilityBadge = /(\d+ *\/ *\d+) *(?:\r?\n *)?(?:, *(?:\r?\n *)?)?(filling +up|(?:places?|spaces?) +available|(?:almost|nearly) +full|fully +booked|sold +out|at +capacity|full)(?=$|[\s|£])/gi;

function reportTokens(clean: string, salesWeekday?: SalesWeekday): string[] {
  const tokens: string[] = [];
  // Keeping a badge on the same line as its ratio also preserves the boundary
  // when a plain-text line contains an activity name and just its first day.
  const joined=clean.replace(availabilityBadge,'$1, $2');
  for(const sourceLine of joined.split(/\r?\n/)){
    const source=sourceLine.trim();
    const line=source.replace(labelledCapacityCell,'$1$2').replace(availabilityBadge,'$1');
    if(!line || (!closedCellPattern.test(line)&&/^[\s|:-]+$/.test(line)))continue;
    if(/[\t|]/.test(line)){
      const cells=(line.includes('\t')?line.split('\t'):line.replace(/^\|/, '').replace(/\|$/, '').split('|')).map(part=>part.trim());
      // A delimited cell has a known position. Keep blank weekdays in place.
      if(salesWeekday && cells[0] && cells.at(-1)?.startsWith('£') && !/^totals?$/i.test(cells[0])){
        tokens.push(...cells.map(cell=>cell || '–'));
        continue;
      }
      if(cells.some(cell=>!cell))throw new Error('A table cell is blank. Include a club name and a figure for each weekday; use 0 for a day with no bookings.');
      tokens.push(...cells);
      continue;
    }
    // A plain-text header still supplies column boundaries. Keep its complete
    // weekday sequence so extra or reordered columns can never shift the data.
    const headerDays=[...line.matchAll(/\b(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)\b/gi)];
    if(headerDays.length>=1 && !/[\d£]/.test(line)){
      const first=headerDays[0];const last=headerDays[headerDays.length-1];
      const before=line.slice(0,first!.index).trim();const after=line.slice(last!.index!+last![0].length).trim();
      if(/^Club\s+School\s+Session\s+Time$/i.test(before) && (grossHeadingPattern.test(after)||/^Weekly$/i.test(after))){
        tokens.push('Club','School','Session','Time',...headerDays.map(match=>match[0]),after);
        continue;
      }
      if(/^(?:Activity|Club(?: name)?|Name|Venue\s+Camp)?$/i.test(before) && (!after||grossHeadingPattern.test(after))){
        tokens.push(before,...headerDays.map(match=>match[0]),after);
        continue;
      }
    }
    const weekly=line.match(/^Weekly sales\s+(\d+)$/i);
    if(weekly){tokens.push('Weekly sales',weekly[1]!);continue;}
    const liveWeekly=line.match(/^(Currently weekly unit sales\s*\(live\))\s+(\d+)(?:\s+(.+))?$/i);
    if(liveWeekly){tokens.push(liveWeekly[1]!,liveWeekly[2]!,...(liveWeekly[3]?[liveWeekly[3]]:[]));continue;}
    // Browsers can wrap one copied table row across lines, with several
    // day figures on one line and its gross amount on another.
    const amount=line.match(/^(.*?)\s+(£.*)$/);
    const figureText=(amount?.[1]??line).replace(/(\d)\s*\/\s*(?=\d)/g,'$1/');
    const parts=figureText.trim().split(/\s+/);
    let firstFigure=parts.length;
    while(firstFigure>0&&isDayFigure(parts[firstFigure-1]!))firstFigure--;
    const figures=parts.length-firstFigure;
    const label=parts.slice(0,firstFigure).join(' ');
    if(salesWeekday && amount && !figures){
      tokens.push(label,amount[2]!.trim());
      continue;
    }
    if(figures&&(firstFigure===0||amount||figures>=2||line!==source||salesWeekday?.(label)!==undefined)){
      if(label)tokens.push(label);
      tokens.push(...parts.slice(firstFigure));
      if(amount)tokens.push(amount[2]!.trim());
      continue;
    }
    tokens.push(isDayFigure(figureText)?figureText:line);
  }
  return tokens.filter(Boolean);
}

type IncompleteActivityRow = { activity: Activity & { gross: number }; index: number; figures: Cell[]; message: string };

function restoreActivityDays(missing: IncompleteActivityRow, rows: Activity[], weekdays: number[], totals?: {daily: number[]; gross: number}, weekly?: number) {
  const accounted = summarise(rows);
  if (!totals || !rows.length || Math.round((accounted.gross + missing.activity.gross) * 100) !== Math.round(totals.gross * 100)
    || (weekly !== undefined && weekly !== totals.daily.reduce((sum, booked) => sum + booked, 0))) throw new Error(missing.message);
  const remaining = weekdays.map(day => totals.daily[day]! - accounted.daily[day]!);
  if (remaining.some(booked => booked < 0 || booked > 100_000)) throw new Error(missing.message);
  // A missing cell or a duplicated clipboard number is recoverable only
  // when the full footer and every retained weekday figure reconcile.
  const figures = [...missing.figures];
  if (figures.length < remaining.length) {
    const index = remaining.findIndex((_, index) =>
      figures.every((figure, offset) => figure.booked === remaining[offset < index ? offset : offset + 1]));
    if (index < 0) throw new Error(missing.message);
    figures.splice(index, 0, { booked: remaining[index]!, capacity: null });
  } else {
    const index = figures.findIndex((figure, index) => index > 0
      && figure.booked === figures[index - 1]!.booked
      && figure.capacity === figures[index - 1]!.capacity
      && remaining.every((booked, offset) => booked === figures[offset < index ? offset : offset + 1]!.booked));
    if (index < 0) throw new Error(missing.message);
    figures.splice(index, 1);
  }
  weekdays.forEach((day, index) => { missing.activity.days[day] = figures[index]!; });
  rows.splice(missing.index, 0, missing.activity);
}

export function parseReport(raw: string, setting = '', salesWeekday?: SalesWeekday): {
  rows: Activity[]; warnings: string[]; adjustments?: string[]; bookingTotalsDiffer?: true; recoveredActivity?: string;
} {
  const clean=raw.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/https?:\/\/\S+/g,'').replace(/&(?:nbsp|#x20);/g,' ').replace(/[\u00a0\u202f]/g,' ').replace(/[\u200b\u200e\u200f\ufeff]/g,'').replace(/\\/g,'').replace(/\*\*/g,'');
  const recoverActivityRow = salesWeekday !== undefined;
  let tokens=reportTokens(clean,salesWeekday);
  let clubColumns: ClubColumns | undefined;
  let dayIndices=DAYS.map((_,index)=>index);
  // Recognise a header only as a contiguous sequence of weekday cells, before
  // the first data amount. A club named “Monday” is not itself a table header.
  const firstAmount=tokens.findIndex(token=>token.startsWith('£'));
  const headerStart=tokens.findIndex((token,index)=>{
    if(!weekdayPattern.test(token) || (firstAmount>=0 && index>=firstAmount))return false;
    const next=tokens[index+1]||'';
    if(weekdayPattern.test(next))return true;
    const previous=tokens[index-1]||'';
    return /^(?:activity|club|club name|name|time|session|school|venue camp)$/i.test(previous) && (grossHeadingPattern.test(next)||/^Weekly$/i.test(next));
  });
  if(headerStart>=0){
    let headerEnd=headerStart;
    while(weekdayPattern.test(tokens[headerEnd]||''))headerEnd++;
    const suppliedDays=tokens.slice(headerStart,headerEnd).map(day=>day.slice(0,3).toLowerCase());
    dayIndices=suppliedDays.map(day=>DAYS.findIndex(label=>label.slice(0,3).toLowerCase()===day));
    if(dayIndices.some((day,index)=>day<0 || (index>0 && day<=dayIndices[index-1]!))){
      throw new Error('Use Monday–Friday activity columns in calendar order. Include each open weekday once.');
    }
    const metadataHeadings=tokens.slice(0,headerStart).map(value=>value.toLowerCase().replace(/\s+/g,' '));
    if(metadataHeadings.some(value=>/^(?:school|session|time)$/.test(value))){
      const expected=['club','school','session','time'] as const;
      if(metadataHeadings.length!==expected.length || expected.some(value=>metadataHeadings.filter(heading=>heading===value).length!==1)){
        throw new Error('Include each Club, School, Session and Time column before Monday–Friday. Missing or extra source columns cannot be imported safely.');
      }
      clubColumns={club:metadataHeadings.indexOf('club'),school:metadataHeadings.indexOf('school'),session:metadataHeadings.indexOf('session'),time:metadataHeadings.indexOf('time')};
    }
    if(!grossHeadingPattern.test(tokens[headerEnd]||'') && !(clubColumns && /^Weekly$/i.test(tokens[headerEnd]||'')))throw new Error('Include the activity name, Monday–Friday columns and the £ gross-total column. Extra columns cannot be imported safely.');
    tokens=tokens.slice(headerEnd+1);
  }else if(/^(?:Activity|Club name)$/i.test(tokens[0]||''))tokens=tokens.slice(1);

  const rows: Activity[]=[];
  let pending: string[]=[];
  let suppliedTotals: {daily:number[];gross:number}|undefined;
  let suppliedWeekly: number|undefined;
  let incompleteRow: IncompleteActivityRow|undefined;
  for(let index=0;index<tokens.length;index++){
    const token=tokens[index]!;
    const liveWeekly=Boolean(clubColumns && liveWeeklyHeadingPattern.test(token));
    if(/^Weekly sales$/i.test(token) || liveWeekly){
      if(pending.length)throw new Error('An activity row is incomplete before Weekly sales. Include its reported weekday figures and £ gross total.');
      if(suppliedWeekly!==undefined)throw new Error('More than one weekly sales total was copied. Upload one setting’s activity table at a time.');
      if(!/^\d+$/.test(tokens[index+1]||''))throw new Error('Weekly sales needs a whole-number total.');
      suppliedWeekly=Number(tokens[++index]);
      // The BT live summary may end with its relative update time. Only omit
      // that known footer cell when it is the final cell in the whole paste.
      if(liveWeekly && index+1===tokens.length-1 && relativeTimePattern.test(tokens[index+1]!))index++;
      continue;
    }
    if(!token.startsWith('£')){pending.push(token);continue;}
    const totalRow=/^(?:Totals?|Total\s*\(gross\))$/i.test(pending[0]||'');
    const firstDayCell=pending.findIndex(isDayFigure);
    // Flattened clipboard text can contain just the activity name and its gross.
    let firstFigure=firstDayCell;
    if(clubColumns && !totalRow)firstFigure=4;
    else if(firstDayCell<0 && salesWeekday && !totalRow)firstFigure=pending.length;
    if(firstFigure<1)throw new Error('A club name is missing before the daily figures. Copy the full activity-name column with the report.');
    const labelParts=pending.slice(0,firstFigure);
    let values=pending.slice(firstFigure);
    const name=(clubColumns && !totalRow ? labelParts[clubColumns.club]||'' : labelParts.join(' ')).replace(/\s+/g,' ').replace(/^"(.*)"$/,'$1').trim();
    if(!/[\p{L}]/u.test(name))throw new Error('A club name is missing before the daily figures. Copy the full activity-name column with the report.');
    const columnError = `Check “${name}”: include exactly ${dayIndices.length===5?'five':dayIndices.length} daily figures (${dayIndices.map(i=>DAYS[i]).join(', ')}) followed by its £ gross total. The paste contains ${values.filter(isDayFigure).length} recognised daily figures for this row.`;
    const gross=Number(token.replace(/[£,\s]/g,''));
    if(salesWeekday && !/^£\s*(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(token))throw new Error(`Check the £ gross amount for “${name}”.`);
    const scheduledDay=!totalRow ? salesWeekday?.(name) : undefined;
    if(scheduledDay!==undefined){
      if(gross>0&&!dayIndices.includes(scheduledDay))throw new Error(`“${name}” has sales on ${DAYS[scheduledDay]}. Include that weekday in the report headings.`);
      // The gross belongs to the scheduled day even when the clipboard drops
      // its booking count. Keep the count only when it can be identified.
      const positive=values.filter(value=>(parseCell(value)?.booked??0)>0);
      values=dayIndices.map(day=>day===scheduledDay&&positive.length===1?positive[0]!:'0');
    }else if(salesWeekday && !totalRow && gross===0 && (values.length!==dayIndices.length || !values.every(isDayFigure))){
      // No revenue depends on which empty weekdays a flattened zero-value row lost.
      values=dayIndices.map(()=> '0');
    }
    const canRecover=recoverActivityRow&&headerStart>=0&&!clubColumns&&!totalRow&&!incompleteRow
      &&!suppliedTotals&&suppliedWeekly===undefined&&dayIndices.length===5&&Math.abs(values.length-dayIndices.length)===1
      &&Number.isFinite(gross);
    if((values.length!==dayIndices.length&&!canRecover)||!values.every(isDayFigure))throw new Error(columnError);
    const sourceDays=values.map(value=>closedCellPattern.test(value)?{booked:0,capacity:null,closed:true as const}:parseCell(value));
    if(sourceDays.some(cell=>cell===null))throw new Error(`Check “${name}”: daily bookings and capacities must be whole numbers no greater than 100,000.`);
    const days: Cell[]=DAYS.map(()=>({booked:0,capacity:null,closed:true}));
    if(canRecover){
      incompleteRow={activity:{name,group:groupFor(name),days,gross},index:rows.length,figures:sourceDays as Cell[],message:columnError};
      pending=[];
      continue;
    }
    // A “Session total” line adds up the activities above it. It is not an activity:
    // counting it as one would double the bookings and sales.
    if(/^(?:session|sub)[\s-]*totals?$/i.test(name)){pending=[];continue;}
    dayIndices.forEach((day,column)=>{days[day]=sourceDays[column]!;});
    let group=groupFor(name);
    if(clubColumns && !totalRow){
      if(!labelParts[clubColumns.school] || !/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(labelParts[clubColumns.time]||'')){
        throw new Error(`Check “${name}”: include separate Club, School, Session and Time cells before the weekday figures.`);
      }
      group=groupForSession((labelParts[clubColumns.session]||'').replace(/\s+/g,' '),name);
    }
    if(/^(?:Totals?|Total\s*\(gross\))$/i.test(name)){
      if(suppliedTotals)throw new Error('More than one totals row was copied. Upload one setting’s activity table at a time.');
      if(!Number.isFinite(gross))throw new Error('Totals: enter a valid £ gross amount.');
      suppliedTotals={daily:(days as Cell[]).map(cell=>cell.booked),gross};
    }else{
      if(suppliedTotals || suppliedWeekly!==undefined)throw new Error('An activity appears after the report totals. Copy one complete activity table at a time.');
      rows.push({name,group,days:days as Cell[],gross});
    }
    pending=[];
  }
  if(pending.length)throw new Error('The last activity row is incomplete. Include its club name, reported weekday figures and £ gross total.');
  if(incompleteRow)restoreActivityDays(incompleteRow,rows,dayIndices,suppliedTotals,suppliedWeekly);
  if(!rows.length)throw new Error('No activity rows found. Copy the activity name, reported weekday figures and £ gross total from the report.');
  const validation=reportRowsSchema.safeParse(rows);
  if(!validation.success)throw new Error(formatReportValidationError(validation.error,rows));
  const validatedRows=validation.data;
  const warnings: string[]=[];const summary=summarise(validatedRows);
  const dailyTotalsDiffer=suppliedTotals?.daily.some((value,index)=>value!==summary.daily[index]);
  const weeklyCountDiffers=suppliedWeekly!==undefined&&suppliedWeekly!==summary.bookings;
  if(dailyTotalsDiffer)warnings.push('The supplied daily totals differ from the activity rows. Check all rows before saving.');
  if(suppliedTotals&&Math.abs(suppliedTotals.gross-summary.gross)>.005)warnings.push('The supplied gross total differs from the activity rows.');
  if(weeklyCountDiffers)warnings.push('The supplied weekly sales count differs from the activity rows.');
  // Reconcile against the complete source first. Excluding Forest School from
  // Pulse must not turn a correct source total into an import-blocking warning.
  const pulseRows=applyPulseSessionRules(setting,validatedRows);
  if(!pulseRows.length)throw new Error('No Pulse activities remain after excluding Forest School. Include the other clubs in this report.');
  const adjustments: string[]=[];
  const omitted=DAYS.filter((_,day)=>!dayIndices.includes(day));
  if(omitted.length)adjustments.push('Closed this week: '+omitted.join(', ')+'. Check the reported weekdays before saving.');
  if(pulseRows.length<validatedRows.length)adjustments.push('Forest School is excluded from Pulse bookings and gross sales.');
  if(pulseRows.some(row=>!validatedRows.some(source=>source===row)))adjustments.push('Chess is included in Breakfast. Its weekday figures are unchanged.');
  return {rows:pulseRows,warnings,...(incompleteRow?{recoveredActivity:incompleteRow.activity.name}:{}),...(adjustments.length?{adjustments}:{}),...(dailyTotalsDiffer||weeklyCountDiffers?{bookingTotalsDiffer:true}:{})};
}
export function reportTSV(rows: Activity[]) {
  const openDays=DAYS.map((_,day)=>day).filter(day=>!rows.length||rows.some(row=>!row.days[day]!.closed));
  const header=['Activity',...openDays.map(day=>DAYS[day]),'Total (gross)'];
  return [header,...rows.map(row=>[row.name,...openDays.map(day=>cellText(row.days[day]!)),`£${(row.gross??0).toFixed(2)}`])].map(line=>line.join('\t')).join('\n');
}
