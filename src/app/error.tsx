'use client';

// Shown when a page fails unexpectedly. Never displays error details to users;
// the digest lets a developer find the full error in the server logs.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="gate">
      <main className="gate-card">
        <h1>Something went wrong</h1>
        <p>Please try again. If it keeps happening, tell your administrator.</p>
        {error.digest && <p className="small muted">Reference: {error.digest}</p>}
        <button className="button primary" type="button" onClick={reset}>
          Try again
        </button>
      </main>
    </div>
  );
}
