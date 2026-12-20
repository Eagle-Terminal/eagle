// As regras existem somente no Shadow DOM de um painel que usa estes componentes.
export const advancedCSS = `
  .sdk-pro {
    --pro-accent:var(--widget-color,var(--eagle-accent));
    container-type:inline-size;
    accent-color:var(--pro-accent); min-width:0;
  }
  .sdk-pro > header,.sdk-pro > footer,.sdk-pro .sdk-fields,.sdk-pro .sdk-legend {
    display:flex; align-items:center; flex-wrap:wrap; gap:7px; padding:9px 12px;
    color:var(--eagle-muted); font-size:12px;
  }
  .sdk-pro > header {border-bottom:1px solid var(--eagle-border)}
  .sdk-pro > header strong {margin-right:auto; font-size:13px; color:var(--eagle-text)}
  .sdk-pro > footer span {margin-right:auto}
  .sdk-pro :is(button,input,select) {max-width:100%; min-width:0; color:var(--eagle-text)}
  .sdk-pro button {padding:4px 8px; white-space:normal; overflow-wrap:anywhere}
  .sdk-pro button[aria-pressed=true]:not(.sdk-legend button,.sdk-treemap button) {
    border-color:var(--pro-accent); color:var(--pro-accent); background:color-mix(in srgb,var(--pro-accent) 9%,var(--eagle-background))
  }
  .sdk-pro :is(select,input:not([type=checkbox])) {background:var(--eagle-background)}
  .sdk-pro input[type=search] {width:min(185px,100%); padding:5px 8px}
  .sdk-pro .sdk-fields {border-bottom:1px solid var(--eagle-border)}
  .sdk-pro .sdk-fields label {display:flex; align-items:center; gap:5px; max-width:100%}
  .sdk-pro .panel-scroll {max-height:340px; overscroll-behavior:contain}
  .sdk-pro table {font-variant-numeric:tabular-nums}
  .sdk-pro th button {white-space:nowrap; padding:0}
  .sdk-pro .sdk-grid {border-collapse:separate; border-spacing:0}
  .sdk-grid .sdk-row[data-clickable=true] {cursor:pointer}
  .sdk-grid .sdk-row[data-selected=true] > :is(td,th) {background:color-mix(in srgb,var(--pro-accent) 11%,var(--eagle-surface))}
  .sdk-grid :is(td,th),.sdk-grid th button {text-overflow:ellipsis; overflow:hidden}
  .sdk-grid th button {display:block; text-align:inherit; width:100%; outline-offset:-1px}
  .sdk-grid th[scope=row] {text-align:left}
  .sdk-grid .sdk-frozen,.sdk-grid .sdk-tools,.sdk-grid .sdk-actions {
    position:sticky; z-index:1; background:var(--eagle-surface); box-shadow:inset -1px 0 var(--eagle-border);
  }
  .sdk-grid :is(.sdk-tools,.sdk-actions) {text-align:center; padding:2px; left:0; min-width:30px}
  .sdk-grid .sdk-tools :is(button,input) {display:inline-block; width:18px; padding:0; margin:0 2px; vertical-align:middle}
  .sdk-grid .sdk-tools button {border:none; background:none; color:var(--eagle-muted)}
  .sdk-grid .sdk-tools button svg {display:block; margin:auto}
  .sdk-grid .sdk-actions button {padding:0}
  .sdk-grid .sdk-actions {left:auto; right:0; box-shadow:inset 1px 0 var(--eagle-border)}
  .sdk-grid thead th {z-index:2}
  .sdk-grid thead :is(.sdk-frozen,.sdk-tools,.sdk-actions) {z-index:3; background:var(--eagle-background)}
  .sdk-grid [role=separator] {
    position:absolute; inset:0 0 0 auto; display:block; width:9px; user-select:none;
    touch-action:none; cursor:col-resize; outline-offset:-1px;
  }
  .sdk-grid [role=separator]::before {content:""; position:absolute; inset:20% 3px; border-right:1px solid var(--eagle-border)}
  .sdk-grid [role=separator]:is(:focus,:hover)::before {border-color:var(--pro-accent)}
  .sdk-grid .sdk-sparkline {display:block; width:100%; min-width:30px; height:20px}
  .sdk-grid .sdk-cell-badge {display:inline-block; background:color-mix(in srgb,currentColor 12%,transparent); border-radius:4px; padding:1px 6px}
  .sdk-grid .sdk-progress {position:relative; display:block; padding:1px 5px}
  .sdk-grid .sdk-progress i {position:absolute; inset:0 auto 0 0; background:currentColor; opacity:.17; border-radius:3px}
  .sdk-grid .sdk-row-detail td {background:var(--eagle-background)}
  .sdk-grid .sdk-row-detail dl {
    position:sticky; left:8px; max-width:calc(100cqw - 24px); display:flex; text-align:left; flex-wrap:wrap;
    white-space:normal; gap:5px 16px;
  }
  .sdk-grid .sdk-row-detail dt {color:var(--eagle-muted); font-size:11px}
  .sdk-grid .sdk-row-detail dd {margin:0}
  .sdk-pro .sdk-band th {background:var(--eagle-background); color:var(--pro-accent); text-align:left}
  .sdk-grid .sdk-band button {position:sticky; left:8px; max-width:calc(100cqw - 24px)}
  .sdk-grid .sdk-band th,.sdk-grid .sdk-row-detail td {overflow:visible}
  [data-eagle-ui=panel] > .sdk-widget[data-kind=table] {
    display:flex; flex-direction:column; flex:1 1 auto; min-height:0; border:none; border-radius:0; background:var(--eagle-background);
  }
  [data-eagle-ui=panel] > .sdk-widget[data-kind=table] > .sdk-pro {
    display:flex; flex-direction:column; flex:1 1 auto; min-height:0; overflow:auto;
  }
  [data-eagle-ui=panel] > .sdk-widget[data-kind=table] .panel-scroll {max-height:none; min-height:75px; flex:1 1 auto}
  [data-eagle-ui=panel] > .sdk-widget[data-kind=table] .sdk-pro > footer {border-top:1px solid var(--eagle-border)}
  [data-eagle-ui=panel] > .sdk-widget[data-kind=table] .sdk-grid :is(td,th) {padding-block:5px}
  [data-eagle-ui=panel] > .sdk-widget[data-kind=table] .sdk-grid :is(.sdk-tools,.sdk-actions) {padding-block:1px}
  @container (max-width:200px) {
    .sdk-grid tbody .sdk-tools {position:static}
    .sdk-grid thead .sdk-tools {left:auto}
  }
  @container (max-width:395px) {
    .sdk-pro:has(.sdk-grid) > header {gap:5px; padding:6px 8px}
    .sdk-pro:has(.sdk-grid) > header input[type=search] {flex:1 1 98px}
    .sdk-pro:has(.sdk-grid) > footer {padding:6px 8px}
  }
  .sdk-pro .sdk-gradient {width:50px; height:6px; border-radius:3px; background:linear-gradient(90deg,var(--eagle-negative),var(--eagle-border),var(--eagle-positive))}
  .sdk-pro .sdk-matrix :is(td,th) {padding:6px 9px; text-align:center; border:1px solid var(--eagle-surface)}
  .sdk-pro .sdk-matrix th:first-child {position:sticky; left:0; background:var(--eagle-background); text-align:left}
  .sdk-pro .sdk-matrix thead th:first-child {z-index:2}
  .sdk-pro .sdk-matrix td:hover {outline:1px solid var(--pro-accent); outline-offset:-2px}
  .sdk-pro .sdk-matrix td button {padding:0; background:none; border:none; white-space:nowrap}
  .sdk-pro .sdk-treemap {position:relative; aspect-ratio:1.65; width:100%; max-height:430px; min-height:130px}
  .sdk-pro .sdk-treemap button {position:absolute; display:grid; align-content:center; border:1px solid var(--eagle-background); overflow:hidden; padding:0; border-radius:3px;}
  .sdk-pro .sdk-treemap button:is([aria-pressed=true],:focus-visible) {outline:1px solid var(--eagle-text); outline-offset:-2px}
  .sdk-pro .sdk-treemap :is(b,span) {font-size:clamp(10px,2.7cqw,15px); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; padding:0 2px}
  .sdk-pro .sdk-calendar {display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:3px; padding:8px 10px 0; text-align:center}
  .sdk-pro .sdk-calendar > span {color:var(--eagle-muted); font-size:11px; padding:3px 0}
  .sdk-pro .sdk-calendar button {position:relative; height:36px; border:none; padding:0; font-size:12px; background:var(--eagle-background); white-space:nowrap}
  .sdk-pro .sdk-calendar button:disabled {background:none; color:var(--eagle-muted)}
  .sdk-pro button:disabled {opacity:.78}
  .sdk-pro .sdk-calendar button:enabled {box-shadow:inset 0 -2px var(--pro-accent)}
  .sdk-pro .sdk-calendar button small {position:absolute; right:3px; top:1px; color:var(--pro-accent); font-size:9px}
  .sdk-pro .sdk-agenda {display:grid; gap:4px; padding:0 10px 8px; max-height:165px}
  .sdk-pro .sdk-agenda > :is(button,div) {
    display:flex; flex-wrap:wrap; align-items:baseline; gap:5px 10px; text-align:left; font-size:12px;
    background:var(--eagle-background); border-radius:2px; padding:6px 8px; border:none; border-left:3px solid;
  }
  .sdk-pro .sdk-agenda :is(time,span) {color:var(--eagle-muted); font-size:11px}
  .sdk-pro .sdk-agenda span {margin-left:auto}
  .sdk-pro .sdk-legend button {display:flex; gap:5px; align-items:center; font-size:11px; text-align:left}
  .sdk-pro .sdk-legend button:disabled {opacity:1}
  .sdk-pro .sdk-legend button[aria-pressed=false] {color:var(--eagle-muted); text-decoration:line-through}
  .sdk-pro .sdk-legend i {flex-shrink:0; width:8px; height:8px; border-radius:50%}
  .sdk-pro .sdk-plot {display:block; cursor:crosshair; margin:4px 0}
  .sdk-pro .sdk-plot text {fill:var(--eagle-muted); font-size:11px}
  .sdk-pro .sdk-form {display:grid; gap:10px 12px; align-items:end; padding:10px 12px; color:var(--eagle-muted); font-size:12px}
  .sdk-pro .sdk-form label {min-width:0}
  .sdk-pro .sdk-form :is(select,input:not([type=checkbox])) {display:block; margin-top:5px; width:100%; height:32px}
  .sdk-pro .sdk-form output {float:right; color:var(--pro-accent)}
  .sdk-pro .sdk-toggle {display:flex; align-items:center; min-height:32px; gap:6px}
  @container (max-width:480px) {
    .sdk-pro .sdk-form:not([data-columns="1"]) {grid-template-columns:repeat(2,minmax(0,1fr))!important}
  }
  @container (max-width:320px) {
    .sdk-pro .sdk-form[data-columns] {grid-template-columns:minmax(0,1fr)!important}
    .sdk-pro .sdk-calendar button small {display:none}
    .sdk-pro > header strong {flex-basis:100%}
  }
`;
