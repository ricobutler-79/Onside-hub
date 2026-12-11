// "Background checks" panel on a person's record (HR managers and owners only).
import { ExternalLink, Info, RefreshCw, ShieldCheck } from 'lucide-react';
import { Panel } from '@/components/ui';
import { formatDate } from '@/lib/labels';
import {
  describeScreening,
  isOpenScreening,
  latestLiveScreening,
  renewalDueOn,
  sendBlockedReason,
  zincCheckName,
  zincCheckTone,
  zincIdentityClear,
  type ScreeningRow,
} from '@/lib/zinc-labels';
import {
  attachExistingCheck,
  cancelBackgroundCheck,
  recordDbsFromZinc,
  recordIdentityFromZinc,
  recordRightToWorkFromZinc,
  refreshBackgroundCheck,
  renewBackgroundCheck,
  saveZincReport,
  sendBackgroundCheck,
} from '../zinc-actions';

const sentence = (status: string) => {
  const words = status.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function BackgroundChecks({
  clubSlug,
  personId,
  personName,
  personEmail,
  packageName,
  requests,
  dbsAlreadyVerified,
  rightToWorkAlreadyVerified,
  identityAlreadyVerified = false,
  savedReports = [],
}: {
  clubSlug: string;
  personId: string;
  personName: string;
  personEmail: string | null;
  packageName: string | null;
  requests: ScreeningRow[];
  dbsAlreadyVerified: boolean;
  rightToWorkAlreadyVerified: boolean;
  identityAlreadyVerified?: boolean;
  /** Zinc reports already in this person's documents: a request with one shows "Saved", not the save button. */
  savedReports?: { id: string; uploaded_at: string }[];
}) {
  const hidden = (screeningId?: string) => (
    <>
      <input type="hidden" name="club" value={clubSlug} />
      <input type="hidden" name="person_id" value={personId} />
      {screeningId && <input type="hidden" name="screening_id" value={screeningId} />}
    </>
  );
  const hasOpen = requests.some(isOpenScreening);
  // Any check that hasn't been cancelled: sent, in progress or finished. A new one is never offered on top.
  const hasLive = requests.some((r) => r.status !== 'cancelled');
  const latest = latestLiveScreening(requests);
  const renewalOn = latest && !isOpenScreening(latest) ? renewalDueOn(latest) : null;
  const canRenew = hasLive && sendBlockedReason(requests, true) === null;

  return (
    <Panel title="Background checks" description="DBS, right to work and other checks through Zinc.">
      {requests.map((r) => {
        const state = describeScreening(r);
        return (
          <section className="zinc" key={r.id} aria-label={`Zinc checks: ${r.package_name}`}>
            <header className="zinc-head">
              <span className="zinc-badge" aria-hidden="true"><ShieldCheck size={18} /></span>
              <h3>Zinc background checks</h3>
              {r.provider_request_id && (
                <form action={refreshBackgroundCheck}>
                  {hidden(r.id)}
                  <button className="button secondary small" type="submit">
                    <RefreshCw size={14} aria-hidden="true" /> Refresh status
                  </button>
                </form>
              )}
            </header>
            <p className="zinc-package">
              {r.package_name} · sent {formatDate(r.requested_at)}
              {r.last_synced_at && ` · updated ${formatDate(r.last_synced_at)}`}
            </p>
            <p><span className={`zinc-state is-${state.tone}`}>{state.label}</span></p>

            {r.checks.length > 0 && (
              <ul className="zinc-rows">
                {r.checks.map((c, i) => (
                  <li key={`${c.type}-${i}`}>
                    <span>{zincCheckName(c.type)}</span>
                    <em className={`is-${zincCheckTone(c.status)}`}>{sentence(c.status)} in Zinc</em>
                  </li>
                ))}
              </ul>
            )}

            {r.dbs_certificate_number && (
              <ul className="zinc-rows">
                <li><span>DBS certificate</span><em>{r.dbs_certificate_number}</em></li>
                <li><span>Issued</span><em>{formatDate(r.dbs_issued_on)}</em></li>
                {r.dbs_level && <li><span>Level</span><em>{r.dbs_level}</em></li>}
              </ul>
            )}

            {!isOpenScreening(r) && r.status !== 'cancelled' && r.provider_request_id && (
              <p className="zinc-note"><Info size={16} aria-hidden="true" /> Results returned. Open the report to check the details Zinc supplied before you record anything.</p>
            )}

            <div className="zinc-actions">
              {r.dbs_certificate_number && r.result !== 'consider' && !dbsAlreadyVerified && (
                <form action={recordDbsFromZinc}>
                  {hidden(r.id)}
                  <button className="button zinc-go small" type="submit">
                    <ShieldCheck size={14} aria-hidden="true" /> I’ve reviewed it – record DBS check
                  </button>
                </form>
              )}
              {!identityAlreadyVerified && r.status !== 'cancelled' && zincIdentityClear(r.checks) && (
                <form action={recordIdentityFromZinc}>
                  {hidden(r.id)}
                  <button className="button zinc-go small" type="submit">
                    <ShieldCheck size={14} aria-hidden="true" /> I’ve reviewed it – record ID
                  </button>
                </form>
              )}
              {!rightToWorkAlreadyVerified && r.status !== 'cancelled'
                && r.checks.filter((c) => c.type === 'right-to-work-check').length === 1
                && r.checks.some((c) => c.type === 'right-to-work-check' && c.status === 'clear') && (
                <form action={recordRightToWorkFromZinc}>
                  {hidden(r.id)}
                  <button className="button zinc-go small" type="submit">
                    <ShieldCheck size={14} aria-hidden="true" /> I’ve reviewed it – record right to work
                  </button>
                </form>
              )}
              {r.provider_request_id && !isOpenScreening(r) && r.status !== 'cancelled' && (() => {
                const saved = savedReports.find((d) => Date.parse(d.uploaded_at) >= Date.parse(r.requested_at));
                return saved ? (
                  <a className="button secondary small" href={`/${clubSlug}/people/${personId}/documents/${saved.id}`}>
                    <ShieldCheck size={14} aria-hidden="true" /> Evidence saved – open
                  </a>
                ) : (
                  <form action={saveZincReport}>
                    {hidden(r.id)}
                    <button className="button secondary small" type="submit">Save report to documents</button>
                  </form>
                );
              })()}
              {r.report_url && (
                <a className="zinc-link" href={r.report_url} target="_blank" rel="noopener noreferrer">
                  Open Zinc report <ExternalLink size={14} aria-hidden="true" />
                </a>
              )}
              {isOpenScreening(r) && (
                <form action={cancelBackgroundCheck}>
                  {hidden(r.id)}
                  <button className="button secondary small" type="submit">Cancel</button>
                </form>
              )}
            </div>
          </section>
        );
      })}

      <div className="panel-body">
        {!packageName ? (
          <p className="muted small">Zinc isn’t connected yet. The club owner can connect it in Team &amp; access.</p>
        ) : hasOpen ? (
          <p className="muted small">Press Refresh status to pull the latest from Zinc. All open checks can be refreshed together on the Zinc checks page.</p>
        ) : hasLive ? (
          <p className="zinc-done">
            <ShieldCheck size={16} aria-hidden="true" /> Checks finished. {personName} already has a Zinc check, so
            another can’t be sent from here. That avoids a duplicate email and charge.
            {canRenew && ' A renewal is now due: use the button below.'}
            {renewalOn && !canRenew && <> A renewal can be sent from {formatDate(renewalOn.toISOString())}.</>}
          </p>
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
        {packageName && canRenew && personEmail && (
          <details className="inline-edit zinc-renew">
            <summary>Renewal due: send a new check</summary>
            <form className="form" action={renewBackgroundCheck}>
              {hidden()}
              <p className="muted small">
                This emails {personName} at {personEmail} and Zinc charges the <strong>{packageName}</strong> package again.
                Their earlier check stays on their record.
              </p>
              <label className="checkbox">
                <input type="checkbox" name="confirm" value="yes" required />
                <span>
                  I mean to send a <strong>renewal</strong> check to {personName}, and I know it will be charged.
                </span>
              </label>
              <label className="field">
                <span>Type RENEW to confirm</span>
                <input name="renew_word" autoComplete="off" autoCapitalize="characters" required />
              </label>
              <div className="button-row">
                <button className="button accent small" type="submit">Send renewal check</button>
              </div>
            </form>
          </details>
        )}
        {packageName && !hasLive && (
          <details className="inline-edit">
            <summary>Already started in Zinc? Attach that check</summary>
            <form className="form" action={attachExistingCheck}>
              {hidden()}
              <label className="field">
                <span>Zinc check ID</span>
                <input name="zinc_id" autoComplete="off" minLength={32} maxLength={32} pattern="[A-Za-z0-9]{32}" required />
                <small>32 letters and numbers, from the check’s page in Zinc.</small>
              </label>
              <label className="checkbox">
                <input type="checkbox" name="confirm" value="yes" required />
                <span>This Zinc check is for {personName}.</span>
              </label>
              <div className="button-row">
                <button className="button secondary small" type="submit">Attach check</button>
              </div>
            </form>
          </details>
        )}
      </div>
    </Panel>
  );
}
