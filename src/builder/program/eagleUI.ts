import { chartComponentsBridge } from './chartSpec.ts';
import { splitBridge } from './splitSpec.ts';
import { extraElements, extrasBridge, extrasCSS } from './uiExtras.ts';

// O validador e os componentes compartilham este conjunto fechado de marcadores.
// Os autores continuam usando apenas JSX e os atributos de estilo já permitidos.
export const eagleElements = {
  ...extraElements,
  panel:'section', card:'section', topbar:'div', toolbar:'div', metric:'span', button:'button', primary:'button',
  toggle:'label', select:'label', spacer:'span', chart:'div', scroll:'div',
} as const;
export const maxChartAreas = 16;

// O código é executado em QuickJS junto com __eagleElement. Os eventos, temas e
// filhos de cada componente percorrem o mesmo caminho que o restante do JSX.
export const eagleUIBridge = `
let __eagleAreaCount = 0;
function __beginEagleLayout() { __eagleAreaCount=0; }
const Eagle = (() => {
  ${chartComponentsBridge}
  const tags = ${JSON.stringify(eagleElements)};
  const h = __eagleElement;
  const element = (kind,attrs,children) => h(tags[kind],{...attrs,"data-eagle-ui":kind},children);
  const container = kind => ({children,...attrs}) => element(kind,attrs,children);
  ${extrasBridge}
  ${splitBridge}

  function ChartArea({children,style,...attrs}) {
    // Sem altura definida pelo workspace, reserve espaço mesmo antes de existir
    // um SVG. Assim o primeiro tamanho não depende da geometria do gráfico.
    const natural = Math.max(180,Math.min(360,Math.round(data.width*0.52)));
    const areaStyle = data.layout.bounded ? style : {flex:"0 0 auto",height:natural,...style};
    if (!children.some(child=>typeof child==="function")) {
      return element("chart",{...attrs,style:areaStyle},children);
    }
    if (children.length!==1) throw Error("Use uma única função como filha de Eagle.ChartArea.");

    // A ordem de criação pode diferir da ordem de exibição. Atribua índices
    // apenas às áreas que realmente integram a árvore enviada ao navegador.
    return {toJSON() {
      const index = __eagleAreaCount++;
      if (index >= ${maxChartAreas}) throw Error("Use até ${maxChartAreas} áreas medidas por painel.");
      const size = data.areas?.[index];
      const width = Math.max(1,size?.width ?? data.width);
      const height = Math.max(1,size?.height ?? (data.height || natural));
      const content = children[0](__eagleLayout(width,height));
      return element("chart",{...attrs,style:areaStyle,"data-eagle-chart":index},content);
    }};
  }

  function Metric({label,value,tone="text",children,bind,colorFrom,...attrs}) {
    if (!Object.hasOwn(theme,tone)) throw Error("Cor de Eagle.Metric ausente no tema: "+tone);
    if (bind!=null) value=state[__bindField(bind)] ?? value;
    const display = value==null ? (children.length ? children : "—")
      : typeof value==="boolean" ? (value ? "Sim" : "Não")
      : typeof value==="number" && !Number.isFinite(value) ? "—" : value;
    return element("metric",attrs,[
      label!=null && h("span",null,label),
      h("strong",{"data-eagle-ink":colorFrom,style:{color:theme[tone]}},display)
    ]);
  }

  function Button({children,label,variant,bind,...attrs}) {
    if (bind!=null) {
      const field=__bindField(bind), change=attrs.onClick, value=attrs.value;
      if (typeof value!=="string" && typeof value!=="number") throw Error("Informe value ao usar bind em Eagle.Button.");
      attrs["aria-pressed"]=state[field]===value;
      attrs.onClick=e=>{state[field]=value;change?.(e)};
    }
    return element(variant==="primary" ? "primary" : "button",attrs,children.length ? children : label);
  }

  function Toggle({label,children,key,style,bind,...attrs}) {
    if (bind!=null) {
      const field=__bindField(bind), change=attrs.onChange;
      attrs.checked=!!(state[field] ?? attrs.checked);
      attrs.onChange=e=>{state[field]=e.checked;change?.(e)};
    }
    return element("toggle",{key,style},[
      h("input",{...attrs,type:"checkbox"}),
      label ?? children
    ]);
  }

  function Select({label,options,children,key,style,bind,...attrs}) {
    if (options!=null && !Array.isArray(options)) throw Error("Use uma lista em options de Eagle.Select.");
    const entries = options==null ? children : options.map(option=>{
      const item = option && typeof option==="object" ? option : {value:option};
      if (!["string","number"].includes(typeof item.value)) throw Error("Opção sem valor em Eagle.Select.");
      return h("option",{value:item.value,disabled:item.disabled},item.label ?? item.value);
    });
    if (bind!=null) {
      const field=__bindField(bind), change=attrs.onChange;
      attrs.value=state[field] ?? attrs.value;
      attrs.onChange=e=>{
        const option=entries.find(x=>String(x?.attrs?.value)===e.value);
        state[field]=option?.attrs?.value ?? e.value;
        change?.(e);
      };
    }
    return element("select",{key,style},[
      label!=null && h("span",null,label),
      h("select",attrs,entries)
    ]);
  }

  return Object.freeze({
    ...chartComponents,
    Card:container("card"), Split,
    Panel:container("panel"), Topbar:container("topbar"), Toolbar:container("toolbar"), ScrollArea:container("scroll"),
    Spacer:container("spacer"), ChartArea, Metric, Button, Toggle, Select,
    IconButton, Divider, Legend, Tooltip, Settings, OverflowMenu,
  });
})();
`;

