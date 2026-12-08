# HacingHub 0.6.5 — Plano de implementação

> Documento de planejamento da versão 0.6.5. Escrito antes da implementação,
> na ordem pedida pelo Gustavo: **documentação primeiro, depois os scripts,
> depois a caça a bugs**. Nada aqui é promessa de backend hospedado: continua
> não existindo API pública do HacingHub — o que muda é como o app lida com
> isso. Status: planejamento; implementação em andamento no clone local.

## 1. Objetivo

Deixar o HacingHub mais simples de usar e mais parecido com as ferramentas
que o Gustavo usa como referência — OpenHands para as telas e a experiência
do agente, Arena para o chat e a interface — mantendo os recursos próprios
do HacingHub (multi-modelo, comparação lado a lado, provedores, Agent Tools,
terminal, IDE, SQL por conversa). E tirar o "HacingHub server" do caminho
do usuário: o servidor passa a se resolver sozinho.

## 2. Resumo do que entra

| # | Item | Onde |
|---|------|------|
| 1 | Telas inspiradas no OpenHands | Landing + app |
| 2 | Chat e interface inspirados na Arena | App (sidebar, conversas) |
| 3 | Experiência do agente estilo OpenHands Cloud | Chat (pensamento, terminal, arquivos) |
| 4 | Fim do "HacingHub server" — servidor automático | App inteiro |
| 5 | Terminal e IDE integrados à conversa e ao repositório | Chat, `/terminal`, `/ide` |
| 6 | Correção do erro `Request failed with HTTP 404` | App (9 páginas) |
| 7 | Caça a bugs no app e nos scripts de backend | App + `scripts/`, `services/` |
| 8 | Versão 0.6.5 + notas da release | Repo inteiro |

## 3. Telas inspiradas no OpenHands

Referências: `openhands.dev` e `app.all-hands.dev`. Inspiração apenas —
sem copiar marca, logo, layout exato ou interface completa.

- **Tema escuro como identidade do agente**: o OpenHands é escuro por
  padrão; o HacingHub mantém seus temas preto e branco puros (0.6.0) e usa
  o escuro como a cara da experiência do agente.
- **Menu de download estilo "Get OpenHands"**: um botão que abre as opções
  — Try it now (HacingHub Cloud, no navegador), npm, npx, Docker e "todas
  as opções de instalação". O menu de download da 0.6.0 já existe; aqui ele
  cresce e fica no padrão OpenHands.
- **Posicionamento "Your agents. Your models. Your runtime."**: a landing
  passa a falar de agentes, modelos e runtime próprios, sem padronizar em
  um único agente ou modelo — o usuário traz o agente dele.
- **Templates de automação**: seção "Build it once. Let agents keep it
  running." — automações prontas (ex.: revisar PRs, triagem de incidentes,
  resumo de canal) que disparam sozinhas a partir de eventos (GitHub, Slack,
  agenda). Na 0.6.5 entram os templates visíveis + o disparo manual; o
  disparo automático por evento fica documentado como próximo passo se
  precisar de backend.
- **Grade de integrações**: "Integrate with the apps you rely upon" —
  GitHub, Slack, Jira, Linear e outros, via MCP, para os agentes agirem no
  fluxo de trabalho inteiro. Entra como seção real em Agent Tools → MCP,
  não como imagem decorativa.

## 4. Chat e interface inspirados na Arena

Referência: `arena.ai`. Inspiração apenas — sem copiar marca ou layout.

- **Sidebar**: New Chat, Leaderboard, Inbox, Search e "See more" para o
  resto. Conversas recentes em cima e **OLDER** (antigas) separadas
  embaixo, como na Arena.
- **Card promocional "Get More Done With Agents"**: aparece uma vez, com
  "Try it now" e "Hide this" — e o esconder fica salvo.
- **Linha da conta embaixo**: avatar + e-mail + menu, como na Arena.
- **Com os nossos recursos**: o seletor de modelo real, o Mode picker
  (Chat / Compare / Collaborate) da 0.6.0, o menu "More" (Arena,
  Orchestration, Agent Systems, Terminal, IDE, Usage) e o estado de
  "sem servidor" continuam — a Arena é o molde, não o conteúdo.

## 5. Experiência do agente estilo OpenHands Cloud

