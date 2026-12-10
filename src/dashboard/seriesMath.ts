/** Contas que mais de uma caixa faz em cima de uma série de números. */

/** A média móvel, indefinida enquanto não há períodos que bastem para fechar a janela. */
export function movingAverage(values: number[], window: number) {
  return values.map((_, index) => {
    if (index + 1 < window) return undefined;
    let total = 0;
    for (let step = index + 1 - window; step <= index; step++) total += values[step];
    return total / window;
  });
}