// Regras locais ao ShadowRoot. Os tokens são herdados ao trocar o tema, sem
// refazer a execução do painel ou alterar cores de séries definidas pelo autor.
export const eagleUICss = `
  ${extrasCSS}
  [data-eagle-ui] {min-width:0;max-width:100%}
  [data-eagle-ui=card] {
    display:flex;flex-direction:column;gap:6px;min-height:0;padding:10px 12px;
    background:var(--eagle-surface);border:1px solid var(--eagle-border);border-radius:5px
  }
  [data-eagle-ui=panel] {
    display:flex;flex-direction:column;container-type:inline-size;width:100%;height:100%;min-height:0;
    font-size:12px;line-height:1.35;color:var(--eagle-text);background:var(--eagle-background)
  }
  [data-eagle-ui=toolbar] {
    display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;flex:none;
    max-height:45%;overflow:auto;scrollbar-width:thin;padding:6px 10px;
    border-bottom:1px solid var(--eagle-border)
  }
  [data-eagle-ui=toolbar] > * {min-width:0;max-width:100%}
  [data-eagle-ui=spacer] {flex:1 1 0}
  [data-eagle-ui=metric], [data-eagle-ui=toggle], [data-eagle-ui=select] {
    display:inline-flex;align-items:center;gap:5px;overflow-wrap:anywhere
  }
  [data-eagle-ui=metric] {color:var(--eagle-muted)}
  [data-eagle-ui=metric] strong {font-variant-numeric:tabular-nums;font-weight:600}
  [data-eagle-ui=toggle] {cursor:pointer}
  [data-eagle-ui=toggle] input {margin:0;flex:none;accent-color:var(--eagle-accent)}
  [data-eagle-ui=select] span {color:var(--eagle-muted)}
  [data-eagle-ui=select] select, [data-eagle-ui=button], [data-eagle-ui=primary] {
    max-width:100%;padding:4px 8px;min-height:26px;overflow-wrap:anywhere
  }
  [data-eagle-ui=button][aria-pressed=true] {
    color:var(--eagle-accent);border-color:var(--eagle-accent);
    background:color-mix(in srgb,var(--eagle-accent) 10%,var(--eagle-background))
  }
  [data-eagle-ui=primary] {
    color:var(--eagle-background);background:var(--eagle-accent);border-color:var(--eagle-accent);font-weight:600
  }
  [data-eagle-ui=chart], [data-eagle-ui=scroll] {flex:1 1 0%;min-height:0;position:relative}
  :host > [data-eagle-ui=chart], :host > [data-eagle-ui=scroll] {height:100%}
  [data-eagle-ui=scroll] {overflow:auto;scrollbar-width:thin}
  [data-eagle-ui=chart] {overflow:hidden;contain:size layout}
  [data-eagle-ui=chart] > svg {display:block;max-width:100%;max-height:100%}
  [data-eagle-ui=chart] > svg:not([width]) {width:100%}
  [data-eagle-ui=chart] > svg:not([height]) {height:100%}
  @container (width < 560px) {
    [data-eagle-ui=toolbar] {gap:4px 8px;padding:4px 7px;font-size:11px}
    [data-eagle-ui=select] select, [data-eagle-ui=button], [data-eagle-ui=primary] {padding:3px 6px;min-height:23px}
  }
  @container (width < 360px) {
    [data-eagle-ui=toolbar] {gap:4px 6px;padding:4px 5px}
    [data-eagle-ui=spacer] {display:none}
  }

  /* A barra do painel mede a linha inteira antes de recolher as ações.
     Menus e dicas abertos fora dela conservam as dimensões do corpo. */
  [data-eagle-ui=topbar] {
    display:flex;align-items:center;gap:6px;flex:none;width:max-content;max-width:none;
    height:100%;font-size:11px;line-height:1.2;white-space:nowrap;color:var(--eagle-text)
  }
  [data-eagle-ui=topbar] > * {flex:none}
  [data-eagle-ui=topbar] [data-eagle-ui=spacer] {display:block;width:4px}
  [data-eagle-ui=topbar] :is([data-eagle-ui=metric],[data-eagle-ui=select],[data-eagle-ui=toggle],[data-eagle-ui=legend],[data-eagle-ui=series],[data-eagle-ui=seriesToggle]) {
    gap:4px;flex-wrap:nowrap;line-height:1.2
  }
  [data-eagle-ui=topbar] :is(button,select) {
    height:19px;min-height:0;padding:1px 5px;border-radius:3px;white-space:nowrap
  }
  [data-eagle-ui=topbar] [data-eagle-ui=select] select {min-height:0;padding:1px 3px}
  [data-eagle-ui=topbar] [data-eagle-ui=toggle] input {width:12px;height:12px;padding:0}
  [data-eagle-ui=topbar] [data-eagle-ui=icon] {width:20px;height:19px;padding:1px}
  [data-eagle-ui=topbar] [data-eagle-ui=divider] {width:1px;height:13px}
`;
