// Caminhos do próprio SDK. O código do painel escolhe apenas o nome do ícone.
export const icons = {
  more:['Mais ações','M4 12h.2 M12 12h.2 M20 12h.2'],
  reset:['Restaurar','M4 4v6h6 M4 10a8.3 8.3 0 1 1 1 7'],
  zoomIn:['Ampliar','M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6 M7 10h6 M10 7v6'],
  zoomOut:['Reduzir','M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6 M7 10h6'],
  grid:['Grade','M3 3h18v18H3z M9 3v18 M15 3v18 M3 9h18 M3 15h18'],
  crosshair:['Mira','M19.5 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0 M12 1v6 M12 17v6 M1 12h6 M17 12h6'],
  filter:['Filtros','M3 4h18l-7 9v6l-4 2v-8z'],
  info:['Informações','M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 7v.4 M12 11v6'],
  close:['Fechar','M5 5l14 14 M19 5L5 19'],
  plus:['Adicionar','M12 4v16 M4 12h16'],
  minus:['Remover','M4 12h16'],
} as const;

export const extraElements = {
  icon:'button', divider:'span', settings:'div', settingsAction:'div', overflow:'div', tooltip:'span',
  legend:'span', series:'span', seriesToggle:'button',
} as const;

// Executado dentro da mesma VM dos demais componentes. Cada saída passa pela
// validação de nós, atributos e estilos. Nenhum dado do autor é avaliado no DOM.
export const extrasBridge = `
  const icons = ${JSON.stringify(icons)};
  function IconButton({icon,label,title,children,...attrs}) {
    // Compatibilidade com ações de configuração dos painéis anteriores à 2.7.
    if (icon==="settings") {
      return element("settingsAction",{...attrs,"aria-label":label || attrs["aria-label"] || title || "Ajustar painel"},[]);
    }
    if (typeof icon!=="string" || !Object.hasOwn(icons,icon)) {
      throw Error("Ícone desconhecido. Use "+Object.keys(icons).join(", ")+".");
    }
    const [name,d] = icons[icon];
    const caption = label || attrs["aria-label"] || title || name;
    return element("icon",{...attrs,title:title??caption,"aria-label":caption},
      h("svg",{width:15,height:15,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",
        strokeWidth:icon==="more"?3.8:1.75,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true},h("path",{d})));
  }
  function Divider({orientation="vertical",children,...attrs}) {
    if (!["horizontal","vertical"].includes(orientation)) throw Error("Use vertical ou horizontal em Eagle.Divider.");
    return element("divider",{...attrs,role:"separator","aria-orientation":orientation},[]);
  }
  function Legend(props) {
    if (props.items===undefined) return chartComponents.Legend(props);
    const {items,label="Legenda",onChange,children,...attrs}=props;
    if (!Array.isArray(items) || items.length>64) throw Error("Use até 64 itens em Eagle.Legend.");
    if (onChange!=null && typeof onChange!=="function") throw Error("Use uma função em onChange de Eagle.Legend.");
    return element("legend",{role:"group","aria-label":label,...attrs},items.map((entry,i)=>{
      const item=typeof entry==="string" ? {label:entry} : entry;
      if (!item || typeof item.label!=="string" || !item.label.trim()) throw Error("Falta label em Eagle.Legend.");
      const value=String(item.id ?? i), visible=item.visible!==false;
      const color=item.color ?? [theme.info,theme.accent,theme.positive,theme.negative][i%4];
      const marker=h("span",{"aria-hidden":true,"data-eagle-ink":item.colorFrom,style:{backgroundColor:color,
        width:item.shape==="line"?13:7,height:item.shape==="line"?2:7,
        borderRadius:item.shape==="square"?1:6,flexShrink:0}});
      const nodes=[marker,item.label];
      if (item.value!=null) nodes.push(h("b",null,item.value));
      const common={key:value,style:{opacity:visible?1:0.55}};
      return onChange ? element("seriesToggle",{...common,"aria-pressed":visible,disabled:item.disabled,
        onClick:()=>onChange({index:i,value,checked:!visible})},nodes)
        : element("series",common,nodes);
    }));
  }
  function Tooltip(props) {
    const {text,children,...attrs}=props;
    if (text===undefined && !children.length) return chartComponents.Tooltip(props);
    if (!children.length || typeof text!=="string" || !text.trim()) throw Error("Informe text e um filho em Eagle.Tooltip.");
    return element("tooltip",{...attrs,title:text},children);
  }
  function Settings({label,children,...attrs}) {
    return element("settings",{...attrs,"aria-label":label || attrs["aria-label"] || "Configurações"},children);
  }
  function OverflowMenu({label,collapseBelow,children,...attrs}) {
    if (collapseBelow!=null) {
      if (!Number.isFinite(collapseBelow) || collapseBelow<0) throw Error("Use uma largura em pixels em collapseBelow.");
      if (data.width>=collapseBelow && !attrs.disabled) return children;
    }
    return element("overflow",{...attrs,"aria-label":label || attrs["aria-label"] || icons.more[0]},children);
  }
`;

export const extrasCSS = `
  [data-eagle-ui=icon], [data-eagle-ui=seriesToggle] {
    display:inline-flex;align-items:center;justify-content:center;flex:none;
    color:var(--eagle-text);padding:3px;border:1px solid transparent;background:transparent
  }
  [data-eagle-ui=icon] {width:24px;height:24px;color:var(--eagle-muted)}
  [data-eagle-ui=icon]:is(:hover,[aria-pressed=true],[aria-expanded=true]) {
    color:var(--eagle-accent);background:var(--eagle-surface);border-color:var(--eagle-border)
  }
  [data-eagle-ui=divider] {display:block;flex:none;background:var(--eagle-border)}
  [data-eagle-ui=divider][aria-orientation=vertical] {width:1px;height:16px;align-self:center}
  [data-eagle-ui=divider][aria-orientation=horizontal] {width:100%;height:1px}
  [data-eagle-ui=legend], [data-eagle-ui=series], [data-eagle-ui=seriesToggle] {
    display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;overflow-wrap:anywhere;line-height:1.35
  }
  [data-eagle-ui=seriesToggle][aria-pressed=false] {text-decoration:line-through}
  [data-eagle-ui=tooltip] {display:inline-flex;align-items:center}
  .eagle-popup {
    position:absolute;z-index:100;top:0;left:0;display:grid;grid-template-columns:minmax(0,1fr);
    padding:5px;gap:4px;width:max-content;max-width:min(310px,100% - 8px);max-height:calc(100% - 8px);
    font-size:12px;line-height:1.4;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;
    background:var(--eagle-surface);color:var(--eagle-text);overflow-wrap:anywhere;
    border:1px solid var(--eagle-border);border-radius:6px;box-shadow:0 6px 16px #0005
  }
  .eagle-popup.settings {padding:8px 10px 11px;gap:8px;min-width:min(190px,100% - 8px)}
  .eagle-popup.settings [data-eagle-ui=select] {justify-content:space-between}
  .eagle-popup.settings [data-eagle-ui=toggle] {gap:8px;min-height:22px}
  .eagle-popup.settings select {min-width:0;background:var(--eagle-background)}
  .eagle-popup.overflow > button {justify-content:start;text-align:start}
  .eagle-popup > header {display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:600}
  .eagle-popup.tooltip {pointer-events:none;z-index:101;font-size:11px;padding:5px 8px;max-width:min(230px,100% - 8px)}
  @container (width < 360px) {
    [data-eagle-ui=icon] {width:22px;height:22px}
    [data-eagle-ui=legend] {gap:3px}
    [data-eagle-ui=seriesToggle] {padding:2px}
  }
`;
