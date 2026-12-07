import { useCallback, useEffect, useRef, useState } from 'react';

const PICKER_WIDTH = 214;
const PICKER_HEIGHT = 262;

/**
 * Seletor de cor do Lab: grade de 10 × 8 da paleta Material, "+" para uma cor propria,
 * Opacity com controle deslizante e o campo hexadecimal `#RRGGBB` ou `#RRGGBBAA` (Enter aplica).
 */
export const MATERIAL: readonly (readonly string[])[] = [
  ['#FFFFFF', '#E0E0E0', '#BDBDBD', '#9E9E9E', '#757575', '#616161', '#424242', '#303030', '#212121', '#000000'],
  ['#FFCDD2', '#EF9A9A', '#E57373', '#EF5350', '#F44336', '#E53935', '#D32F2F', '#C62828', '#B71C1C', '#880E4F'],
  ['#FFE0B2', '#FFCC80', '#FFB74D', '#FFA726', '#FF9800', '#FB8C00', '#F57C00', '#EF6C00', '#E65100', '#BF360C'],
  ['#FFF9C4', '#FFF59D', '#FFF176', '#FFEE58', '#FFEB3B', '#FDD835', '#FBC02D', '#F9A825', '#F57F17', '#827717'],
  ['#C8E6C9', '#A5D6A7', '#81C784', '#66BB6A', '#4CAF50', '#43A047', '#388E3C', '#2E7D32', '#1B5E20', '#33691E'],
  ['#B2EBF2', '#80DEEA', '#4DD0E1', '#26C6DA', '#00BCD4', '#00ACC1', '#0097A7', '#00838F', '#006064', '#004D40'],
  ['#BBDEFB', '#90CAF9', '#64B5F6', '#42A5F5', '#2196F3', '#1E88E5', '#1976D2', '#1565C0', '#0D47A1', '#0A2463'],
  ['#E1BEE7', '#CE93D8', '#BA68C8', '#AB47BC', '#9C27B0', '#8E24AA', '#7B1FA2', '#6A1B9A', '#4A148C', '#311B92'],
];

/** "#RRGGBB" ou "#RRGGBBAA" → [rgb, alfa 0–100]. */
export function splitColor(value: string): [string, number] {
  const match = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(value.trim());
  if (!match) return ['#000000', 100];
  return ['#' + match[1].toUpperCase(), match[2] ? Math.round(parseInt(match[2], 16) / 255 * 100) : 100];
}

/** Junta cor e opacidade; a 100% devolve `#RRGGBB`, que é o formato que o resto do gráfico já usa. */
export function joinColor(rgb: string, opacity: number): string {
  const clamped = Math.max(0, Math.min(100, Math.round(opacity)));
  const hex = rgb.slice(0, 7).toUpperCase();
  return clamped === 100 ? hex : hex + Math.round(clamped / 100 * 255).toString(16).padStart(2, '0').toUpperCase();
}

/** Fundo xadrez atrás da cor, para a opacidade aparecer no botão. */
export const colorPreview = (value: string) => ({
  backgroundImage: `linear-gradient(${value},${value}),conic-gradient(#4a4a4a 25%,#8d8d8d 0 50%,#4a4a4a 0 75%,#8d8d8d 0)`,
  backgroundSize: '100% 100%,8px 8px',
});

export function ColorPicker({ color, change, label = 'Edit color' }: {
  color: string; change: (color: string) => void; label?: string;
}) {
  const [rgb, opacity] = splitColor(color);
  const [hex, setHex] = useState(color.toUpperCase());
  const pick = (next: string, alpha = opacity) => {
    const value = joinColor(next, alpha);
    setHex(value);
    change(value);
  };
  return <div className="chart-cpick" role="dialog" aria-label={label}>
    <div className="chart-cpick-grid">
      {MATERIAL.flat().map(swatch => <button key={swatch} type="button" aria-label={swatch} title={swatch}
        className={'chart-cpick-swatch' + (swatch === rgb ? ' is-on' : '')} style={{ background: swatch }} onClick={() => pick(swatch)} />)}
    </div>
    <label className="chart-cpick-custom" aria-label="Custom color">+
      <input type="color" value={rgb.toLowerCase()} onChange={event => pick(event.target.value)} />
    </label>
    <div className="chart-cpick-row">
      <span>Opacity</span>
      <input type="range" min={0} max={100} value={opacity} aria-label="Opacity" onChange={event => pick(rgb, Number(event.target.value))} />
      <input type="number" className="chart-cpick-num" min={0} max={100} value={opacity} aria-label="Opacity percentage"
        onChange={event => pick(rgb, Number(event.target.value))} />
      <span>%</span>
    </div>
    <input className="chart-cpick-hex" value={hex} aria-label="Hex color" onChange={event => setHex(event.target.value)}
      onKeyDown={event => {
        if (event.key !== 'Enter') return;
        const value = event.currentTarget.value.trim();
        if (/^#[\da-f]{6}([\da-f]{2})?$/i.test(value)) change(value.toUpperCase());
      }} />
  </div>;
}

/** Linha de cor do Settings: a amostra abre a paleta, como no Lab. */
export function ColorField({ label, value, change }: { label: string; value: string; change: (color: string) => void }) {
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const open = place !== null;
  // A paleta fica fixa na tela para nao ser cortada pela rolagem do Settings, e acompanha o botao.
  const locate = useCallback(() => {
    const button = box.current?.firstElementChild?.getBoundingClientRect();
    if (!button) return;
    const left = Math.max(8, Math.min(button.right - PICKER_WIDTH, window.innerWidth - PICKER_WIDTH - 8));
    const below = button.bottom + 6;
    setPlace({ left, top: below + PICKER_HEIGHT > window.innerHeight - 8 ? Math.max(8, button.top - PICKER_HEIGHT - 6) : below });
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (!box.current?.contains(event.target as Node)) setPlace(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setPlace(null); } };
    document.addEventListener('pointerdown', away);
    window.addEventListener('scroll', locate, true);
    window.addEventListener('resize', locate);
    const node = box.current;
    node?.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('scroll', locate, true);
      window.removeEventListener('resize', locate);
      node?.removeEventListener('keydown', escape);
    };
  }, [open, locate]);
  return <span className="chart-color-field" ref={box}>
    <button type="button" className="chart-color-swatch" aria-label={label} aria-expanded={open} title={value}
      style={colorPreview(value)} onClick={() => open ? setPlace(null) : locate()} />
    {place && <div className="chart-color-pop" style={place}>
      <button type="button" aria-label="Close color picker" onClick={() => setPlace(null)}>×</button>
      <ColorPicker label={label} color={value} change={change} />
    </div>}
  </span>;
}
