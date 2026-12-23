import {
  CarIcon,
  KeyRoundIcon,
  LinkIcon,
  ListChecksIcon,
  type LucideIcon,
} from "lucide-react";

export const toolCategories = ["Texto", "Segurança", "Cálculo", "Finanças", "Organização", "Arquivos", "Transporte"] as const;
export type ToolCategory = (typeof toolCategories)[number];
export type Tool = {
  slug: string;
  name: string;
  description: string;
  category: ToolCategory;
  tone: "violet" | "blue" | "orange" | "yellow" | "pink" | "cyan" | "uber";
  icon: LucideIcon;
  /** Nome escrito no lugar do ícone, para marcas. */
  wordmark?: string;
  /** false: aparece no catálogo como "Em breve". */
  ready: boolean;
};

/** Catálogo do painel. As que têm `ready: false` são ideias de exemplo, à espera da escolha do dono. */
export const tools: Tool[] = [
  { slug: "limpar-lista", name: "Limpar lista", description: "Remova linhas repetidas e vazias, ordene ou embaralhe qualquer lista.", category: "Texto", tone: "cyan", icon: ListChecksIcon, ready: true },
  { slug: "gerador-de-senhas", name: "Gerador de senhas", description: "Crie senhas fortes e aleatórias. Elas não saem do seu navegador.", category: "Segurança", tone: "violet", icon: KeyRoundIcon, ready: true },
  { slug: "uber", name: "Uber", description: "Monte o trajeto e organize suas corridas em pastas.", category: "Transporte", tone: "uber", icon: CarIcon, wordmark: "Uber", ready: true },
  { slug: "encurtar-link", name: "Encurtar link", description: "Transforme endereços longos em links curtos.", category: "Texto", tone: "blue", icon: LinkIcon, ready: false },
];
export const readyTools = tools.filter(({ ready }) => ready);
export const FEATURED_TOOL = "cobranca-pix";
export const findTool = (slug: string) => readyTools.find((tool) => tool.slug === slug);
export const toolPath = (slug: string) => `/painel/ferramentas/${slug}`;
