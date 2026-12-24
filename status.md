# Status do ZeenPanel

Leia este arquivo antes de mexer no projeto e atualize-o a cada etapa: onde paramos, o que foi decidido e por quê. As regras de trabalho estão em [AGENTS.md](AGENTS.md).

## Agora

- **Última entrega:** integração do backend Uber como workspace `apps/uber` no monorepo (23/12/2026).
- **Em andamento:** nada pela metade. O dono manda imagens de referência e cada tela é feita a partir delas.
- **Funciona de verdade:** login, cadastro por convite, conta, perfil, amizades, mensagens, indicações, ranking, Limpar lista, Gerador de senhas e o controle manual de Consumíveis.
- **Só parece funcionar:** em Consumíveis, os números dos provedores são de exemplo, nada é verificado e nenhuma ferramenta usa os cadastros. Preços da Uber, totais da "Plataforma" e preço do token são valores de exemplo. A recarga não cobra.
- **Onde ficam os dados:** contas e mensagens na memória da API (somem ao reiniciar); corridas, pastas, passageiros, consumíveis, usos e preferências no navegador de cada pessoa. O workspace `apps/uber` guarda dados no PostgreSQL (Supabase).
- **Falta decidir com o dono:** preço do token, quais ferramentas entram, e quais telas do frontend Uber recriar primeiro no design system do ZeenPanel.

## Onde estamos

**Etapa 1: landing com login e cadastro por convite.** Pronta no ambiente local em 23/12/2026. Nada foi publicado ainda.

- [x] Estrutura do monorepo (`apps/web` e `apps/api`)
- [x] Design system
- [x] API de login e convites
- [x] Landing, login e cadastro
- [x] Testes e revisão

**Etapa 2: tema escuro e base do painel.** Pronta no ambiente local em 23/12/2026.

- [x] Design system escuro, no lugar do painel de oficina
- [x] Landing, login e cadastro redesenhados
- [x] Painel com menu lateral recolhível, dashboard e página de ferramentas

**Etapa 3: conta, menu do avatar e carteira.** Pronta no ambiente local em 23/12/2026.

- [x] Conta: Geral, Perfil, Segurança e Social funcionam; Notificações ainda está vazia
- [x] Perfil visível para quem tem conta, em `/painel/perfil/<usuário>`
- [x] Menu do avatar com efeitos sonoros e modo leve
- [x] Carteira: simulador de recarga funciona; **não há pagamento**, e Recargas, Uso, Assinaturas e Metas estão vazias

**Etapa 4: Indicações e Ranking.** Pronta no ambiente local em 23/12/2026.

- [x] Indicações: a pessoa cria, copia e cancela convites, e vê quem indicou e em que nível está
- [x] Ranking com o top 7 em 6 categorias, pódio com medalhas e animações

**Etapa 5: pessoas e mensagens.** Pronta no ambiente local em 23/12/2026.

- [x] Resumo do perfil ao passar o mouse no nome, no Ranking e em Indicações
- [x] O resumo entra em sequência e os números contam do zero, também no Ranking e no perfil
- [x] Perfil completo: números, contatos, amizade, avaliação e bloqueio
- [x] Conversa em janela no canto da tela, que continua aberta ao trocar de página, e menu Mensagens no topo
- [ ] Anexo, áudio e denúncia (ver Decisões)

**Etapa 6: Ferramentas.** Pronta no ambiente local em 23/12/2026.

- [x] Catálogo com busca (tecla `/`), categorias, ordenação, destaque e contagem de usos
- [x] Funcionando no catálogo: Limpar lista, Gerador de senhas e Uber. Encurtar link está como "Em breve"
- [x] Página da Uber (`/painel/ferramentas/uber`): pastas, lista de corridas e painel de estimativa com abas, em largura total
- [x] Resumo no topo do painel: corridas feitas hoje e total da plataforma
- [x] Página Financeiro (`/painel/financeiro`): corridas feitas, faturamento, gasto com tokens, resultado, categorias e tokens, por período, com gráficos e animação de entrada
- [x] Tela "Selecionar passageiros": pastas, busca, marcar filtro e limpar
- [x] Dashboard mostra as últimas ferramentas usadas
- [ ] Preços da Uber são **valores de exemplo** fixos, com aviso na tela. Falta decidir se haverá ligação com a API oficial
- O dono tirou 9 ferramentas do catálogo em 23/12/2026. As telas de Contador de texto e Porcentagem continuam no código, sem link

