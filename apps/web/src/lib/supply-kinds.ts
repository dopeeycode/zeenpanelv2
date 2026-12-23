import { type LucideIcon, MailIcon, MessageSquareTextIcon, NetworkIcon, ShieldCheckIcon } from "lucide-react";

export type SupplyProvider = {
  id: string;
  name: string;
  subtitle: string;
  letter: string;
  /** Uma das cores `data-tone` de globals.css; sem ela, o ícone fica cinza. */
  tone?: "violet" | "blue" | "orange" | "yellow" | "pink" | "cyan";
  /** Valores de exemplo, na ordem de `columns`; null quando não há dado. */
  stats: (string | null)[];
};

export type SupplyKind = {
  slug: string;
  name: string;
  keySection: string;
  statLabel: string;
  statTitle: string;
  statHint: string;
  emptyTitle: string;
  emptyHint: string;
  modalTitle: string;
  modalSubtitle: string;
  icon: LucideIcon;
  columns: string[];
  providers: SupplyProvider[];
};

const keyLabels = {
  statLabel: "utilizáveis",
  statTitle: "Utilizáveis",
  statHint: "Só chaves ativas contam como utilizáveis. As pausadas continuam guardadas.",
};

export const supplyKinds: SupplyKind[] = [
  {
    slug: "proxies",
    name: "Proxies",
    keySection: "Seus proxies",
    statLabel: "on-line",
    statTitle: "On-line",
    statHint: "Proxies pausados ficam guardados e podem ser religados a qualquer momento.",
    emptyTitle: "Nenhum proxy registrado ainda.",
    emptyHint: "Adicione seu primeiro proxy para usar nas ferramentas que exigem um.",
    modalTitle: "Novo Proxy",
    modalSubtitle: "Configuração de rede",
    icon: NetworkIcon,
    columns: ["Sucesso", "Latência", "Requisições", "Risco"],
    providers: [
      { id: "smartproxy", name: "SmartProxy", subtitle: "Residencial, ISP / Estático, Datacenter", letter: "S", tone: "blue", stats: ["100,0%", "1.957 ms", "4.217.832.637", "0"] },
      { id: "naproxy", name: "NaProxy", subtitle: "Residencial, ISP / Estático, Datacenter", letter: "N", tone: "cyan", stats: ["100,0%", "2.166 ms", "284.047.709", "0"] },
      { id: "fiproxy", name: "FiProxy", subtitle: "Residencial, Móvel, Datacenter", letter: "F", tone: "yellow", stats: ["98,6%", "1.042 ms", "39.338.679", "0"] },
      { id: "iproyal", name: "IPRoyal", subtitle: "Residencial, Móvel, ISP / Estático, Datacenter", letter: "I", tone: "violet", stats: ["99,4%", "2.801 ms", "6.350.121", "0"] },
      { id: "decodo", name: "Decodo", subtitle: "Residencial, Móvel, ISP / Estático, Datacenter", letter: "D", stats: ["70,2%", "1.516 ms", "2.034", "0"] },
    ],
  },
  {
    ...keyLabels,
    slug: "sms",
    name: "SMS",
    keySection: "Suas chaves de SMS",
    emptyTitle: "Nenhuma chave de SMS registrada ainda.",
    emptyHint: "Cadastre uma chave para usar nas ferramentas que precisam de SMS.",
    modalTitle: "Nova chave SMS",
    modalSubtitle: "Provedor de SMS",
    icon: MessageSquareTextIcon,
    columns: ["Entrega", "Tempo de entrega", "Números"],
    providers: [
      { id: "hero-sms", name: "Hero-SMS", subtitle: "473.936 medições", letter: "H", tone: "violet", stats: ["73,6%", "15,9 s", "473.936"] },
      { id: "grizzly", name: "GrizzlySMS", subtitle: "90.842 medições", letter: "G", tone: "orange", stats: ["63,8%", "20,8 s", "90.842"] },
      { id: "tiger", name: "Tiger-SMS", subtitle: "38.328 medições", letter: "T", tone: "pink", stats: ["70,8%", "16,6 s", "38.328"] },
      { id: "sms-activation", name: "SMS-Activation-Service", subtitle: "342 medições", letter: "A", stats: ["44,2%", "33,5 s", "342"] },
      { id: "onlinesim", name: "OnlineSim", subtitle: "36 medições", letter: "O", tone: "blue", stats: ["86,1%", "24,5 s", "36"] },
      { id: "sms-man", name: "SMS-Man", subtitle: "Sem dados ainda", letter: "S", tone: "cyan", stats: [null, null, null] },
    ],
  },
  {
    ...keyLabels,
    slug: "email",
    name: "E-mail",
    keySection: "Suas chaves de e-mail",
    emptyTitle: "Nenhuma chave de e-mail registrada ainda.",
    emptyHint: "Adicione uma chave para usar nas ferramentas que verificam caixa de entrada.",
    modalTitle: "Nova chave E-mail",
    modalSubtitle: "Provedor de e-mail",
    icon: MailIcon,
    columns: ["Chaves válidas", "Registrados", "Utilizáveis"],
    providers: [
      { id: "22do", name: "22.do (Outlook)", subtitle: "49 medições", letter: "2", tone: "cyan", stats: ["95,9%", "49", "47"] },
      { id: "smailpro", name: "SmailPro (Gmail)", subtitle: "5 medições", letter: "S", tone: "blue", stats: ["80,0%", "5", "4"] },
      { id: "uorak", name: "Uorak (uorak.com)", subtitle: "3 medições", letter: "U", stats: ["100,0%", "3", "3"] },
      { id: "hero-email", name: "Hero SMS (Email)", subtitle: "1 medição", letter: "H", tone: "violet", stats: ["0,0%", "1", null] },
    ],
  },
  {
    ...keyLabels,
    slug: "captcha",
    name: "Captcha",
    keySection: "Suas chaves de captcha",
    emptyTitle: "Nenhuma chave de captcha registrada ainda.",
    emptyHint: "Cadastre uma chave para usar nas ferramentas que precisam resolver captchas.",
    modalTitle: "Nova chave Captcha",
    modalSubtitle: "Provedor de captcha",
    icon: ShieldCheckIcon,
    columns: ["Sucesso", "Tempo médio", "Resolvidos"],
    providers: [
      { id: "capsolver", name: "CapSolver", subtitle: "28.600 medições", letter: "C", tone: "blue", stats: ["98,2%", "5,4 s", "28.600"] },
      { id: "2captcha", name: "2Captcha", subtitle: "15.300 medições", letter: "2", tone: "orange", stats: ["95,8%", "8,1 s", "15.300"] },
      { id: "anticaptcha", name: "Anti-Captcha", subtitle: "6.800 medições", letter: "A", tone: "pink", stats: ["93,4%", "7,6 s", "6.800"] },
      { id: "capmonster", name: "CapMonster", subtitle: "2.100 medições", letter: "M", tone: "violet", stats: ["96,1%", "6,2 s", "2.100"] },
    ],
  },
];

export const findSupplyKind = (slug: string) => supplyKinds.find((kind) => kind.slug === slug);
