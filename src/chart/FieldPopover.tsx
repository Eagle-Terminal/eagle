import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * Menuzinho ancorado a um controle do Settings, como no Lab. Fica fixo na tela para a rolagem
 * do painel nao corta-lo, acompanha o botao e vira para cima quando nao cabe embaixo.
 */
export function useFieldPopover(width: number, height: number) {
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const open = place !== null;
  const locate = useCallback(() => {
    const button = box.current?.firstElementChild?.getBoundingClientRect();
    if (!button) return;
    const left = Math.max(8, Math.min(button.right - width, window.innerWidth - width - 8));
    const below = button.bottom + 6;
    setPlace({ left, top: below + height > window.innerHeight - 8 ? Math.max(8, button.top - height - 6) : below });
  }, [width, height]);
  const close = useCallback(() => setPlace(null), []);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (!box.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close(); } };
    const node = box.current;
    document.addEventListener('pointerdown', away);
    window.addEventListener('scroll', locate, true);
    window.addEventListener('resize', locate);
    node?.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('scroll', locate, true);
      window.removeEventListener('resize', locate);
      node?.removeEventListener('keydown', escape);
    };
  }, [open, locate, close]);
  const toggle = () => open ? close() : locate();
  return { place, open, box, toggle, close };
}

/** Lista de interruptores que uma linha do Settings abre, como o Events do Lab. */
export function FieldMenu({ label, summary, height = 150, children }: { label: string; summary: string; height?: number; children: ReactNode }) {
  const { place, open, box, toggle } = useFieldPopover(170, height);
  return <span className="chart-field-menu" ref={box}>
    <button type="button" className="chart-field-pick" aria-label={label} aria-expanded={open} onClick={toggle}>{summary}</button>
    {place && <span className="chart-field-pop" style={place} role="group" aria-label={`${label} options`}>{children}</span>}
  </span>;
}
