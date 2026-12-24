import { useDelivery } from '../monitor/delivery.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { historyPilot, useChartRange } from '../chart/historyPilot.ts';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { ChartSymbolSearch } from '../chart/ChartSymbolSearch.tsx';
import type { SearchAsset } from '../assetSearch.ts';
import { priceBarDate } from './marketHistory.ts';
import { ALL_MONTHS, MONTH_NAMES, SEASONALITY_ROW, SEASONALITY_STYLES, seasonalityModelLabel, seasonalityPlot, seasonalityShape } from './seasonality.ts';
import type { SeasonalityCloses, SeasonalityModel, SeasonalityPlot, SeasonalitySettings, SeasonalityShape, SeasonalityStyle } from './seasonality.ts';

// O desenho vive num quadro de 100 × 100 esticado pelo CSS; os rótulos ficam em HTML
// ao lado dele, senão esticariam junto quando o gráfico cresce para o lado.
const BOX = 100;
const windowColor = { 20: 'var(--muted)', 10: 'var(--gold)', 5: 'var(--market-positive)' } as const;

function niceStep(span: number) {
  // Seis divisões no vão inteiro: com a escala simétrica, quatro deixavam metade do desenho vazio.
  const raw = span / 6 || 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map(factor => factor * magnitude).find(step => step >= raw) ?? magnitude * 10;
}

/** Escala simétrica: o que cabe para cima cabe para baixo, então o zero fica no meio da caixa. */
function useScale(plot: SeasonalityPlot) {
  return useMemo(() => {
    const peak = Math.max(0, ...plot.series.flatMap(series => series.values).map(Math.abs));
    const step = peak === 0 ? .01 : Math.max(.00001, niceStep(peak * 2));
    const divisions = Math.max(1, Math.ceil(peak / step));
    const max = divisions * step;
    const y = (value: number) => BOX * (max - value) / (max * 2);
    const ticks = Array.from({ length: divisions * 2 + 1 }, (_, index) => (index - divisions) * step);
    // Casas decimais pelo passo, senão o zero sairia como 0,000% ao lado de 2,0%.
    const digits = Math.min(3, Math.max(0, Math.ceil(-Math.log10(step * 100)) + 1));
    return { y, ticks, zero: y(0), labels: ticks.map(value => (value * 100).toFixed(digits) + '%') };
  }, [plot]);
}

/** Tamanho real do desenho, para cada eixo escrever só os rótulos que cabem sem se encavalar. */
function usePlotSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

function Plot({ plot, title, shape }: { plot: SeasonalityPlot; title: string; shape: SeasonalityShape }) {
  const scale = useScale(plot);
  const { ref, width, height } = usePlotSize();
  const slots = plot.labels.length;
  const slot = BOX / slots;
  const center = (index: number) => slot * (index + .5);
  const every = Math.max(1, Math.ceil(slots * 15 / Math.max(width, 1)));
  // O mesmo para os preços, contado em altura; o zero é sempre um dos que ficam, porque a
  // conta parte do meio da escala, onde ele está.
  const zeroTick = (scale.ticks.length - 1) / 2;
  const everyTick = Math.max(1, Math.ceil(scale.ticks.length * 11 / Math.max(height, 1)));
  // Com poucas colunas cabe uma folga entre elas; com os 31 dias do mês, a folga
  // comia a própria coluna e não dava para enxergar nada.
  const span = slot * (slots <= 12 ? .7 : .94);
  const thickness = span / (shape === 'grouped' ? plot.series.length : 1);

  // A escala de preço fica à direita, como na planilha.
  return <div className="seasonality-plot">
    <div className="seasonality-plot-box" ref={ref}>
      <svg viewBox={`0 0 ${BOX} ${BOX}`} preserveAspectRatio="none" role="img" aria-label={`${title}, ${plot.axis}`}>
        {scale.ticks.map(value => <line key={value} className="seasonality-grid"
          x1={0} x2={BOX} y1={scale.y(value)} y2={scale.y(value)} />)}
        <line className="seasonality-zero" x1={0} x2={BOX} y1={scale.zero} y2={scale.zero} />
        {shape === 'lines'
          ? plot.series.map(series => <polyline key={series.window} className="seasonality-line" stroke={windowColor[series.window]}
            points={series.values.map((value, index) => `${center(index)},${scale.y(value)}`).join(' ')} />)
          : plot.series.map((series, group) => series.values.map((value, index) =>
            <rect key={series.window + '-' + index} x={center(index) - span / 2 + thickness * group} width={thickness}
              y={Math.min(scale.zero, scale.y(value))} height={Math.max(.4, Math.abs(scale.y(value) - scale.zero))}
              fill={shape === 'grouped' ? windowColor[series.window]
                : value >= 0 ? 'var(--market-positive)' : 'var(--market-negative)'} />))}
      </svg>
      <div className="seasonality-axis-x" aria-hidden="true">
        {plot.labels.map((label, index) => <span key={label}>{index % every === 0 ? label : ''}</span>)}
      </div>
    </div>
    <div className="seasonality-axis-y" aria-hidden="true">
      {/* O rótulo mais negativo, invisível, é quem dá a largura da coluna: assim a escala encosta
          na margem da caixa e o que sobra fica para o desenho, seja qual for o tamanho do número. */}
      <span className="seasonality-axis-size">{scale.labels[0]}</span>
      {scale.ticks.map((value, index) => Math.abs(index - zeroTick) % everyTick === 0 &&
        <span key={value} style={{ top: scale.y(value) + '%' }}>{scale.labels[index]}</span>)}
    </div>
  </div>;
}