Referência: prints do OpenHands Cloud enviados pelo Gustavo. O que muda no
chat quando um agente trabalha:

- **Pensamento visível**: blocos "Pensando" dentro da conversa, mostrando
  o raciocínio do agente antes de agir — igual ao OpenHands, que mostra
  "The user wants a simple modern HTML5 page..." antes de listar arquivos.
  Não é texto inventado: é o raciocínio real que o modelo emite.
- **Terminal dentro do chat**: comandos e a saída deles aparecem inline na
  conversa (ex.: `pwd && ls -la /workspace/project/Test` + resultado),
  sem precisar trocar de aba.
- **Explorador de arquivos integrado**: painel "Arquivos" ao lado da
  conversa, com a árvore do workspace do projeto — o mesmo workspace que
  o terminal e a IDE usam.
- **Botão VSCode**: abre o projeto no VSCode (quando disponível), como no
  OpenHands Cloud.
- **Rico / Simples**: alternância entre visão rica (com painéis) e visão
  simples (só a conversa).
- **Workspace por projeto**: cada projeto/conversa tem seu diretório
  (`/workspace/project/<nome>`), com `.git` e arquivos próprios.

## 6. Fim do "HacingHub server" — servidor automático

O problema: hoje o app pede "Conecte seu servidor HacingHub" e endereço
de API. Isso tira a simplicidade. A 0.6.5 remove o "HacingHub server" da
interface e o servidor passa a se resolver sozinho:

- **Na Web (Cloud)**: sem servidor, o app já funciona em modo demo
  (0.6.0, respostas prontas e marcadas, nada enviado). Com login social,
  o app tenta a API automaticamente: primeiro um endereço salvo, depois
  a origem configurada no build, depois o modo demo — sem formulário
  obrigatório. O campo de endereço vira "Avançado", escondido.
- **No desktop**: o app acompanha o servidor local e sobe/conecta sozinho;
  o usuário não digita endereço.
- **No terminal/CLI**: a CLI é cliente da API, não algo de que o Cloud
  dependa — o Cloud nunca pede a CLI.
- **Limite honesto**: continua não existindo API pública hospedada do
  HacingHub. "Automático" significa: o app se vira com o que tem (demo,
  servidor local, endereço salvo) e nunca trava o usuário num formulário.
  Provedores, agentes e terminal de verdade continuam precisando de um
  servidor HacingHub alcançável — isso fica escrito na tela, sem rodeio.

## 7. Terminal e IDE integrados à conversa e ao repositório

- **Conversa ligada a um repositório**: uma conversa pode ter um
  repositório específico. O terminal e a IDE passam a operar no workspace
  daquele repositório, e o chat mostra o contexto do repo (nome, branch).
- **Mesmas proteções**: workspace por usuário, aprovação para o agente
  escrever (via `file_write`), terminal com aprovação e limites — nada
  disso muda, só o escopo fica amarrado ao repo da conversa.
- **Sem repo ligado**: terminal e IDE usam o workspace padrão da conversa,
  como hoje.

## 8. Correção do erro `Request failed with HTTP 404`

Diagnóstico confirmado ao vivo em 2026-12-08 (só leitura, nenhum fix
aplicado ainda):

- **Não é rota faltando na API nem bug no repositório.** O app estático
  do GitHub Pages chama `/api/...` na origem do Pages
  (`g3stavo73.github.io`), onde não existe API nenhuma. O Pages devolve
  a página HTML 404 dele e o app mostra a mensagem genérica do `ApiError`.
  Prova: `GET https://g3stavo73.github.io/HacingHub/api/providers` →
  404 `text/html` (página "Page not found" do GitHub); o bundle JS e o
  CSS publicados retornam 200 — o deploy está íntegro.
- **Por que o app chama o `/api` do Pages**: `apps/web/src/api.ts`
  (`resolveApiBase`, linhas 29–37) usa o endereço salvo, depois
  `VITE_HACINGHUB_API_URL` de build, depois `''` (mesma origem). O
  `.github/workflows/pages.yml` não define `VITE_HACINGHUB_API_URL`, então
  sem servidor salvo o app chama `/api` no próprio Pages. A mensagem que
  o Gustavo vê é construída em `api.ts:113–121`.
