import { useEffect, useRef, useState } from 'react';
import type { ChartSettings } from './chartSettings.ts';
import type { DrawingLibrary } from './drawingStorage.ts';
import type { Chart, DrawingSpec, ToolId } from './engine/index.ts';

const EMPTY: DrawingSpec[] = [];
const canSave = (drawing: DrawingSpec) => drawing.type !== 'text' || !!drawing.text.trim();

type UpdateChart = (patch: (current: ChartSettings) => ChartSettings) => Promise<boolean>;
type Editor = { id: string; isNew: boolean };

export function useChartDrawings(
  chart: Chart | null, symbol: string | null, settings: ChartSettings, defaults: DrawingLibrary | undefined, update: UpdateChart,
) {
  const key = symbol ? 'symbol:' + symbol : 'demo';
  const stored = settings.drawingBook?.[key] ?? EMPTY;
  const [tool, setTool] = useState<ToolId | null>(null);
  const [editor, setEditor] = useState<Editor>();
  const [revision, refresh] = useState(0);
  const updater = useRef(update);
  const active = useRef<{ chart: Chart; key: string; pending: number; loaded: boolean;
    /** The saved drawings last loaded, and how the chart writes them: the same ones, though the saved text may differ
     *  (another order of fields, a synchronized copy). */
    source?: DrawingSpec[]; written?: string } | null>(null);

  useEffect(() => { updater.current = update; }, [update]);

  useEffect(() => {
    if (!chart) return;
    const controller = chart.drawings;
    const connection: NonNullable<typeof active.current> = { chart, key, pending: 0, loaded: false };
    active.current = connection;
    controller.setTool(null);
    setTool(null);
    setEditor(undefined);
    const stop = controller.on(event => {
      refresh(value => value + 1);
      if (event.type === 'tool') setTool(event.tool);
      if (event.type === 'edit' || event.type === 'editText') {
        setEditor({ id: event.drawing.id, isNew: event.type === 'editText' && event.isNew });
      }
      if (!connection.loaded || event.type === 'tool' || event.type === 'edit' || event.type === 'editText' ||
          event.type === 'select' || event.type === 'ruler') return;

      const changed = (event.type === 'create' || event.type === 'reorder' ? [event.drawing] : event.drawings).map(item => item.toSpec());
      const order = controller.drawings().map(item => item.id);
      if (event.type === 'create' && !changed.some(canSave)) return;
      const deleted = event.type === 'delete';
      connection.pending++;
      void updater.current(current => {
        const original = current.drawingBook?.[key] ?? EMPTY;
        const byId = new Map(original.map(spec => [spec.id, spec]));
        for (const spec of changed) {
          if (deleted || !canSave(spec)) byId.delete(spec.id);
          else byId.set(spec.id, spec);
        }
        const ordered = order.flatMap(id => {
          const spec = byId.get(id);
          byId.delete(id);
          return spec ? [spec] : [];
        });
        const next = [...ordered, ...byId.values()];
        if (JSON.stringify(original) === JSON.stringify(next)) return current;
        const drawingBook = { ...current.drawingBook };
        if (next.length) drawingBook[key] = next;
        else delete drawingBook[key];
        return { ...current, drawingBook };
      }).finally(() => {
        connection.pending--;
        if (active.current === connection) refresh(value => value + 1);
      });
    });
    return () => { stop(); active.current = null; };
  }, [chart, key]);

  useEffect(() => {
    const connection = active.current;
    if (!chart || !connection || !chart.drawings.pane || connection.pending > 0) return;
    const controller = chart.drawings;
    const local = controller.drawings();
    const write = () => JSON.stringify(controller.drawings().map(item => item.toSpec()).filter(canSave));
    if (connection.loaded) {
      if (controller.busy) return;
      const written = write();
      if (connection.source === stored && connection.written === written || written === JSON.stringify(stored)) return;
    }
    const localById = new Map(local.map(item => [item.id, item.toSpec()]));
    const changed = new Set(localById.keys());
    for (const saved of stored) {
      if (JSON.stringify(localById.get(saved.id)) === JSON.stringify(saved)) changed.delete(saved.id);
      else changed.add(saved.id);
    }
    const selected = connection.loaded ? controller.selected().map(item => item.id) : [];
    const drafts = connection.loaded ? local.map(item => item.toSpec()).filter(spec => !canSave(spec)) : EMPTY;
    controller.load(connection.loaded ? [...stored, ...drafts] : stored, connection.loaded ? changed : undefined);
    controller.selectIds(selected);
    connection.loaded = true;
    connection.source = stored;
    connection.written = write();
    refresh(value => value + 1);
  }, [chart, key, stored, revision]);

  useEffect(() => { chart?.drawings.setFlags(settings.drawings); }, [chart, settings.drawings]);
  useEffect(() => { chart?.drawings.setTimeframe(settings.timeframe); }, [chart, settings.timeframe]);
  useEffect(() => {
    if (!chart) return;
    chart.drawings.overridesFor = kind => defaults?.[kind] ?? {};
  }, [chart, defaults]);

  const drawing = editor && chart?.drawings.find(editor.id);
  function closeEditor() {
    if (drawing && editor?.isNew && !drawing.text.trim()) chart?.drawings.remove([drawing.id]);
    setEditor(undefined);
    chart?.el.focus({ preventScroll: true });
  }
  return { tool, drawing, closeEditor, openEditor: (id: string) => setEditor({ id, isNew: false }) };
}
