import { fail } from './pine.ts';

export type Scalar = number | string | boolean | null | PineObject | PineMatrix | PineMap;
export type Value = Scalar | Scalar[];

export class PineMap {
  readonly key: string;
  readonly item: string;
  readonly entries = new Map<Scalar,Scalar>();
  constructor(key: string, item: string) {
    this.key = key;
    this.item = item;
  }
}

// Somente campos declarados em Pine são acessíveis. Cada execução cria seus próprios objetos.
export class PineObject {
  readonly fields = new Map<string, { type: string; value: Value }>();
  readonly type: string;
  constructor(type: string) { this.type = type; }
}
export class PineMatrix {
  readonly type: string;
  rows: number;
  cols: number;
  data: Scalar[];
  constructor(type: string, rows: number, cols: number, data: Scalar[]) {
    this.type = type;
    this.rows = rows;
    this.cols = cols;
    this.data = data;
  }
}

function dimension(value: Value, limit = 10001) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value >= limit)
    fail('Índice ou dimensão fora dos limites da matriz.');
  return value;
}
function numeric(value: Scalar) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail('Matriz numérica esperada.');
  return value;
}

export function matrixCall(op: string, args: Value[], charge: (n:number)=>void,
  allocate: (n:number)=>void, cast: (value: Value, type: string)=>Scalar): Value {
  const [m,a,b,c,d] = args;
  function reserve(rows: number, cols: number) {
    if (rows > 10000 || cols > 10000 || rows*cols > 10000) fail('Limite de 10.000 elementos por matriz.');
    allocate(rows*cols+1);
    charge(rows*cols);
  }
  if (op.startsWith('new_')) {
    const type = op.slice(4), rows = dimension(m ?? 0), cols = dimension(a ?? 0);
    reserve(rows,cols);
    return new PineMatrix(type,rows,cols,Array<Scalar>(rows*cols).fill(cast(b ?? null,type)));
  }
  if (!(m instanceof PineMatrix)) fail('Esperada uma matriz.');
  const { rows, cols, data, type } = m;
  const row = (n: Value) => dimension(n,rows), col = (n: Value) => dimension(n,cols);
  if (op === 'rows') return rows;
  if (op === 'columns') return cols;
  if (op === 'elements_count') return data.length;
  if (op === 'get') return data[row(a)*cols+col(b)];
  if (op === 'set') {
    if (args.length !== 4) fail('Informe linha, coluna e valor em matrix.set.');
    data[row(a)*cols+col(b)] = cast(c,type);
    return null;
  }
  if (op === 'fill' || op === 'submatrix') {
    const [r0,r1,c0,c1] = op === 'fill' ? args.slice(2) : [a,b,c,d];
    const top = dimension(r0 ?? 0,rows+1), bottom = dimension(r1 ?? rows,rows+1);
    const left = dimension(c0 ?? 0,cols+1), right = dimension(c1 ?? cols,cols+1);
    if (top > bottom || left > right) fail('Faixa da matriz invertida.');
    if (op === 'submatrix') reserve(bottom-top,right-left);
    else charge((bottom-top)*(right-left)+rows);
    const values: Scalar[] = [];
    const item = op === 'fill' ? cast(a,type) : null;
    for (let r=top;r<bottom;r++) {
      if (op === 'fill') data.fill(item,r*cols+left,r*cols+right);
      else values.push(...data.slice(r*cols+left,r*cols+right));
    }
    return op === 'fill' ? null : new PineMatrix(type,bottom-top,right-left,values);
  }
  if (op === 'copy' || op === 'transpose') {
    reserve(rows,cols);
    if (op === 'copy') return new PineMatrix(type,rows,cols,data.slice());
    return new PineMatrix(type,cols,rows,data.map((_,i)=>data[(i%rows)*cols+Math.floor(i/rows)]));
  }
  if (op === 'inv' || op === 'det') {
    if (!rows || rows !== cols) fail('Use uma matriz quadrada não vazia.');
    // Eliminação com pivoteamento parcial, sem alterar a matriz de origem.
    const n = rows, width = op === 'inv' ? 2*n : n;
    charge(n*n*width);
    allocate(n*width);
    const work = Array.from({length:n},(_,i) => Array.from({length:width},(_,j) =>
      j<n ? numeric(data[i*n+j]) : Number(j-n === i)));
    let det = 1;
    for (let k=0;k<n;k++) {
      let pivot = k;
      for (let r=k+1;r<n;r++) if (Math.abs(work[r][k]) > Math.abs(work[pivot][k])) pivot = r;
      if (!work[pivot][k]) {
        if (op === 'det') return 0;
        fail('Matriz singular sem inversa.');
      }
      if (pivot !== k) {
        [work[k],work[pivot]] = [work[pivot],work[k]];
        det *= -1;
      }
      const scale = work[k][k];
      det *= scale;
      for (let j=k;j<width;j++) work[k][j] /= scale;
      for (let r=0;r<n;r++) {
        if (r === k) continue;
        const weight = work[r][k];
        for (let j=k;j<width;j++) work[r][j] -= weight*work[k][j];
      }
    }
    if (op === 'det') return Number.isFinite(det) ? det : null;
    reserve(n,n);
    return new PineMatrix('float',n,n,work.flatMap(row=>row.slice(n)));
  }
  if (op === 'reshape') {
    const nr = dimension(a), nc = dimension(b);
    if (nr*nc !== data.length) fail('reshape exige o mesmo número de elementos.');
    m.rows = nr;
    m.cols = nc;
    return null;
  }
  if (['add_row','add_col','remove_row','remove_col','row','col','swap_rows','swap_columns'].includes(op)) {
    const horizontal = op.endsWith('row') || op === 'swap_rows';
    const count = horizontal ? rows : cols, size = horizontal ? cols : rows;
    const add = op.startsWith('add'), swap = op.startsWith('swap');
    const pos = dimension(a ?? (add ? count : count-1),count+Number(add));
    const offset = (j:number,i:number) => horizontal ? j*cols+i : i*cols+j;
    charge(size);
    if (swap) {
      const other = dimension(b,count);
      for (let i=0;i<size;i++) {
        const x = offset(pos,i), y = offset(other,i);
        [data[x],data[y]] = [data[y],data[x]];
      }
      return null;
    }
    if (add && b != null && !Array.isArray(b)) fail('Use um array para adicionar uma linha ou coluna.');
    const length = add && !count && !size && Array.isArray(b) ? b.length : size;
    if (add && Array.isArray(b) && b.length !== length) fail('Tamanho incompatível com a matriz.');
    allocate(length+1);
    const values = Array.from({length},(_,i) => add ? cast(Array.isArray(b) ? b[i] : null,type) : data[offset(pos,i)]);
    if (op === 'row' || op === 'col') return values;
    const next = count + (add ? 1 : -1);
    if (horizontal) {
      if (next > 10000 || next*length > 10000) fail('Limite de 10.000 elementos por matriz.');
      charge((count-pos)*length);
      if (add) data.splice(pos*length,0,...values);
      else data.splice(pos*length,length);
      m.rows = next;
      m.cols = length;
      return add ? null : values;
    }
    reserve(next,length);
    const target = new Array<Scalar>(next*length);
    for (let j=0;j<next;j++) for (let i=0;i<length;i++) {
      target[i*next+j] = add && j === pos ? values[i]
        : data[offset(j < pos ? j : j+(add ? -1 : 1),i)];
    }
    m.rows = length;
    m.cols = next;
    m.data = target;
    return add ? null : values;
  }
  if (['avg','min','max','median'].includes(op)) {
    charge(data.length);
    const nums = data.filter(x=>x!==null).map(numeric);
    if (!nums.length) return null;
    if (op === 'min') return Math.min(...nums);
    if (op === 'max') return Math.max(...nums);
    if (op === 'avg') return nums.reduce((s,n)=>s+n,0)/nums.length;
    nums.sort((x,y)=>x-y);
    return (nums[Math.floor((nums.length-1)/2)]+nums[Math.floor(nums.length/2)])/2;
  }
  if (op === 'mult' && (a instanceof PineMatrix || Array.isArray(a))) {
    const vector = Array.isArray(a), other = vector ? a : a.data, width = vector ? 1 : a.cols;
    if (cols !== (vector ? a.length : a.rows)) fail('Dimensões incompatíveis em matrix.mult.');
    reserve(rows,width);
    charge(rows*cols*width);
    const values = Array.from({length:rows*width},(_,i)=>{
      let sum = 0;
      for (let k=0;k<cols;k++) {
        const x = data[Math.floor(i/width)*cols+k], y = other[k*width+i%width];
        if (x === null || y === null) return null;
        sum += numeric(x)*numeric(y);
      }
      return Number.isFinite(sum) ? sum : null;
    });
    return vector ? values : new PineMatrix(type,rows,width,values);
  }
  if (['mult','sum','diff'].includes(op)) {
    if (a instanceof PineMatrix && (a.rows !== rows || a.cols !== cols)) fail('Dimensões incompatíveis de matrizes.');
    if (Array.isArray(a)) fail('Esperada uma matriz ou escalar.');
    reserve(rows,cols);
    return new PineMatrix(type,rows,cols,data.map((value,i)=>{
      const other = a instanceof PineMatrix ? a.data[i] : a;
      if (value === null || other === null) return null;
      const x = numeric(value), y = numeric(other);
      return op === 'sum' ? x+y : op === 'diff' ? x-y : x*y;
    }));
  }
  fail('Operação de matriz sem suporte “' + op + '”.');
}
