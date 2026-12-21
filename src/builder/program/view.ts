import { validateWidget, widgetCost } from '../../eagle/components.ts';
import type { SDKChartData } from '../../eagle/studies.ts';
import { eagleElements, maxChartAreas } from './eagleUI.ts';
import { chartCost, validateChart } from './chartSpec.ts';
import { validateTopbar } from './topbar.ts';
import { splitOptions } from './splitSpec.ts';
import { dragNames } from './gestures.ts';

export type View = string | {tag:string;attrs:Record<string,unknown>;children:View[]};
const names=(text:string)=>new Set(text.trim().split(/\s+/));
export const events = names(`
  onClick onDoubleClick onContextMenu onChange onInput onKeyDown onKeyUp onBlur onFocus onWheel
  ${dragNames.join(' ')}
  onPointerEnter onPointerLeave onPointerDown onPointerUp onPointerMove onPointerCancel
`);
const html = names(`
  div span p small strong b i em u s mark sub sup abbr time kbd samp cite q blockquote
  label h1 h2 h3 h4 h5 h6 section header footer main aside article nav figure figcaption
  ol ul li dl dt dd hr br wbr pre code button input textarea select optgroup option
  fieldset legend output details summary progress meter table thead tbody tfoot tr th td caption colgroup col
`);
const svg = names(`
  svg g rect circle line polyline polygon path ellipse text tspan title desc
  defs linearGradient radialGradient stop clipPath
`);
const common = names(`
  key title role tabIndex aria-label aria-pressed aria-expanded aria-selected aria-checked aria-live
  aria-hidden aria-disabled aria-current aria-busy aria-atomic aria-sort aria-haspopup aria-orientation
  aria-valuenow aria-valuemin aria-valuemax aria-valuetext aria-roledescription width height
`);
const htmlAttrs = names(`
  type value checked min max step minLength maxLength placeholder disabled readOnly multiple open colSpan rowSpan
  rows cols wrap inputMode label low high optimum dateTime scope span hidden dir start reversed
`);
const svgAttrs = names(`
  viewBox preserveAspectRatio x y x1 y1 x2 y2 cx cy rx ry r points d pathLength
  fill fillOpacity fillRule stroke strokeWidth strokeDasharray strokeDashoffset strokeLinecap strokeLinejoin
  strokeMiterlimit strokeOpacity opacity color textAnchor fontSize fontWeight fontStyle transform transformOrigin
  vectorEffect dominantBaseline alignmentBaseline baselineShift dx dy rotate textLength lengthAdjust letterSpacing
  wordSpacing shapeRendering textRendering paintOrder pointerEvents cursor visibility overflow
  gradientUnits gradientTransform spreadMethod fx fy fr offset stopColor stopOpacity clipPath clipPathUnits clipRule
`);
const styleNames = names(`
  color background backgroundColor backgroundImage backgroundSize backgroundPosition backgroundRepeat
  backgroundOrigin backgroundClip backgroundBlendMode opacity mixBlendMode isolation boxShadow textShadow
  filter backdropFilter clipPath transform transformOrigin transformBox translate rotate scale perspective
  transition transitionDelay transitionDuration transitionProperty transitionTimingFunction
  display position left right top bottom inset insetInline insetBlock insetInlineStart insetInlineEnd insetBlockStart
  insetBlockEnd zIndex visibility overflow overflowX overflowY boxSizing cursor userSelect pointerEvents touchAction
  verticalAlign resize appearance scrollbarWidth scrollbarColor scrollbarGutter scrollSnapType scrollSnapAlign
  scrollPadding scrollMargin scrollBehavior overscrollBehavior
  width minWidth maxWidth height minHeight maxHeight inlineSize minInlineSize maxInlineSize blockSize minBlockSize
  maxBlockSize aspectRatio float clear
  flex flexGrow flexShrink flexBasis flexDirection flexWrap flexFlow order gap rowGap columnGap justifyContent
  justifyItems justifySelf alignContent alignItems alignSelf placeItems placeContent placeSelf
  grid gridArea gridTemplate gridTemplateColumns gridTemplateRows gridTemplateAreas gridColumn gridRow
  gridColumnStart gridColumnEnd gridRowStart gridRowEnd gridAutoRows gridAutoColumns gridAutoFlow
  columns columnCount columnWidth columnRule columnSpan breakInside
  font fontSize fontFamily fontWeight fontStyle fontVariant fontVariantNumeric fontFeatureSettings
  lineHeight letterSpacing wordSpacing textAlign textDecoration textDecorationColor textDecorationLine
  textDecorationStyle textDecorationThickness textUnderlineOffset textTransform textOverflow textIndent
  whiteSpace wordBreak overflowWrap textWrap writingMode textOrientation direction
  borderTopLeftRadius borderTopRightRadius borderBottomLeftRadius borderBottomRightRadius
  outline outlineWidth outlineStyle outlineColor outlineOffset borderCollapse borderSpacing tableLayout
  captionSide emptyCells listStyleType listStylePosition accentColor colorScheme caretColor
  fill fillOpacity fillRule stroke strokeWidth strokeOpacity strokeLinecap strokeLinejoin strokeDasharray
  strokeDashoffset strokeMiterlimit vectorEffect stopColor stopOpacity textAnchor dominantBaseline paintOrder
  shapeRendering textRendering
`);
const inputTypes=names('button number range text search checkbox radio date color time month week datetime-local');
const styleProps=names('style hoverStyle focusStyle');
const resources=names('linearGradient radialGradient clipPath');
const clipShapes=names('rect circle line polyline polygon path ellipse text');
const voidTags=names('input hr br textarea wbr col stop');
const spacing = /^(?:margin|padding|border)(?:(?:Block|Inline)(?:Start|End)?|Top|Right|Bottom|Left)?(?:Width|Style|Color|Radius)?$/;
const resource = /[\\{};@!]|\/\*|(?:url|image|image-set|src|var|attr|paint|element|cross-fade|canvas|env|expression)\s*\(|(?:https?|data|javascript|blob|file)\s*:/i;

// O contexto público para IA acompanha as mesmas listas de validação do motor.
export const jsxReference=[
  'Elementos permitidos no JSX do Eagle — '+[...html].join(', ')+'. SVG — '+[...svg].join(', ')+'.',
  'Atributos comuns — '+[...styleProps,...common,...events].join(', ')+'. HTML — '+[...htmlAttrs].join(', ')+'. SVG — '+[...svgAttrs].join(', ')+'.',
  'Estilos disponíveis — margin, padding, border e variações por lado, '+[...styleNames].join(', ')+'.',
  'Use position static, relative, absolute ou sticky. A família tipográfica vem do Eagle. Para inputs use '+[...inputTypes].join(', ')+'.',
  'hoverStyle e focusStyle são objetos como style. O Eagle aplica esses realces localmente. Em eventos de ponteiro, e.x/e.y e e.width/e.height são pixels do elemento. e.svgX/e.svgY usam as coordenadas do SVG. Há também e.button, e.buttons, e.pointerType, e.shiftKey, e.altKey, e.ctrlKey, e.metaKey e, na roda, e.deltaX, e.deltaY e e.deltaMode.',
  'Use <defs> dentro de cada <svg>. Somente linearGradient, radialGradient e clipPath em defs recebem id (comece por letra, até 64 letras ASCII, números, _ ou -). Use fill="url(#cor)", stroke="url(#cor)" ou clipPath="url(#area)" no mesmo SVG. Gradientes contêm stop. Recortes contêm '+[...clipShapes].join(', ')+'.',
  'Não use className, ref, links externos, CSS global, acesso à página ou handlers fora dessa lista.',
  'Para arrastar HTML ou SVG use onDragStart, onDrag e onDragEnd. Leia e.startX, e.startY e o deslocamento total e.dx, e.dy em pixels. Em onDragEnd confira e.cancelled. onContextMenu substitui o menu do navegador somente no elemento com o evento.',
].join('\n');

type Scope = {
  prefix:string;
  definitions:Map<string,string>;
  references:{key:string;id:string}[];
};

// Os nomes do autor nunca chegam diretamente ao DOM. Cada <svg> pode reutilizar os
// mesmos nomes e aceitar declarações depois do desenho, sem referências entre gráficos.
function paintValue(key:string,value:string|number,scope?:Scope) {
  if (typeof value==='number') return value;
  const local=/^url\(#([A-Za-z][\w-]{0,63})\)$/.exec(value);
  if (local && scope && (key==='fill' || key==='stroke' || key==='clipPath')) {
    scope.references.push({key,id:local[1]});
    return 'url(#'+scope.prefix+local[1]+')';
  }
  if (resource.test(value.replace(/var\(--eagle-(?:accent|background|surface|text|muted|border|positive|negative|info|warning)\)/g,''))) {
    throw Error('Estilo sem suporte ou externo: '+key);
  }
  return value;
}

function styles(value:unknown,scope?:Scope) {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw Error('Use style={{ ... }}.');
  const result:Record<string,string|number> = {};
  for (const [k,v] of Object.entries(value)) {
    if (v==null || v===false) continue;
    if ((!styleNames.has(k) && !spacing.test(k)) || (typeof v!=='number' && typeof v!=='string') ||
        (k==='position' && !['static','relative','absolute','sticky'].includes(String(v)))) {
      throw Error('Estilo sem suporte ou externo: '+k);
    }
    result[k]=paintValue(k,v,scope);
  }
  return result;
}

// Reconstrói uma árvore de dados simples. Nunca repassa atributos desconhecidos ao React.
export function validateTree(value:unknown, chart?:(args:unknown)=>SDKChartData):View {
  let total=0, charts=0, drawings=0, areas=0;
  let hasTopbar=false;
  const plotIds=new Set<string>();
  function visit(v:unknown,depth:number,parent='',scope?:Scope,inDefs=false):View {
    if (++total>5000 || depth>48) throw Error('Limite de 5.000 nós ou 48 níveis de interface.');
    if (typeof v==='string' || typeof v==='number') return String(v);
    if (!v || typeof v!=='object') throw Error('Elemento JSX inválido.');
    const {tag,attrs:props,children} = v as Exclude<View,string>;
    if (!scope && tag==='eagle-split') {
      if (!Array.isArray(children) || children.length!==2) throw Error('Eagle.Split precisa de dois filhos.');
      return {tag,attrs:splitOptions(props),children:children.map(child=>visit(child,depth+1,tag))};
    }
    if (!scope && tag==='eagle-plot') {
      if (++charts>4) throw Error('Use até quatro gráficos nativos por painel.');
      const model=validateChart(props,children,plotIds.size+1);
      if (plotIds.has(model.id)) throw Error('Use id diferente para cada Eagle.Chart · '+model.id);
      plotIds.add(model.id);
      total+=chartCost(model);
      if (total>5000) throw Error('Limite de 5.000 nós da interface.');
      return {tag,attrs:{model},children:[]};
    }
    if (tag==='eagle-layer') throw Error('Coloque estes elementos dentro de Eagle.Chart.');
    if (!scope && (tag==='eagle-widget' || tag==='eagle-chart')) {
      if (!props || !Array.isArray(children) || children.length) throw Error('Componente do Eagle inválido.');
      if (tag==='eagle-chart') {
        if (!chart || ++charts>4) throw Error('Use até quatro gráficos nativos por painel.');
        const model=chart(props.args);
        const {draw}=model.result;
        total+=50+model.days*4+draw.labels.size+draw.lines.size+draw.markers.length+draw.boxes.size;
        for (const table of draw.tables.values()) total+=table.rows*table.columns;
        if (total>5000) throw Error('Limite de 5.000 nós da interface.');
        return {tag,attrs:model,children:[]};
      }
      const widget=validateWidget(props.kind,props.args);
      total+=widgetCost(widget);
      if (total>5000) throw Error('Limite de 5.000 nós da interface.');
      return {tag,attrs:widget,children:[]};
    }
    if (tag==='svg') scope={prefix:'eagle-svg-'+(++drawings)+'-',definitions:new Map(),references:[]};
    if (!(scope ? svg : html).has(tag) || !Array.isArray(children) || !props || typeof props!=='object' || Array.isArray(props)) {
      throw Error('Elemento sem suporte: '+String(tag));
    }
    if (children.length && voidTags.has(tag)) throw Error('Use '+tag+' sem filhos.');
    if (parent==='title' || parent==='desc') throw Error('Use apenas texto em '+parent+'.');
    const clean:Record<string,unknown> = {};
    if (scope) {
      if (inDefs && !(parent==='defs' && resources.has(tag) ||
          (parent==='linearGradient' || parent==='radialGradient') && tag==='stop' ||
          parent==='clipPath' && clipShapes.has(tag))) throw Error('Elemento inválido em '+parent+': '+tag);
      if (tag==='stop' && !inDefs) throw Error('Use stop dentro de um gradiente.');
      if (resources.has(tag)) {
        const id=props.id;
        if (parent!=='defs' || typeof id!=='string' || !/^[A-Za-z][\w-]{0,63}$/.test(id) || scope.definitions.has(id)) {
          throw Error('Declare '+tag+' em defs com um id válido e único por SVG.');
        }
        scope.definitions.set(id,tag);
        clean.id=scope.prefix+id;
      }
    }
    // Impede dependências recursivas entre definições. Referências só saem do desenho.
    const drawing=inDefs || tag==='defs' ? undefined : scope;
    for (const [k,item] of Object.entries(props)) {
      if (item==null || k==='id' && resources.has(tag)) continue;
      if (styleProps.has(k)) {
        if (item!==false) clean[k]=styles(item,drawing);
      }
      else if (!scope && k==='data-eagle-ink' && (tag==='strong' || tag==='span')) {
        if (typeof item!=='string' || !/^[\w-]{1,48}\.[\w-]{1,48}(?:\.(?:positive|negative))?$/.test(item)) {
          throw Error('Use colorFrom="gráfico.série" ou "gráfico.série.positive" ou "gráfico.série.negative" com os IDs.');
        }
        clean[k]=item;
      }
      else if (!scope && k==='data-eagle-ui' && typeof item==='string' && Object.hasOwn(eagleElements,item) &&
          eagleElements[item as keyof typeof eagleElements]===tag) clean[k]=item;
      else if (!scope && k==='data-eagle-chart' && tag==='div' && props['data-eagle-ui']==='chart' &&
          item===areas && areas<maxChartAreas) clean[k]=areas++;
      else if (events.has(k) && Number.isSafeInteger(item) && Number(item)>=0) clean[k]=item;
      else if (scope && svgAttrs.has(k) && (typeof item==='number' || typeof item==='string')) {
        clean[k]=paintValue(k,item,drawing);
      } else if ((common.has(k) || !scope && htmlAttrs.has(k)) && ['boolean','string','number'].includes(typeof item)) {
        if (k==='type' && !inputTypes.has(String(item))) throw Error('Tipo de campo sem suporte.');
        clean[k]=item;
      } else throw Error('Atributo sem suporte: '+k);
    }
    if (tag==='button') clean.type='button';
    const nodes=children.map(child=>visit(child,depth+1,tag,scope,inDefs || tag==='defs'));
    if (tag==='svg' && scope) {
      for (const {key,id} of scope.references) {
        const target=scope.definitions.get(id);
        if (!target || (target==='clipPath')!==(key==='clipPath')) throw Error('Referência SVG inválida em '+key+': #'+id);
      }
    }
    const node={tag,attrs:clean,children:nodes};
    if (clean['data-eagle-ui']==='topbar') {
      if (depth!==1) throw Error('Use Eagle.Topbar como filho direto de Eagle.Panel na raiz.');
      if (hasTopbar) throw Error('Use apenas uma Eagle.Topbar por painel.');
      validateTopbar(node);
      hasTopbar=true;
    }
    if (depth===0 && hasTopbar && clean['data-eagle-ui']!=='panel') {
      throw Error('Use Eagle.Topbar como filho direto de Eagle.Panel na raiz.');
    }
    return node;
  }
  return visit(Array.isArray(value) ? {tag:'div',attrs:{},children:value} : value,0);
}