**Etapa 7: Consumíveis.** Redesenhada em 23/12/2026.

- [x] `/painel/consumiveis`: 4 abas — Proxies, SMS, E-mail e Captcha, cada uma com provedores (tabela, ou blocos em tela estreita), cadastro e resumo ao lado
- [x] SMS e E-mail: modal "Nova chave" com provedor, nome e chave de API
- [x] Proxies: colar a URL preenche o formulário e detecta o provedor pelo host; porta e host são conferidos; "Qualidade de IP" é uma escolha que fica salva
- [x] Captcha: mesma estrutura de SMS/E-mail, com provedores de resolução
- [x] Liga/desliga e exclusão. O navegador guarda nome, provedor e, no proxy, host, porta, tipo e pool
- [ ] Guardar e verificar chaves e senhas: depende do banco e da API
- [ ] Nenhuma ferramenta usa esses recursos ainda

**Dados de exemplo.** Ligados no ambiente local em 23/12/2026, a pedido do dono, para ver as telas cheias. Aparecem no Ranking, em Indicações, em Mensagens (2 conversas, 2 amigos, 1 pedido) e na Carteira (totais e Recargas) do primeiro usuário de `DEV_ADMIN_USERNAMES`. Para desligar, use `DEMO_DATA=false` em `apps/api/.env` e reinicie.

**Etapa 8: motor Uber no monorepo.** Iniciada em 23/12/2026.

- [x] Backend Uber copiado para `apps/uber` como workspace npm separado (Express + Prisma/PostgreSQL)
- [x] Typecheck passa nos 3 workspaces
- [x] Banco PostgreSQL no Supabase free tier, migrations aplicadas (10+ tabelas), conexão testada
- [ ] Recriar as telas do frontend Uber dentro de `apps/web`, usando o design system do ZeenPanel e apontando para a API de `apps/uber`
- [ ] Telas previstas: Dashboard, Contas, Pastas, Despacho de corridas, Wallet/Cartões, Telegram/SMS, Configurações, Logs

**Próximos passos**

1. Recriar as telas do frontend Uber no `apps/web` (uma a uma, como nas etapas anteriores).
2. Definir o preço real do token e as faixas de bônus, em `apps/api/src/pricing.ts`.
3. Escolher quais ferramentas o painel vai ter de verdade e trocar as ideias de exemplo.
4. Banco de dados (PostgreSQL na VPS), antes de convidar pessoas de verdade ou receber pagamentos.
5. Escolher o provedor de Pix e cripto e ligar o pagamento.
6. Revisão visual final: passar por todas as telas e mudar o que ainda estiver igual às imagens de referência.
7. Deploy: front na Vercel, API na VPS.

## O produto

Painel de ferramentas para ajudar no dia a dia do usuário. A lista final de ferramentas ainda não foi definida, então a landing não promete nenhuma função específica.

## Como rodar

| Comando (na raiz) | O que faz |
|---|---|
| `npm run dev` | Front em `localhost:3000` e API em `localhost:4000` |
| `npm run dev:uber` | Motor Uber em porta própria (padrão 3000; mude `PORT` em `apps/uber/.env`) |
| `npm run dev:2` | Segunda cópia, sem parar a primeira: `http://127.0.0.1:3100` e API na 4100. Tem dados próprios |
| `npm run admin:senha` | Define usuário e senha do admin de verdade em `apps/api/.env` |
| `npm test` | Testes da API |
| `npm run typecheck`, `npm run lint`, `npm run build` | Verificações (typecheck inclui os 3 workspaces) |

