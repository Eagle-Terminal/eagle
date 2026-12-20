import { widgets } from '../../eagle/contract.ts';

// Cada desenho tem uma lista própria de ações. Resolva o identificador ao gerar
// a árvore, inclusive para widgets declarados antes da primeira chamada a Panel.
export const widgetBridge = `
const ui = Object.freeze(Object.fromEntries(${JSON.stringify(widgets.map(w=>w.id.slice(3)))}.map(kind=>[
  kind, (...args)=>{
    const node={tag:kind==="chart"?"eagle-chart":"eagle-widget",attrs:{kind,args},children:[]};
    let options=args[args.length-1];
    if (options && Object.hasOwn(options,"bind") && ["table","tabs","treemap","calendar"].includes(kind)) {
      const {bind,bindColumn,...rest}=options;
      const field=__bindField(bind);
      const event=kind==="tabs"?"onChange":"onSelect";
      const handler=rest[event];
      if (handler!=null && typeof handler!=="function") throw Error("Use uma função em "+event+".");
      if (bindColumn!=null && (kind!=="table" || typeof bindColumn!=="string")) throw Error("Use bindColumn em ui.table.");
      if (kind==="tabs" && state[field]!=null) rest.value=state[field];
      rest[event]=e=>{
        const row=bindColumn==null ? null : args[1][e.index];
        if (row && !Object.hasOwn(row,bindColumn)) throw Error("Coluna ausente em bindColumn.");
        state[field]=row?row[bindColumn]:e.value;
        handler?.(e);
      };
      options=rest;
    }
    const callbacks=kind==="table" ? ["onSelect","onChange","onSelectionChange","onAction"] : ["onChange","onSelect"];
    if (options && typeof options==="object" && !Array.isArray(options) &&
        callbacks.some(key=>key in options)) {
      node.toJSON=()=>{
        const fields={...options};
        for (const key of callbacks) {
          if (!(key in fields)) continue;
          if (typeof fields[key]!=="function") throw Error("Use uma função em "+key+" de ui."+kind+".");
          fields[key]=actions.push(fields[key])-1;
        }
        return {...node,attrs:{kind,args:[...args.slice(0,-1),fields]}};
      };
    }
    return node;
  }
])));
`;
