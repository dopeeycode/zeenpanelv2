import { type LucideIcon, MailIcon, MessageSquareTextIcon, NetworkIcon, ShieldCheckIcon } from "lucide-react";

export type SupplyProvider = {
  id: string;
  name: string;
  subtitle?: string;
  color: string;
  letter: string;
};

export type SupplyKind = {
  slug: string;
  name: string;
  description: string;
  keySection: string;
  emptyTitle: string;
  emptyHint: string;
  modalTitle: string;
  modalSubtitle: string;
  icon: LucideIcon;
  providers: SupplyProvider[];
  columns: { key: string; label: string }[];
  stats: Record<string, Record<string, string | number | null>>;
  statLabel?: string;
};

const smsProviders: SupplyProvider[] = [
  { id: "hero-sms", name: "Hero-SMS", subtitle: "473.936 medições", color: "bg-green-600", letter: "+" },
  { id: "grizzly", name: "GrizzlySMS", subtitle: "90.842 medições", color: "bg-orange-600", letter: "G" },
  { id: "tiger", name: "Tiger-SMS", subtitle: "38.328 medições", color: "bg-red-600", letter: "T" },
  { id: "sms-activation", name: "SMS-Activation-Service", subtitle: "342 medições", color: "bg-zinc-600", letter: "SMS" },
  { id: "onlinesim", name: "OnlineSim", subtitle: "36 medições", color: "bg-blue-600", letter: "O" },
  { id: "sms-man", name: "SMS-Man", subtitle: "Sem dados ainda", color: "bg-purple-600", letter: "S" },
];

const emailProviders: SupplyProvider[] = [
  { id: "22do", name: "22.do (Outlook)", subtitle: "49 medições", color: "bg-violet-600", letter: "M" },
  { id: "smailpro", name: "SmailPro (Gmail)", subtitle: "5 medições", color: "bg-teal-600", letter: "S" },
  { id: "uorak", name: "Uorak (uorak.com)", subtitle: "3 medições", color: "bg-zinc-600", letter: "U" },
  { id: "hero-email", name: "Hero SMS (Email)", subtitle: "1 medição", color: "bg-green-600", letter: "+" },
];

const proxyProviders: SupplyProvider[] = [
  { id: "smartproxy", name: "SmartProxy", subtitle: "4.217.938 medições", color: "bg-emerald-600", letter: "S" },
  { id: "naproxy", name: "NaProxy", subtitle: "284.047.709 medições", color: "bg-blue-600", letter: "N" },
  { id: "fiproxy", name: "FiProxy", subtitle: "33.356.043 medições", color: "bg-orange-600", letter: "F" },
  { id: "iproyal", name: "IPRoyal", subtitle: "6.350.121 medições", color: "bg-violet-600", letter: "I" },
  { id: "decodo", name: "Decodo", subtitle: "2.034 medições", color: "bg-zinc-600", letter: "D" },
];

const captchaProviders: SupplyProvider[] = [
  { id: "capsolver", name: "CapSolver", subtitle: "28.600 medições", color: "bg-blue-600", letter: "C" },
  { id: "2captcha", name: "2Captcha", subtitle: "15.300 medições", color: "bg-green-600", letter: "2" },
  { id: "anticaptcha", name: "Anti-Captcha", subtitle: "6.800 medições", color: "bg-red-600", letter: "A" },
  { id: "capmonster", name: "CapMonster", subtitle: "2.100 medições", color: "bg-purple-600", letter: "C" },
];

