// Layout for the signed-out pages: sign-in, two-step setup, password, referee form.
export function Gate({ children }: { children: React.ReactNode }) {
  return (
    <div className="gate">
      <div className="gate-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
      </div>
      <main className="gate-card">{children}</main>
    </div>
  );
}
