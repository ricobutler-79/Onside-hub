// "Background checks" panel on a person's record (HR managers and owners only).
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { Panel, Pill } from '@/components/ui';
import { formatDate } from '@/lib/labels';
import {
  describeScreening,
  isOpenScreening,
  zincCheckName,
  zincCheckTone,
  type ScreeningRow,
} from '@/lib/zinc-labels';
import {
  cancelBackgroundCheck,
  recordDbsFromZinc,
  refreshBackgroundCheck,
  saveZincReport,
  sendBackgroundCheck,
} from '../zinc-actions';

export function BackgroundChecks({
  clubSlug,
  personId,
  personName,
  personEmail,
  packageName,
  requests,
  dbsAlreadyVerified,
}: {
  clubSlug: string;
  personId: string;
  personName: string;
  personEmail: string | null;
  packageName: string | null;
  requests: ScreeningRow[];
  dbsAlreadyVerified: boolean;
}) {
  const hidden = (screeningId?: string) => (
    <>
      <input type="hidden" name="club" value={clubSlug} />
      <input type="hidden" name="person_id" value={personId} />
      {screeningId && <input type="hidden" name="screening_id" value={screeningId} />}
    </>
  );
  const hasOpen = requests.some(isOpenScreening);

  return (
    <Panel title="Background checks" description="DBS, right to work and other checks through Zinc.">
      {requests.map((r) => {
        const state = describeScreening(r);
        return (
          <div className="reference" key={r.id}>
            <div className="button-row">
              <strong>{r.package_name}</strong>
              <Pill tone={state.tone}>{state.label}</Pill>
            </div>
            <span className="muted small">
              Sent {formatDate(r.requested_at)}
              {r.last_synced_at && ` · updated ${formatDate(r.last_synced_at)}`}
            </span>

            {r.checks.length > 0 && (
              <div className="button-row">
                {r.checks.map((c, i) => (
                  <Pill key={`${c.type}-${i}`} tone={zincCheckTone(c.status)}>
                    {zincCheckName(c.type)}: {c.status.replace(/-/g, ' ')}
                  </Pill>
                ))}
              </div>
            )}

            {r.dbs_certificate_number && (
              <dl className="facts small">
                <dt>DBS certificate</dt>
                <dd>{r.dbs_certificate_number}</dd>
                <dt>Issued</dt>
                <dd>{formatDate(r.dbs_issued_on)}</dd>
                {r.dbs_level && (
                  <>
                    <dt>Level</dt>
                    <dd>{r.dbs_level}</dd>
                  </>
                )}
              </dl>
            )}

            <div className="button-row">
              {r.provider_request_id && (
                <form action={refreshBackgroundCheck}>
                  {hidden(r.id)}
                  <button className="button secondary small" type="submit">
                    <RefreshCw size={14} aria-hidden="true" /> Refresh
                  </button>
                </form>
              )}
              {r.report_url && (
                <a className="button secondary small" href={r.report_url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink size={14} aria-hidden="true" /> Open in Zinc
                </a>
              )}
              {r.provider_request_id && !isOpenScreening(r) && r.status !== 'cancelled' && (
                <form action={saveZincReport}>
                  {hidden(r.id)}
                  <button className="button secondary small" type="submit">Save report to documents</button>
                </form>
              )}
              {r.dbs_certificate_number && r.result !== 'consider' && !dbsAlreadyVerified && (
                <form action={recordDbsFromZinc}>
                  {hidden(r.id)}
                  <button className="button accent small" type="submit">
                    <ShieldCheck size={14} aria-hidden="true" /> I’ve reviewed it – record DBS check
                  </button>
                </form>
              )}
              {isOpenScreening(r) && (
                <form action={cancelBackgroundCheck}>
                  {hidden(r.id)}
                  <button className="button secondary small" type="submit">Cancel</button>
                </form>
              )}
            </div>
          </div>
        );
      })}

      <div className="panel-body">
        {!packageName ? (
          <p className="muted small">Zinc isn’t connected yet. The club owner can connect it in Team &amp; access.</p>
        ) : hasOpen ? (
          <p className="muted small">Zinc sends updates here automatically as the checks progress.</p>
        ) : !personEmail ? (
          <p className="muted small">Add {personName}’s email address to send background checks.</p>
        ) : (
          <form className="form" action={sendBackgroundCheck}>
            {hidden()}
            <label className="checkbox">
              <input type="checkbox" name="confirm" value="yes" required />
              <span>
                {personName}’s name and email ({personEmail}) are correct, and they’ve had a conditional offer or passed
                interview. Zinc will email them and charge the <strong>{packageName}</strong> package.
              </span>
            </label>
            <div className="button-row">
              <button className="button accent small" type="submit">Send background checks</button>
            </div>
          </form>
        )}
      </div>
    </Panel>
  );
}
