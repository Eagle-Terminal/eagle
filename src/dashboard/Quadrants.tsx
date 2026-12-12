/**
 * A grade de quatro células que as caixas de ciclo dividem: a fase de agora acesa,
 * as outras três só com o contorno.
 */
export type QuadrantTone = 'growth' | 'heat' | 'stress' | 'cold';
export type Quadrant = {
  key: string;
  name: string;
  note: string;
  tone: QuadrantTone;
  /** O selo do canto, quando a caixa tem um: Risk on, Risk off. */
  risk?: string;
};

export function Quadrants({ cells, current }: { cells: Quadrant[]; current?: string }) {
  return <div className="quadrants">
    {cells.map(cell =>
      <div key={cell.key} className="quadrant" data-tone={cell.tone} data-current={cell.key === current || undefined}>
        <strong>{cell.name}</strong>
        {cell.risk && <em data-risk={cell.risk.toLowerCase().replace(' ', '-')}>{cell.risk}</em>}
        <small>{cell.note}</small>
      </div>)}
  </div>;
}
