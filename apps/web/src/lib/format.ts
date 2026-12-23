const numbers = new Intl.NumberFormat("pt-BR");
// Fuso fixo para servidor e navegador escreverem a mesma data.
const monthYear = new Intl.DateTimeFormat("pt-BR", { month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

/** Só a hora para hoje; dia e hora para antes. Usa o fuso do navegador. */
export function formatWhen(iso: string) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${time}`;
}

/** Tempo passado, em palavras curtas: "agora", "há 5 min", "há 2 h", "há 3 dias". */
export function formatSince(timestamp: number) {
  const minutes = Math.floor((Date.now() - timestamp) / 60_000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 24 * 60) return `há ${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / (24 * 60));
  return `há ${days} ${days === 1 ? "dia" : "dias"}`;
}

export const formatDay = (iso: string) => day.format(new Date(iso));
export const formatNumber = (value: number) => numbers.format(value);
export const formatMonth = (iso: string) => monthYear.format(new Date(iso));
export const formatMoney = (cents: number, currency: string) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(cents / 100);

export function formatPhone(country: string, area: string, number: string) {
  const split = country === "55" ? `${number.slice(0, -4)}-${number.slice(-4)}` : number;
  return [`+${country}`, area && `(${area})`, split].filter(Boolean).join(" ");
}
