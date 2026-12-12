'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * The swipeable deck around the rota day cards. Tap the card in the middle to turn it over
 * (Enter or Space too); tap a card at the side to bring it to the middle. On a computer the
 * card tilts and catches the light as the pointer moves over it. The dots jump to a day.
 * Display only: no data is loaded here.
 */
export function RotaDeck({ children, labels, label }: { children: ReactNode; labels: string[]; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const deck: HTMLDivElement | null = ref.current;
    if (!deck) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cards = (): HTMLElement[] => Array.from(deck.querySelectorAll<HTMLElement>('.rc-card'));
    let frame = 0;
    let current = -1;

    const settle = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const middle = deck.scrollLeft + deck.clientWidth / 2;
        let best = 0;
        let distance = Infinity;
        cards().forEach((card, i) => {
          const d = Math.abs(card.offsetLeft + card.offsetWidth / 2 - middle);
          if (d < distance) { distance = d; best = i; }
        });
        if (best === current) return;
        if (current >= 0 && 'vibrate' in navigator) navigator.vibrate?.(6);
        current = best;
        setActive(best);
        cards().forEach((card, i) => {
          card.classList.toggle('is-active', i === best);
          if (i !== best) card.classList.remove('is-flipped');
        });
      });
    };

    const bring = (card: HTMLElement) =>
      card.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });

    const turn = (card: HTMLElement) => card.classList.toggle('is-flipped');

    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('a, button')) return;
      const card = target.closest<HTMLElement>('.rc-card');
      if (!card) return;
      if (cards().indexOf(card) !== current) bring(card);
      else turn(card);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = (e.target as HTMLElement).closest<HTMLElement>('.rc-card');
      if (!card) return;
      e.preventDefault();
      bring(card);
      turn(card);
    };

    const flipOf = (e: PointerEvent) => (e.target as HTMLElement).closest<HTMLElement>('.rc-card')?.querySelector<HTMLElement>('.rc-flip') ?? null;
    let tilted: HTMLElement | null = null;
    const clearTilt = () => {
      if (!tilted) return;
      tilted.classList.remove('is-tilting');
      ['--rx', '--ry', '--mx', '--my'].forEach((p) => tilted?.style.removeProperty(p));
      tilted = null;
    };
    const onMove = (e: PointerEvent) => {
      if (reduce || e.pointerType === 'touch') return;
      const flip = flipOf(e);
      if (flip !== tilted) clearTilt();
      if (!flip || flip.closest('.is-flipped')) return;
      const r = flip.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      flip.style.setProperty('--rx', `${((0.5 - y) * 12).toFixed(2)}deg`);
      flip.style.setProperty('--ry', `${((x - 0.5) * 14).toFixed(2)}deg`);
      flip.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      flip.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
      flip.classList.add('is-tilting');
      tilted = flip;
    };

    deck.addEventListener('scroll', settle, { passive: true });
    deck.addEventListener('click', onClick);
    deck.addEventListener('keydown', onKey);
    deck.addEventListener('pointermove', onMove);
    deck.addEventListener('pointerleave', clearTilt);
    settle();
    return () => {
      cancelAnimationFrame(frame);
      deck.removeEventListener('scroll', settle);
      deck.removeEventListener('click', onClick);
      deck.removeEventListener('keydown', onKey);
      deck.removeEventListener('pointermove', onMove);
      deck.removeEventListener('pointerleave', clearTilt);
    };
  }, []);

  const go = (i: number) => {
    const card = ref.current?.querySelectorAll<HTMLElement>('.rc-card')[i];
    card?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  return (
    <>
      <div className="rc-deck" role="list" aria-label={label} ref={ref}>{children}</div>
      <div className="rc-dots" aria-label="Choose a day">
        {labels.map((l, i) => (
          <button key={l} type="button" aria-label={l} aria-current={i === active ? 'true' : undefined} onClick={() => go(i)}>
            <span>{l.slice(0, 1)}</span>
          </button>
        ))}
      </div>
      <p className="rc-tip">Tap the card to turn it over</p>
    </>
  );
}