Em um clone novo, rode `npm install` e copie `apps/api/.env.example` para `apps/api/.env`. O login fácil de desenvolvimento está nesse arquivo (`DEV_ADMIN_*`).

Para o motor Uber, copie também `apps/uber/.env.example` para `apps/uber/.env` e preencha as credenciais (PostgreSQL, Telegram, Uber OAuth, etc.). Depois rode `npm run db:generate -w uber`.

Cadastro por convite: `localhost:3000/?invitation_code=dopeey123`. Os códigos ficam em `INVITATION_CODES`, no `.env` da API.

## Mapa

- `AGENTS.md`: regras, como fazer e armadilhas conhecidas
- `apps/web/src/app/globals.css`: design system (cores, fontes, raios, movimento)
- `apps/web/src/app/motion.css`: tokens de movimento da skill `transitions-ds`
- `apps/web/src/components/ui`: componentes shadcn já adaptados
- `apps/web/src/components/tile-grid.tsx`: mosaico da landing
- `apps/web/src/components/panel`: menu lateral, menu da conta e blocos do painel
- `apps/web/src/app/painel/layout.tsx`: estrutura do painel; exige sessão
- `apps/web/src/app/page.tsx`: landing; troca login por cadastro conforme o convite
- `apps/web/src/app/painel/conta` e `carteira`: cada aba é uma página
- `apps/web/src/components/account` e `wallet`: formulários da conta e simulador de recarga
- `apps/web/src/components/form-fields.tsx` e `lib/use-submit.ts`: campos e envio de todos os formulários
- `apps/web/src/lib/preferences.ts`: efeitos sonoros e modo leve
- `apps/api/src/app.ts`: login, cadastro e verificação de sessão
- `apps/api/src/account-routes.ts`: perfil, foto, senha, redes e carteira
- `apps/api/src/referral-routes.ts`: convites pessoais, níveis e ranking
- `apps/web/src/components/ranking`: card de categoria e pódio (animações `rank-*` em `globals.css`)
- `apps/web/src/components/count-up.tsx`: contagem do zero ao valor real
- `apps/web/src/lib/tools.ts`: catálogo de ferramentas; as telas ficam em `components/tools`
- `apps/web/src/components/panel/panel-content.tsx`: largura das telas; as de várias colunas entram na lista `wide`
- `apps/web/src/components/finance`: página Financeiro
- `apps/web/src/components/supplies`, `lib/supply-kinds.ts` e `lib/supplies.ts`: página Consumíveis, seus tipos e os dados
- `apps/web/src/components/rides`: página da Uber
- `apps/web/src/lib/stored.ts`: dados guardados no navegador (preferências e usos)
- `apps/web/src/components/people`: resumo no hover, botões de amizade e avaliação
- `apps/web/src/components/chat`: janela de conversa, menu Mensagens e consulta periódica
- `apps/api/src/social-routes.ts` e `social-store.ts`: perfil completo, amizade, avaliação, bloqueio e mensagens
- `apps/api/src/demo.ts`: dados de exemplo
- `apps/api/src/pricing.ts`: preço e bônus dos tokens (valores de exemplo)
- `apps/api/src/store.ts`: armazenamento em memória, a ser trocado pelo banco
- `apps/uber/`: motor Uber completo — workspace separado (Express + Prisma/PostgreSQL)
- `apps/uber/src/orchestrator/signupOrchestrator.ts`: fluxo de criação de conta (telefone → SMS → email → sessão web → wallet)
- `apps/uber/src/integrations/uber/web/`: Web GraphQL Engine (cotação, despacho, rastreamento, cancelamento)
- `apps/uber/src/integrations/uber/oauth/`: OAuth 2.0 oficial (AES-256-GCM, state anti-CSRF)
- `apps/uber/src/integrations/uber/wallet/`: wallet e vinculação de cartão (Braintree CSE + Uber Tokenizer)
- `apps/uber/src/modules/rides/`: Ride Core — FSM de status, anti-duplicação, auditoria
- `apps/uber/src/modules/realtime/`: SSE em tempo real com ticket efêmero
- `apps/uber/prisma/schema.prisma`: 10+ models (User, Account, Folder, Ride, PaymentMethod, etc.)

