// API local ao programa. Nenhum callback é serializado ou recebido de outro painel.
export const authorBridge = `
const __author = (()=>{
  let mounted=new Map(), rendered, subscribers=new Map(), outbox;
  function component(name, render) {
    if (typeof name!=="string" || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(name) || typeof render!=="function")
      throw Error("Use eagle.component(nome, função) com um nome simples.");
    return props=>{
      if (!rendered) throw Error("Crie as instâncias de "+name+" durante a renderização de Panel.");
      const key=props.key ?? "";
      if (!(typeof key==="string" || Number.isFinite(key)) || String(key).length>128)
        throw Error("Use uma key curta de texto ou número em "+name+".");
      const id=name+":"+key;
      if (rendered.has(id)) throw Error("Repita "+name+" com uma key diferente por instância.");
      if (rendered.size>=1000) throw Error("Limite de 1.000 componentes com estado local.");
      const local=mounted.get(id) ?? Object.create(null);
      rendered.set(id,local);
      const child=render({...props,local});
      // Camadas de gráfico têm contrato próprio, sem a key usada pelo DOM.
      if (child?.attrs && child.tag!=="eagle-layer" && child.attrs.key==null)
        return {...child,attrs:{...child.attrs,key:id}};
      return child;
    };
  }
  function check(name) {
    if (typeof name!=="string" || !/^[A-Za-z][A-Za-z0-9._:-]{0,63}$/.test(name))
      throw Error("Nome de evento inválido. Use uma letra inicial e até 64 caracteres.");
  }
  const events=Object.freeze({
    on(name,callback) {
      check(name);
      if (!rendered || typeof callback!=="function") throw Error("Use eagle.events.on(nome, função) dentro de Panel.");
      if (subscribers.size>=24 || subscribers.has(name))
        throw Error("Use uma assinatura por nome e até 24 eventos por painel.");
      subscribers.set(name,callback);
      return true;
    },
    emit(name,data=null) {
      check(name);
      if (!outbox) throw Error("Use eagle.events.emit apenas em uma interação local.");
      if (outbox.length>=8) throw Error("Limite de 8 eventos por interação.");
      const json=JSON.stringify(data,(k,v)=>{
        if (typeof v==="number" && !Number.isFinite(v) || ["function","symbol","undefined"].includes(typeof v))
          throw Error("Envie apenas dados JSON finitos.");
        return v;
      });
      if (json.length>4096) throw Error("Evento acima de 4.096 caracteres.");
      outbox.push({name,data:JSON.parse(json)});
    }
  });
  return Object.freeze({
    events,component,
    begin() { subscribers=new Map(); rendered=new Map(); },
    finish(output) {
      const result=JSON.stringify({tree:output,subscriptions:[...subscribers.keys()]});
      mounted=rendered;
      rendered=undefined;
      return result;
    },
    dispatch(event) {
      outbox=[];
      try { dispatchPanelAction(event); return JSON.stringify(outbox); }
      finally { outbox=undefined; }
    },
    receive(batch) {
      for (const event of batch) subscribers.get(event.name)?.(event.data);
    }
  });
})();
`;
