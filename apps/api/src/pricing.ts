/**
 * Preço e bônus dos tokens. VALORES DE EXEMPLO: revise antes de cobrar de alguém.
 * O valor final de uma cobrança deve sempre ser calculado aqui na API, nunca no navegador.
 */
export const pricing = {
  currency: "BRL",
  centsPerToken: 10,
  min: 50,
  max: 100_000,
  /** Bônus em % para recargas a partir de `from` tokens, em ordem crescente. */
  tiers: [
    { from: 50, bonus: 0 },
    { from: 1_000, bonus: 5 },
    { from: 2_000, bonus: 10 },
    { from: 3_000, bonus: 15 },
    { from: 5_000, bonus: 25 },
    { from: 10_000, bonus: 50 },
  ],
  packages: [50, 1_000, 2_000, 3_000, 5_000, 10_000],
};