## Decisões

| Data | Decisão | Por quê |
|---|---|---|
| 23/12/2026 | Regras em `AGENTS.md`, e o `CLAUDE.md` só aponta para ele | Pedido do dono: trocar de IA sem perder o contexto. Um arquivo só evita regras diferentes para cada ferramenta |
| 23/12/2026 | Front em Next.js na Vercel | Combina com as skills do projeto e o deploy é simples |
| 23/12/2026 | API em Hono + TypeScript na VPS da Hostinger | Leve, mesma linguagem do front, roda em qualquer Node |
| 23/12/2026 | Monorepo com npm workspaces | Um lugar só para tudo; o npm já estava instalado |
| 23/12/2026 | Sem banco de dados por enquanto | Pedido do dono. Admin e convites ficam no `.env` da API |
| 23/12/2026 | Todo o armazenamento passa pela interface `Store` | Quando houver banco, muda só a implementação, não as rotas |
| 23/12/2026 | Cadastro só com `?invitation_code=` válido | Pedido do dono. Sem convite, a tela mostra só o login. A API também confere o código no envio |
| 23/12/2026 | Cada convite cria uma conta | Um link vazado não abre o painel para várias pessoas |
| 23/12/2026 | Sessão em cookie HttpOnly, de 7 dias | JavaScript da página não consegue ler o cookie |
| 23/12/2026 | Navegador chama `/api` no front, que repassa para a API | O cookie fica no mesmo domínio e não é preciso configurar CORS |
| 23/12/2026 | 5 tentativas de login por minuto, por usuário | Freia adivinhação de senha sem depender do IP, que chega mascarado pela Vercel |
| 23/12/2026 | Login e cadastro por usuário e senha, sem e-mail | Pedido do dono. Um e-mail ainda serve como nome de usuário, mas não é exigido |
| 23/12/2026 | Login fácil de admin, só em desenvolvimento | Pedido do dono, para agilizar o uso local. A senha é fraca, então a API ignora `DEV_ADMIN_*` em produção |
| 23/12/2026 | Produção é o modo padrão da API; só `npm run dev` passa `--dev` | Esquecer uma variável na VPS não libera o login fácil |
| 23/12/2026 | Porta da API em `API_PORT`, não `PORT` | Ao rodar front e API juntos, os dois liam `PORT` e disputavam a 3000 |
| 23/12/2026 | Um único design system, em `globals.css` | Pedido do dono. Nenhuma tela define cor própria |
| 23/12/2026 | ~~Visual de painel perfurado de oficina, em verde claro~~ | Descartado: o dono não gostou e pediu algo mais escuro |
| 23/12/2026 | Tema escuro: fundo preto, cartões grafite, roxo `#8b5cf6` como único destaque, botões arredondados | Pedido do dono, com base em uma imagem de referência (painel HSC) |
| 23/12/2026 | Da referência vieram o estilo e a organização, não a marca | Uma área só entra quando o dono pede: Carteira e Ranking entraram depois. O menu só mostra o que existe |
| 23/12/2026 | Mosaico na entrada, com uma peça acesa; todas acendem ao entrar | Repete a ideia do logo: cada peça é um espaço do painel |
| 23/12/2026 | Montserrat em toda a interface | Próxima da letra usada na referência |
| 23/12/2026 | Só tema escuro | Pedido do dono. Um tema só mantém o design system enxuto |
| 23/12/2026 | Páginas Conta e Carteira e menu do avatar | Pedido do dono, com base em três telas do HSC. Substitui a decisão de deixar a carteira de fora |
| 23/12/2026 | Fora: Estoque, Tour, Suporte, Clube VIP, banner enviado, moldura e gift code (mensagens entraram depois) | Dependem de áreas que o ZeenPanel não tem; seriam botões sem função |
| 23/12/2026 | O botão de recarga avisa que o pagamento não está disponível | Não há provedor. A tela não finge cobrança nem saldo |
| 23/12/2026 | R$ 0,10 por token e bônus de 0 a 50% são **valores de exemplo** | Faltava um preço para a tela funcionar. As faixas seguem a referência, exceto a primeira, sem bônus. O dono precisa confirmar |
| 23/12/2026 | Preço e bônus vêm da API | O valor cobrado nunca poderá depender do navegador |
| 23/12/2026 | Abas são páginas com endereço próprio | Dá para abrir direto, voltar e compartilhar o link |
| 23/12/2026 | A foto é cortada e reduzida para WebP 512×512 no navegador; a API aceita até 1 MB e confere os bytes | Envio leve, sem biblioteca de imagem na VPS, e remove dados ocultos como a localização |
| 23/12/2026 | Trocar a senha encerra as outras sessões | Tira o acesso de quem tinha a senha antiga |
| 23/12/2026 | Telefone e redes só aparecem para quem tem conta | Evita expor contato na internet aberta |
| 23/12/2026 | Efeitos sonoros e modo leve ficam no navegador; som começa desligado | São ajustes do aparelho, e som sem aviso incomoda |
| 23/12/2026 | Verde (`--success`) só para ganho (bônus e resultado positivo), "gostei" e quem está online; degradê só no banner do perfil | O roxo continua como único destaque da interface |
| 23/12/2026 | Cada pessoa cria os próprios convites, com até 5 sem uso | Pedido do dono: é por aqui que as pessoas criam conta. Mantém a regra de um convite por conta |
| 23/12/2026 | Convites do `.env` não contam como indicação | Não pertencem a ninguém; servem para as primeiras contas |
| 23/12/2026 | Níveis por contas indicadas (1, 3, 5, 10, 25, 50, 100), sem comissão | Valores de exemplo. Prometer comissão depende de haver pagamento e de o dono definir a regra |
| 23/12/2026 | ~~Ranking só por indicações~~ | Substituído: o dono pediu várias categorias, como na referência |
| 23/12/2026 | Ranking em 6 categorias: contas indicadas, total recarregado, tokens usados, número de recargas, maior recarga e tempo de casa | Todas saem de dados que o ZeenPanel guarda. Quem tem conta passa a ver os totais de recarga e uso de quem está no top 7 |
| 23/12/2026 | Medalhas só no Ranking; cores de categoria no Ranking, nos ícones das Ferramentas e nas pastas da Uber | Pedido do dono. São tokens do design system; o roxo segue como destaque no resto |
| 23/12/2026 | Animação do pódio começa quando o card aparece na tela | Quem rola a página vê cada pódio subir. Desligada no Modo leve e com movimento reduzido |
| 23/12/2026 | Resumo no hover, perfil completo e mensagens | Pedido do dono, com base em três telas do HSC. Substitui a decisão de deixar mensagens de fora |
| 23/12/2026 | O perfil mostra contas indicadas, nível, recarregado no mês e presença no top 7 | "Lives aprovadas" ficou de fora, como combinado. Todo mundo com conta vê esses números, inclusive o recarregado |
| 23/12/2026 | Qualquer pessoa com conta pode mandar mensagem; quem não quer, bloqueia | Segue a referência, onde o botão aparece sem amizade. Limite de 20 mensagens por minuto |
| 23/12/2026 | Bloquear desfaz a amizade e impede mensagem, pedido e avaliação dos dois lados | O perfil não avisa quem foi bloqueado; ao tentar escrever, a pessoa vê que não pode |
| 23/12/2026 | Mensagens por consulta periódica (3 s na conversa aberta, 15 s no resto) | Simples e funciona com a Vercel no meio. Trocar por WebSocket se o uso crescer |
| 23/12/2026 | Sem anexo, áudio e denúncia por enquanto | Os dois primeiros exigem onde guardar arquivos; denúncia exige uma tela para o admin ler |
| 23/12/2026 | Números contam do zero ao aparecer na tela | Pedido do dono: o resumo abria seco. Sem animação no Modo leve e com movimento reduzido |
| 23/12/2026 | As imagens de referência são ponto de partida e padrão a manter entre as telas; no final, tudo é revisto para não ficar igual a elas | Pedido do dono |
| 23/12/2026 | Tela de Ferramentas no desenho da referência, com catálogo próprio | Pedido do dono, só pelo design. Checkers, criadores de conta e consulta de CPF não entram, nem como texto de exemplo |
| 23/12/2026 | ~~Card da Uber só visual~~, com descrição própria | O card agora abre a página da Uber. O texto da referência (criar contas e alternar entre elas) não foi usado |
| 23/12/2026 | Página da Uber no layout da referência, sem lista de contas nem cartões | Pedido do dono, pelo design. Chamar corrida alternando entre várias contas não entra; no lugar há número de passageiros |
| 23/12/2026 | Página da Uber em largura total | Pedido do dono: ficava pela metade em tela grande |
| 23/12/2026 | Página da Uber usa só o nosso design system: roxo na ação principal, sem verde nem aba branca | Pedido do dono, depois de ver o botão verde copiado da referência. Vale para as próximas telas: referência dá o layout, as cores são as nossas |
| 23/12/2026 | Gráficos feitos em HTML e SVG, sem biblioteca, com as cores `--chart-1` a `--chart-3` | São dois gráficos simples. As cores passaram no teste de daltonismo e contraste, e cada categoria mantém a sua |
| 23/12/2026 | No resumo do topo, "Hoje" soma as corridas marcadas como feitas neste navegador; "Plataforma" é um número inventado | Pedido do dono. Sem banco não há total real, então "Plataforma" só aparece com os dados de exemplo ligados |
| 23/12/2026 | No Financeiro, "Gasto com tokens" é o dinheiro pago em recargas no período; o consumo aparece só como total | O consumo de tokens não tem data nem ferramenta registradas, e o cálculo em reais seria um chute |
| 23/12/2026 | Faturamento soma as corridas marcadas como feitas neste navegador | Não há banco nem preço real. Dá para preencher com corridas de exemplo e removê-las num clique |
| 23/12/2026 | Tela de seleção escolhe passageiros, só por nome | Mantém o layout da referência. A fila de contas com cartão não entra, nem só como design |
| 23/12/2026 | Corridas e pastas guardadas só no navegador (`lib/rides.ts`) | Não há banco, e endereços são dados pessoais: nada é enviado |
| 23/12/2026 | Quem ainda não existe aparece com "Em breve" e não é link | Ninguém clica em algo que não abre |
| 23/12/2026 | Usos contados no navegador | Não há banco. Trocar de aparelho zera a contagem |
| 23/12/2026 | `npm run dev:2` usa `127.0.0.1` e a pasta `.next-2` | O Next não aceita dois servidores na mesma pasta, e em `localhost` o login de uma cópia derrubaria o da outra |
| 23/12/2026 | ~~Página Consumíveis com Mapas, E-mail, IA e Armazenamento~~ | Substituído: o dono não quis opções que não estavam na referência |
| 23/12/2026 | ~~Página Consumíveis só com E-mail e SMS~~ | Substituído: o dono pediu as 4 abas da referência |
| 23/12/2026 | Consumíveis com 4 abas: Proxies, SMS, E-mail e Captcha, cada uma com chaves de API e tabela de provedores | Pedido do dono, com base nas telas do HSC. Os provedores mostram dados de exemplo |
| 23/12/2026 | ~~Consumíveis guardam só nome, limite e uso, no navegador~~ | Substituído: limite e uso saíram com o redesenho |
| 23/12/2026 | Chave de API, usuário e senha de proxy nunca são gravados no navegador; as janelas avisam isso | O navegador não é lugar para segredo. Vão para a API quando houver banco |
| 23/12/2026 | Saíram de Consumíveis: "validamos a chave ao vivo", "atualizado ao vivo" e o ícone de link sem destino | Prometiam o que não existe |
| 23/12/2026 | Colunas de Proxies: Sucesso, Latência, Requisições, Risco e Seus | São as da referência; as anteriores tinham sido inventadas. "Seus" conta os cadastros reais |
| 23/12/2026 | Colunas do painel mudam em `lg` ou por `@container`, não em `md` | O menu lateral deixa só 512 px livres em 768 px, e as telas ficavam espremidas |
| 23/12/2026 | ~~Proxies e captcha não entram~~ | Substituído: o dono pediu as 4 abas do HSC, incluindo Proxies e Captcha |
| 23/12/2026 | ~~SMS descartável fica de fora~~ | Substituído: o dono decidiu manter os provedores de SMS da referência |
| 23/12/2026 | Rankings de lives e BINs continuam fora | São peças típicas de fraude com cartão e contas falsas. O dono confirmou que lives e BINs eram só referência visual |
| 23/12/2026 | Dados de exemplo vivem na API, atrás de `DEMO_DATA`, e nunca em produção | As telas usam o mesmo caminho dos dados reais; nada inventado fica escrito no front |
| 23/12/2026 | Selo "Dados de exemplo" no topo do painel | Ninguém confunde número inventado com real |

