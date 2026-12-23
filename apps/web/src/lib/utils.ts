export { cn } from "cn"

/** Sem acentos nem maiúsculas, para "seguranca" achar "Segurança". */
export const plainText = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