/** As duas listas que o painel e a fileira da watchlist oferecem iguais. */
export const StyleOptions = () => <>
  {SEASONALITY_STYLES.map(style => <option key={style} value={style}>{style === 'bars' ? 'Bars' : 'Line'}</option>)}
</>;

export const MonthOptions = () => <>
  <option value={ALL_MONTHS}>All months</option>
  {MONTH_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
</>;

export function SeasonalityStyleSetting({ settings, onSettings }: {
  settings: SeasonalitySettings; onSettings: (settings: SeasonalitySettings) => void;
}) {
  return <label className="market-extremes-view-setting">Chart
    <select aria-label="Chart" value={settings.style ?? 'bars'}
      onChange={event => onSettings({ ...settings, style: event.currentTarget.value as SeasonalityStyle })}>
      <StyleOptions />
    </select>
  </label>;
}

export function SeasonalityControls({ settings, onSettings, ticker, symbols, onTicker }: {
  settings: SeasonalitySettings; onSettings: (settings: SeasonalitySettings) => void;
  /** O ativo da bandeira, que é o que a caixa mostra. */
  ticker: string;
  symbols: readonly SearchAsset[];
  onTicker: (ticker: string) => void;
}) {
  const [busca, setBusca] = useState<HTMLButtonElement>();
  const [query, setQuery] = useState('');
  return <div className="seasonality-controls">
    {/* A mesma busca do gráfico, com os mesmos ativos da watchlist: escolher aqui muda
        o ativo da bandeira, e as caixas daquela cor vão junto. */}
    <button type="button" className="seasonality-ticker" aria-label="Seasonality ticker"
      title="Search symbol" aria-haspopup="dialog" aria-expanded={!!busca}
      onClick={event => setBusca(busca ? undefined : event.currentTarget)}>{ticker || 'Ticker'}</button>
    <select aria-label="Intra-month month" value={settings.month}
      onChange={event => onSettings({ ...settings, month: Number(event.target.value) })}>
      <MonthOptions />
    </select>
    {busca && <ChartSymbolSearch anchor={busca} query={query} setQuery={setQuery} symbols={symbols}
      selectSymbol={onTicker} onClose={() => { setBusca(undefined); setQuery(''); }} />}
  </div>;
}

/** Um gráfico: o mesmo desenho no painel e na fileira de sazonalidade da watchlist. */
export function SeasonalityChart({ closes, ticker, model, month, style }: {
  closes: SeasonalityCloses; ticker: string; model: SeasonalityModel; month: number; style?: SeasonalityStyle;
}) {
  const plot = useMemo(() => seasonalityPlot(closes, model, month, style), [closes, model, month, style]);
  const title = `${ticker || '—'} · ${seasonalityModelLabel(model, month).toUpperCase()}`;
  const firstYear = Number(Object.keys(closes).sort()[0]?.slice(0, 4));
  const start = plot.range && Math.max(plot.range.start, firstYear);
  return <figure className="seasonality-chart">
    <figcaption>
      <strong>{title}</strong>
      <small>{plot.range && start && start <= plot.range.end ? `${start}-${plot.range.end} · ` : ''}{plot.axis}
        {/* As janelas entram na própria linha do subtítulo, na mesma letra miúda. */}
        {plot.series.length > 1 && <span className="seasonality-legend">
          {plot.series.map(item => <span key={item.window} style={{ color: windowColor[item.window] }}>{item.window}Y</span>)}
        </span>}
      </small>
    </figcaption>
    <Plot plot={plot} title={title} shape={seasonalityShape(plot, style)} />
  </figure>;
}

export function Seasonality({ settings, ticker: escolhido, closes }: {
  settings: SeasonalitySettings;
  /** O ativo da bandeira; o salvo no painel só vale enquanto a cor não tem nenhum. */
  ticker?: string;
  closes?: SeasonalityCloses;
}) {
  const ticker = (escolhido ?? settings.ticker)?.trim().toUpperCase() ?? '';
  const canonical = historyPilot ? historySymbolFor(ticker) : undefined;
  const history = useChartRange(canonical, '1D', canonical ? { end: null, bars: isCryptoSymbol(canonical) ? 7_500 : 5_500 } : undefined);
  useDelivery(isCryptoSymbol(canonical) ? 'crypto' : 'stocks', 'seasonality',
    !canonical ? undefined : history.error ? 'error' : history.bars?.length ?
      (history.incomplete ? 'stale' : 'ok') : history.loading ? undefined : 'partial', history.bars);
  const historicalCloses = useMemo(() => history.bars?.length
    ? { ...closes, ...Object.fromEntries(history.bars.map(bar => [priceBarDate(bar), bar.close])) } : closes,
  [closes, history.bars]);
  if (!historicalCloses || !Object.keys(historicalCloses).length) return <p className="empty-list">
    {history.loading ? 'Loading daily history…' : 'No historical prices for this symbol.'}
    {history.error && <button type="button" onClick={history.retry}>Retry</button>}
  </p>;
  return <div className="seasonality">
    {SEASONALITY_ROW.map(model => <SeasonalityChart key={model} closes={historicalCloses} ticker={ticker}
      model={model} month={settings.month} style={settings.style} />)}
  </div>;
}
