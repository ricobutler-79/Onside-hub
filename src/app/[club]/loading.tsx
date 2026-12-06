// Shown the instant a link inside the hub is tapped, until the page's data arrives.
// Mirrors the shell so the header doesn't jump.
export default function Loading() {
  return (
    <div className="shell t-brand" aria-busy="true">
      <header className="header">
        <span className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/onside-coaching-reverse.png" alt="" width={2048} height={884} />
          <span className="brand-lockup">
            <strong>Team Hub</strong>
          </span>
        </span>
      </header>
      <div className="section-bar" aria-hidden="true">
        <span className="skeleton pill" />
        <span className="skeleton pill" />
        <span className="skeleton pill" />
        <span className="skeleton pill" />
      </div>
      <main className="main">
        <p className="visually-hidden" role="status">Loading…</p>
        <div className="skeleton heading" />
        <div className="skeleton row" />
        <div className="skeleton block" />
      </main>
    </div>
  );
}