## Limites conhecidos

- Reiniciar a API apaga contas criadas, **convites, indicações, amizades, mensagens, perfis, fotos, redes e senhas trocadas no painel**, encerra sessões e **reabre convites já usados**. Em desenvolvimento, isso acontece a cada alteração salva na API.
- Corridas, pastas, passageiros e contagem de usos ficam em um navegador só. Limpar os dados do navegador apaga tudo, e duas contas no mesmo navegador veem as mesmas corridas.
- Não há recuperação de senha. Como o cadastro não pede e-mail, ela vai precisar de outro caminho, como o admin redefinir.
- O limite de tentativas vale para uma única instância da API. Quem souber o usuário do admin consegue travar o login dele por 1 minuto de cada vez.
- Convites curtos, como `dopeey123`, servem para teste. Em produção, use códigos longos e aleatórios.

## Verificado em 23/12/2026

- 21 testes da API, tipos, lint e build de produção.
- No navegador: senha errada, login, logout, `/painel` sem sessão, cadastro, convite reutilizado e API fora do ar.
- Celular (375 px) sem rolagem lateral; axe sem violações na entrada e no dashboard com o tema novo.
- Etapa 3, em versão de produção isolada: salvar perfil, foto (enviar, remover, arquivo inválido), trocar senha, encerrar sessões, redes, preferências, simulador de recarga e cadastro por convite. As 13 páginas do painel cabem em 375 px.
- axe na etapa 3: sem violações, exceto um aviso no botão do avatar quando a pessoa não tem foto (as iniciais são decorativas e não fazem parte do nome "Sua conta").
- Etapa 4, em versão de produção isolada: criar 5 convites, copiar, cancelar, cadastrar pelo link e subir de nível; ranking com 5 pessoas; axe sem violações e sem rolagem lateral em 375 px.
- Ranking novo: axe sem violações, sem rolagem lateral em 375 px, e tudo visível no Modo leve.
- Etapa 5: resumo no hover, envio, minimizar, amizade, avaliação e bloqueio no navegador; axe sem violações; sem rolagem lateral em 375 px. A troca de mensagens entre duas contas foi conferida nos testes da API, não em dois navegadores.
- Etapa 6: busca, categorias e as 4 ferramentas simples que existiam na época, no navegador; axe sem violações no catálogo e no gerador de senhas; sem rolagem lateral em 375 px no catálogo, no contador e na porcentagem.
- Página da Uber: salvar, favoritar, pastas, lixeira e abas no navegador; axe sem violações e sem rolagem lateral em 375 px.
- Financeiro: os quatro períodos, gráficos, animação e exemplos no navegador; axe sem violações e sem rolagem lateral em 375 px.
- Consumíveis: cadastro com e sem erro, URL colada, pausar e excluir no navegador, em 375 px.
- Largura: 18 páginas do painel sem rolagem lateral em 320, 375, 768, 1024 e 1440 px.
- Ainda não testado com leitor de tela, nem em Vercel e VPS.
