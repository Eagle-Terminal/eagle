/** Motor Canvas 2D do Lab, portado de deepvue-clone@3f93d33. O núcleo independe do Eagle e do React. */
export { Chart, createChart, type ChartOptions, type GridMode, type GridStyle, type CrosshairStyle, type MeasurementStyle, type Watermark } from './chart.ts'
export { LAB_DARK_COLORS, LIGHT_COLORS, LIGHT_THEME_COLORS, type ChartColors } from './theme.ts'
export type { WatermarkLine } from './core/layout.ts'
export { Pane, Series, type Fill, type LeftAxis } from './model.ts'
export { HorizontalLine, Primitive, type HorizontalLineStyle, type PrimitiveView } from './primitives.ts'
export { Drawing, newDrawingId } from './drawings/drawing.ts'
export { TOOLS, TOOL_IDS, FIB_LEVELS, CHANNEL_LEVELS, toolDefaults, type ToolDef } from './drawings/tools.ts'
export type { BarInfo, DrawingOptions, DrawingSpec, DrawingStyle, HAlign, LabelPosition, Level, Stroke, ToolId, VAlign } from './drawings/types.ts'
export type { MagnetMode } from './drawings/geometry.ts'
export { heikinAshi, type OhlcPoint } from './core/series.ts'
export { TIME_SCALE_DEFAULTS } from './core/timeScale.ts'
export type {
  Anchor,
  Badge,
  IndicatorLabelMode,
  Band,
  CrosshairEvent,
  Datum,
  LineStyle,
  Marker,
  MarkerShape,
  OhlcDatum,
  PaneOptions,
  PriceBox,
  PriceLine,
  PriceMode,
  PrimitiveEvent,
  LayoutEvent,
  RangeEvent,
  Segment,
  SeriesOptions,
  SeriesType,
  Table,
  TableCell,
  TextLabel,
  ValueDatum,
} from './types.ts'
