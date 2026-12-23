/** Inteiro de 0 a max - 1, sorteado pelo gerador seguro do navegador e sem favorecer nenhum valor. */
export function randomBelow(max: number) {
  const limit = Math.floor(2 ** 32 / max) * max;
  const buffer = new Uint32Array(1);
  let value: number;
  do {
    value = crypto.getRandomValues(buffer)[0]!;
  } while (value >= limit);
  return value % max;
}
