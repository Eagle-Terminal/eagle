import type { QuickJSContext } from 'quickjs-emscripten-core';

// A VM serializa e limita os valores antes da transferência. O host só recebe texto.
// O buffer pertence a uma instância da prévia e morre com ela.
export function installConsole(vm:QuickJSContext, logs:string[]) {
  const write=vm.newFunction('__eagleLog', value=>{
    if (!value || vm.typeof(value)!=='string') return vm.undefined;
    const message=vm.getString(value);
    if (logs.length>=50) logs.shift();
    logs.push(message.length>512 ? message.slice(0,511)+'…' : message);
    return vm.undefined;
  });
  vm.setProp(vm.global,'__eagleLog',write);
  write.dispose();
}

export const consoleBridge=`
const console = (write => {
  const format = (v,depth=0) => {
    try {
      if (typeof v==="string") return v;
      if (v instanceof Error) return v.name+": "+v.message;
      if (typeof v!=="object" || v===null) return String(v);
      if (depth>=2) return "…";
      const array=Array.isArray(v);
      const keys=Object.keys(v);
      const items=keys.slice(0,12).map(k=>(array?"":k+": ")+format(v[k],depth+1).slice(0,160));
      if (keys.length>12) items.push("…");
      return (array?"[":"{")+items.join(", ")+(array?"]":"}");
    } catch {return "[indisponível]";}
  };
  return Object.freeze(Object.fromEntries(["log","info","warn","error"].map(level=>[
    level, (...values)=>{
      const line=level+" · "+values.slice(0,12).map(x=>format(x).slice(0,513)).join(" ");
      write(line.slice(0,513));
    }
  ])));
})(__eagleLog);
delete globalThis.__eagleLog;
`;