- **Onde aparece**: Chat/Conversas (`MultiChat.tsx`), Arena
  (`Comparison.tsx`), Orchestration, Agent Systems, Terminal, IDE, Usage,
  Agent Tools e o editor de sistema — todas carregam sem guarda de
  servidor e mostram o banner vermelho. Home, Settings e Providers já são
  guardados, por isso os prints do Gustavo não mostravam o erro.
- **O fix**: guardar cada carregamento com `if (!serverConnected) return;`
  e mostrar o estado "sem servidor" em vez de chamar a API — igual ao que
  Dashboard e Settings já fazem. Inclui endurecer
  `Providers.tsx:453–457`, que hoje dispara um 404 silencioso a cada
  visita. O selo "status unknown" no topo **não** é esse erro: é só
  `services === null` porque o status só é buscado com token.
- **Reprodução**: entrar com o Google (só Firebase, sem servidor), abrir
  o Chat ou qualquer página do "More" — o banner vermelho aparece.

## 9. Caça a bugs

Depois da documentação e da implementação, passa-se um pente-fino no app
e nos scripts de backend (`scripts/`, `services/`): cada bug encontrado é
corrigido com teste quando for comportamento de API. O que já se sabe que
existe e entra na lista:

- O erro 404 acima (item 8).
- O composer do hero da landing ainda mostra as abas estáticas antigas
  (Chat / Compare / Collaborate) — cosmético, mapeado na 0.6.0.
- Mensagens de execuções de agentes (agent runs) ainda não são espelhadas
  nos stores de contexto por conversa — follow-up mapeado na 0.6.0.

## 10. Versão 0.6.5

- Bump 0.6.0 → 0.6.5 em todos os lugares (package.json + lock,
  `platform.ts` VERSION, CLI, Python worker, PHP gateway, policy engine
  .NET, README, landing, CHANGELOG).
- Notas da release em `docs/release-notes-0.6.5.md` (rascunho; a tag e a
  release são criadas depois, no navegador, como nas versões anteriores).
- Prints novos da plataforma só depois do deploy — os da 0.6.0 foram
  removidos por estarem desatualizados e não serão recriados de mentira.

## 11. Ordem de trabalho

1. Documentação (este arquivo + docs de comportamento novas/atualizadas).
2. Scripts e implementação.
3. Caça a bugs e correções, incluindo o 404.
4. Verificação: `typecheck`, `build:pages`, `npm test` (205 testes na
   0.6.0 — tem que continuar tudo verde e crescer), `assemble-pages`.
5. Push pelo navegador, CI/Pages verdes, QA visual ao vivo, release 0.6.5.

## 12. O que NÃO entra nesta versão

- API pública hospedada do HacingHub (não existe; nada aqui inventa uma).
- Chave privada do GitHub App (pendente desde a 0.3.0 — precisa do Gustavo).
- Rotação da chave do Firebase + purga do commit `cd9ad73` (proposta
  aguardando confirmação do Gustavo).
- Disparo automático de automações por evento externo (templates entram;
  o gatilho automático fica para depois, se precisar de backend).
- Sincronização/backup dos stores de contexto (arquivos locais; o backup é
  copiar o diretório de dados).

## 13. Decisões e interpretações

- **1 milhão = tokens estimados** (caracteres / 4), decidido na 0.6.0 e
  documentado como estimativa, nunca contagem exata de tokenizer.
- **Tema claro = interface branca, letras pretas** (o "interface preta"
  da mensagem original foi lido como typo); escuro = interface preta,
  letras brancas.
- **"Servidor automático"** = o app resolve sozinho (demo → endereço salvo
  → origem do build), nunca um backend hospedado inventado.
- **Inspiração ≠ cópia**: OpenHands e Arena são moldes de experiência;
  marca, logo, layout exato e interface completa deles não entram.

## 14. Verificação (antes de declarar pronto)

- `npm run typecheck -w @hacinghub/web` → exit 0.
- `npm run build:pages -w @hacinghub/web` → exit 0.
- `npm test` na raiz → todos passando (205 na 0.6.0 + novos testes).
- `node scripts/assemble-pages.mjs` → exit 0; `site/index.html` com
  "Release 0.6.5".
- QA visual ao vivo no site publicado (landing, login, menu More, demo).
