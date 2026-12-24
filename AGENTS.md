# ZeenPanel: guia para qualquer IA ou pessoa

Painel de ferramentas para o dia a dia do usuário, com cadastro só por convite. Este arquivo tem as regras e o jeito de trabalhar. O estado atual e o motivo de cada decisão ficam em [status.md](status.md).

## Antes de começar

1. Leia `status.md`: "Agora", "Próximos passos" e "Decisões".
2. Para mexer no front, leia também `apps/web/AGENTS.md`: a versão do Next.js é nova e tem mudanças que você pode não conhecer.
3. Confira no código antes de confiar no texto. Se os dois discordarem, vale o código; corrija o texto.

## Regras

- **Contexto:** atualize `status.md` a cada etapa, com onde paramos, o que foi decidido e por quê. Quando uma decisão mudar, risque a antiga e diga o que a substituiu.
- **Um único design system**, em `apps/web/src/app/globals.css`. Telas usam só os tokens semânticos e os componentes de `apps/web/src/components/ui`. Nenhuma tela define cor própria.
- **Imagens de referência dão o layout; as cores são sempre as nossas.** Fundo preto, cartões grafite, roxo na ação principal. No final, todas as telas serão revistas para não ficarem iguais às imagens.
- **Skills:** use as de `.agents/skills` em trabalho de interface. Cada pasta tem um `SKILL.md`; leia o que combina com a tarefa.
- **Textos** da interface em português do Brasil, simples e diretos.
- **Nada finge ser real.** Número inventado leva aviso na tela ou o selo "Dados de exemplo". Botão sem função não entra; o que ainda não existe aparece como "Em breve".
- **Fora do ZeenPanel, nem como exemplo:** checkers, BINs, criação de contas em massa, consulta de CPF e fila que alterna entre contas ou cartões. Os motivos estão em "Decisões".
- **Segredos** ficam em `apps/api/.env` e `apps/uber/.env`, que não vão para o Git. Nunca copie os valores para outro arquivo.

## Antes de encerrar uma etapa

Rode na raiz: `npm run typecheck`, `npm run lint`, `npm test` e `npm run build`. Em mudança de tela, confira também no navegador, no computador e em 375 px de largura.

## Como fazer

**Ferramenta nova**
1. Acrescente um item em `apps/web/src/lib/tools.ts`. Com `ready: false` ela aparece como "Em breve".
2. Crie a tela em `apps/web/src/components/tools` e registre em `screens`, em `apps/web/src/app/painel/ferramentas/[slug]/page.tsx`.
3. Se precisar de página própria, com várias colunas, siga o exemplo da Uber: pasta em `app/painel/ferramentas/<slug>` e o endereço na lista `wide` de `components/panel/panel-content.tsx`.
4. Mude `ready` para `true`.

**Página nova no menu:** crie `app/painel/<nome>/page.tsx` e o item em `links`, em `components/panel/app-sidebar.tsx`.

**Dado guardado no navegador:** use `createStored`, de `lib/stored.ts`. Exemplos: `lib/rides.ts` e `lib/tool-usage.ts`.

**Dado guardado na API:** passe pela interface `Store`, em `apps/api/src/store.ts`, para a troca pelo banco não mexer nas rotas.

**Motor Uber (`apps/uber`):** workspace separado com Express + Prisma/PostgreSQL. Tem stack própria (CommonJS, Prisma, Playwright). As telas do frontend Uber ficam em `apps/web`, usando nosso design system, e chamam a API de `apps/uber`. Para rodar: `npm run dev:uber`. Precisa de `.env` com PostgreSQL e credenciais (copie de `.env.example`).

**Animação:** reaproveite as classes de `globals.css` (`stagger-in`, `chart-*`, `rank-*`) e o `CountUp`. Toda animação nova precisa parar com movimento reduzido.

## Armadilhas já encontradas

- **Salvar qualquer arquivo da API em desenvolvimento apaga os dados** (contas, perfil, mensagens), porque ela reinicia e guarda tudo em memória. Avise o dono antes de mexer em `apps/api`.
- **`cacheComponents` está ligado:** dado que depende da sessão ou da requisição precisa ficar dentro de `<Suspense>`, ou o build falha.
- **A página anterior continua escondida no DOM** ao navegar. Feche janelas abertas na troca de página e, em testes, filtre pelo que está visível.
- **Componente de servidor não passa função nem ícone** para componente de cliente. Por isso `tool-icon.tsx` é um arquivo separado, sem `"use client"`.
- **O menu lateral ocupa 256 px a partir de 768 px:** `md:` não quer dizer que há espaço. Para colunas dentro do painel, use `lg:` ou `@container`. Texto `sr-only` dentro de área com rolagem precisa de um pai `relative`, ou alarga a página inteira.
- **Os componentes usam Base UI, não Radix:** troque o elemento com `render={...}`, não com `asChild`.
- **"Port 3000 is in use" não é defeito:** o painel já está aberto. Para uma segunda cópia, `npm run dev:2`.
- **Na API, imports terminam em `.js`**, mesmo apontando para arquivos `.ts`.
- **O workspace `apps/uber` usa CommonJS** (não ESM). Prisma gera o client no `node_modules` do monorepo. `npm run db:generate -w uber` precisa rodar antes do typecheck.
