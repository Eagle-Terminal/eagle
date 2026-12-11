import { useEffect, useRef, type HTMLAttributes } from 'react'
import { createChart, type Chart, type ChartOptions } from '../chart.ts'

/**
 * Componente React fino por cima do motor: cria o gráfico num `div` ao montar, entrega a instância
 * em `onChart` e a destrói ao desmontar. Todo o resto (dados, painéis, eventos) é a API do motor.
 */
export interface ChartViewProps extends HTMLAttributes<HTMLDivElement> {
  options?: Partial<ChartOptions>
  onChart: (chart: Chart | null) => void
}

export function ChartView({ options, onChart, ...rest }: ChartViewProps) {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useRef(onChart)
  cb.current = onChart
  const opts = useRef(options)

  useEffect(() => {
    const chart = createChart(ref.current!, opts.current)
    cb.current(chart)
    return () => {
      cb.current(null)
      chart.destroy()
    }
  }, [])

  return <div ref={ref} {...rest} />
}
