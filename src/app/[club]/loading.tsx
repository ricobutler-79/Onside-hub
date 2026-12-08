// Shown the moment someone taps a link in the hub, while the next page's data loads, so the
// hub answers straight away instead of sitting still.
export default function Loading() {
  return (
    <div className="page-loading" role="status" aria-live="polite">
      <span className="page-loading-bar" aria-hidden="true" />
      <div className="page-loading-head" aria-hidden="true" />
      <div className="page-loading-body" aria-hidden="true">
        <span /><span /><span />
      </div>
      <span className="visually-hidden">Loading…</span>
    </div>
  );
}
