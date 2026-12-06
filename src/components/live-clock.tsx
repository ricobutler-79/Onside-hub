'use client';

import { useEffect, useState } from 'react';

/**
 * Ticking time and date on the ID card. A moving clock shows the card is live,
 * not a screenshot. Nothing is fetched: the clock only reads the device's time.
 */
export function LiveClock() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);

  return (
    <div className="id-live" aria-live="off">
      <span className="id-live-dot" aria-hidden="true" />
      <span>
        <strong>{now ? now.toLocaleTimeString('en-GB') : '--:--:--'}</strong>
        {now ? now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : ''}
      </span>
    </div>
  );
}