export const supplyKinds: SupplyKind[] = [
  {
    slug: "proxies",
    name: "Proxies",
    description: "Proxies que seus módulos usam para rotacionar conexões.",
    keySection: "Seus proxies",
    emptyTitle: "Nenhum proxy registrado ainda.",
    emptyHint: "Cadastre um proxy para desbloquear os módulos que precisam de conexão rotativa.",
    modalTitle: "Novo Proxy",
    modalSubtitle: "Configuração de rede",
    icon: NetworkIcon,
    providers: proxyProviders,
    columns: [
      { key: "residencial", label: "Residencial" },
      { key: "movel", label: "Móvel" },
      { key: "isp", label: "ISP / Estático" },
      { key: "datacenter", label: "Datacenter" },
      { key: "seus", label: "Seus" },
    ],
    stats: {
      smartproxy: { residencial: "70.2 %", movel: "15.16 %", isp: "2.034", datacenter: "—", seus: null },
      naproxy: { residencial: "65.8 %", movel: "18.2 %", isp: "1.890", datacenter: "—", seus: null },
      fiproxy: { residencial: "72.1 %", movel: "10.4 %", isp: "3.102", datacenter: "—", seus: null },
      iproyal: { residencial: "58.9 %", movel: "22.1 %", isp: "1.245", datacenter: "—", seus: null },
      decodo: { residencial: "61.4 %", movel: "15.8 %", isp: "980", datacenter: "—", seus: null },
    },
    statLabel: "on-line",
  },
  {
    slug: "sms",
    name: "SMS",
    description: "Painéis de onde seus módulos compram números descartáveis.",
    keySection: "Suas chaves de SMS",
    emptyTitle: "Nenhuma chave de SMS registrada ainda.",
    emptyHint: "Cadastre uma chave para desbloquear os módulos que precisam de número.",
    modalTitle: "Nova chave SMS",
    modalSubtitle: "Provedor de ativação SMS",
    icon: MessageSquareTextIcon,
    providers: smsProviders,
    columns: [
      { key: "entrega", label: "Entrega" },
      { key: "tempo", label: "Tempo até o código" },
      { key: "numeros", label: "Números" },
      { key: "seus", label: "Seus" },
    ],
    stats: {
      "hero-sms": { entrega: "73.6 %", tempo: "15.9 s", numeros: "473.936", seus: null },
      grizzly: { entrega: "63.8 %", tempo: "20.8 s", numeros: "90.842", seus: null },
      tiger: { entrega: "70.8 %", tempo: "16.6 s", numeros: "38.328", seus: null },
      "sms-activation": { entrega: "44.2 %", tempo: "33.5 s", numeros: "342", seus: null },
      onlinesim: { entrega: "86.1 %", tempo: "24.5 s", numeros: "36", seus: null },
      "sms-man": { entrega: null, tempo: null, numeros: null, seus: null },
    },
  },
  {
    slug: "email",
    name: "E-mail",
    description: "Caixas de e-mail com que seus módulos verificam endereços.",
    keySection: "Suas chaves de e-mail",
    emptyTitle: "Nenhuma chave de e-mail registrada ainda.",
    emptyHint: "Adicione uma chave para desbloquear os módulos que verificam caixa de entrada.",
    modalTitle: "Nova chave E-mail",
    modalSubtitle: "Provedor de e-mail",
    icon: MailIcon,
    providers: emailProviders,
    columns: [
      { key: "validas", label: "Chaves válidas" },
      { key: "registrados", label: "Registrados" },
      { key: "utilizaveis", label: "Utilizáveis" },
      { key: "seus", label: "Seus" },
    ],
    stats: {
      "22do": { validas: "95.9 %", registrados: "49", utilizaveis: "47", seus: null },
      smailpro: { validas: "80.0 %", registrados: "5", utilizaveis: "4", seus: null },
      uorak: { validas: "100.0 %", registrados: "3", utilizaveis: "3", seus: null },
      "hero-email": { validas: "0.0 %", registrados: "1", utilizaveis: null, seus: null },
    },
  },
  {
    slug: "captcha",
    name: "Captcha",
    description: "Serviços de resolução de captcha para seus módulos.",
    keySection: "Suas chaves de captcha",
    emptyTitle: "Nenhuma chave de captcha registrada ainda.",
    emptyHint: "Cadastre uma chave para desbloquear os módulos que precisam resolver captchas.",
    modalTitle: "Nova chave Captcha",
    modalSubtitle: "Provedor de captcha",
    icon: ShieldCheckIcon,
    providers: captchaProviders,
    columns: [
      { key: "sucesso", label: "Sucesso" },
      { key: "tempo", label: "Tempo médio" },
      { key: "resolvidos", label: "Resolvidos" },
      { key: "seus", label: "Seus" },
    ],
    stats: {
      capsolver: { sucesso: "98.2 %", tempo: "5.4 s", resolvidos: "28.600", seus: null },
      "2captcha": { sucesso: "95.8 %", tempo: "8.1 s", resolvidos: "15.300", seus: null },
      anticaptcha: { sucesso: "93.4 %", tempo: "7.6 s", resolvidos: "6.800", seus: null },
      capmonster: { sucesso: "96.1 %", tempo: "6.2 s", resolvidos: "2.100", seus: null },
    },
  },
];

export const findSupplyKind = (slug: string) => supplyKinds.find((kind) => kind.slug === slug);
