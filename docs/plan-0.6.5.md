# HacingHub 0.6.5 — Plano de implementação

> Documento de planejamento da versão 0.6.5, reescrito com a descrição
> exata das telas de referência (a partir dos prints enviados pelo Gustavo)
> e do funcionamento exato do bug do 404. Ordem de trabalho pedida pelo
> Gustavo: **documentação primeiro, depois os scripts, depois a caça a
> bugs**. Nada aqui é promessa de backend hospedado: continua não existindo
> API pública do HacingHub — o que muda é como o app lida com isso.
> Status: planejamento; implementação em andamento no clone local.

## 1. As telas deles, exatamente como são

Tudo abaixo foi transcrito dos prints enviados pelo Gustavo em
2026-12-08. Nada foi inventado: o que está cortado no print está marcado
como cortado.

### 1.1. OpenHands.dev — landing (prints de 0:12, celular)

**Topo.** Faixa: "Enterprise capabilities. Self-service simplicity. |
Try OpenHands Teams, free for 30 days →". Abaixo: logo de duas mãos à
esquerda e "Menu" à direita.

**Hero.** Título em três linhas, com a última parte em amarelo:

> The open platform for
> *agentic software development* (em amarelo)

Botões, nesta ordem:

1. "Get OpenHands" (fundo claro) — subtítulo "Just for myself" — com
   seta de dropdown. Ao abrir, mostra exatamente:
   - "Try it now" — "OpenHands Cloud" (ícone de nuvem)
   - "npm" — `npm install -g @openhands/agent-canvas` (cortado no print)
   - "npx" — `npx @openhands/agent-canvas` (ícone `>_`)
   - "Docker" — "Sandboxed local container" (ícone de caixa)
   - "All setup options" — "Docs for VM, source, and more" (ícone de link)
2. "Try OpenHands Teams" (contorno escuro) — subtítulo "Use with a team".

Abaixo: 4 ícones pequenos de agentes + "Bring your own agent".

**Prévia do app** (imagem dentro da landing). Sidebar escura com: "New
Chat", "Customize", "Automate", "Conversations", "No repository",
"My New Project", "hello-world", "Repo Testing", "Automation: PR review",
"earth", "Another Project", "Automation: Nightly Security Pa…" (cortado).
Área principal: "Let's Start Building!", campo "What do you want to
build?", botão "+" e seletor "Model", "Open Workspace", "Plugins".
"Recommended automations": "Slack channel monitor", "Slack standup
digest", "PR Review on Open". "Pinned automations": "PR Triage Digest",
"Nightly Security Pass". "Recent Automation Activity": "Nightly Security
Pass", "PR Triage Digest". No rodapé da prévia: "Local" com bolinha verde.

**Seção de integrações.** Cartão escuro:

> Integrate with the apps you rely upon
>
> Trigger work from GitHub, Slack, Jira, Linear, and more. Use MCP to
> connect internal tools, APIs, and data sources so agents can act across
> the full engineering workflow.

Abaixo, uma grade de ícones de apps (Slack colorido, Notion "N",
relâmpago verde, "A" azul, "S" roxo, GitHub, urso, ícone laranja de
nós, triângulo rosa) — alguns parcialmente visíveis atrás de um fade.

**Seção multi-backend.** Rótulo "MULTI-BACKEND" com ícone de camadas:

> Your agents. Your models. Your runtime.
>
> Standardize how agent workflows run without standardizing on one agent
> or model. Use Claude Code, Codex, Gemini CLI, OpenHands, or your own
> stack. OpenHands runs both closed models and open weights like Kimi,
> DeepSeek, and Qwen — locally, in the cloud, or inside your VPC.

**Seção de automações.**

> Build it once. Let agents keep it running.
>
> Start with a template or build your own. Trigger workflows from GitHub,
> Slack, Jira, Linear, schedules, and supported integrations so
> engineering work keeps moving without someone manually starting every
> task.

Botão: "Explore automation templates". Cartões lado a lado:

- "Triage incoming Jira incidents" — "Watch for new bugs or incidents,
  gather logs and recent changes, suggest severity, and route the issue
  to the right owner." — chip "INCIDENT RESPONSE".
- "Review every pull…" (cortado) — "Watch for a configur… requests,
  inspect ful… post an AI review co… label event." — chip "CODE REVIEW".

Abaixo, cartão claro:

> AUTOMATIONS
> From signal to shipped change.
>
> Turn events from your engineering stack into end-… (cortado)

Botão flutuante amarelo de chat no canto inferior direito em todas as
telas.

### 1.2. OpenHands Cloud — app (prints de 0:47–0:48, `app.all-hands.dev`)

**Editor / arquivos.** Barra superior com seta de voltar, aba
"Arquivos" e ícones; botão "VSCode" no canto superior direito. Barra
lateral de atividades à esquerda. Árvore de arquivos:

- pasta `.openhands`
- arquivo `Test` (selecionado)

Aba do editor: "Test". Alternância "Rico | Simples" (Rich/Simple).
Ícones de download e abrir em nova janela. Conteúdo do editor:

```
print('completed')
```

**Conversa com o agente.** A conversa mostra, nesta ordem:

1. "Pensando" com spinner, e "Sessão inicializada" (expansível).
2. Bloco "Pensamento" (expansível) com o raciocínio do agente, em
   inglês, transcrito do print:

> The user wants a simple modern HTML5 page, just a test. Let me creat…
> directory is /workspace/project/Test. Let me check what's there first.
> I should keep it simple — one page, modern HTML5, maybe a nice landi…
> check the directory then create index.html.
> The user speaks Portuguese, so I should respond in Portuguese. Let m…
> modern page.
> Let me check the directory contents first.

3. Chamada de ferramenta "List files in the working directory"
   (expansível), com o comando em bloco de código:

```
pwd && ls -la /workspace/project/Test
```

e a saída:

```
/workspace/project/Test
total 24
drwxr-sr-x 4 openhands openhands 4096 Dec  8 03:47 .
drwxr-sr-x 3 openhands openhands 4096 Dec  8 03:47 ..
drwxr-sr-x 8 openhands openhands 4096 Dec  8 03:47 .git
drwxr-sr-x 3 openhands openhands 4096 Dec  8 03:47 .openhands
-rw-r--r-- 1 openhands openhands   19 Dec  8 03:47 Test
-rw-r--r-- 1 openhands openhands  103 Dec  8 03:47 index.html
```

4. Mais blocos "Pensamento" e a chamada "Show existing index.html and
   Test file" (expansíveis, fechados no print).

Ou seja: o agente pensa em voz alta, mostra cada comando de terminal e
a saída dele dentro da conversa, e o explorador de arquivos fica ao lado.
O workspace do projeto é `/workspace/project/Test`.

### 1.3. Arena — sidebar (print de 18:12, `arena.ai`)

Sidebar escura, nesta ordem exata:

- Logo: ícone de colunas gregas + "Arena" em serifada. Ícone de
  recolher painel à direita. Círculo "+" no canto superior direito
  (parcialmente visível).
- "New Chat" (ícone de balão com +).
- "Leaderboard" (ícone de gráfico de barras).
- "Inbox" (ícone de sino).
- "Search" (ícone de lupa).
- "See more" (chevron para baixo, recolhido).
- Seção "OLDER": item com ícone do GitHub + "Create a website for a
  gaming platf…" (cortado) + menu "…".
- Cartão promocional com imagem do composer ("What would you like to
  do?" + campo de texto):
  - "Get More Done With Agents"
  - "Start evaluating agentic AI on Arena today. Learn more" ("Learn
    more" é link).
  - Botão branco "Try it now".
  - Botão "Hide this" (ícone de olho cortado).
- Cartão da conta: avatar + "g3stavo73@gmail.com" + chevrons para
  cima/baixo.
- Rodapé: "Terms of Use", "Privacy Policy", "Cookies".

## 2. As nossas telas hoje, exatamente como são

### 2.1. HacingHub — landing (print de 23:49, celular)

- Cabeçalho: logo HH + "HacingHub" + "Multi-model AI control room";
  botão de lua (tema), "Sign in", "Sign up" (verde-água).
- Navegação rolável: "Features | Compare models | Resources | Company |
  Pricin…" (cortado na borda).
- Eyebrow: "CONNECT · COMPARE · COORDINATE · COMPOSE".
- Hero: "Every model. Every provider. *Every agent.*" ("Every agent."
  em gradiente verde-azul).
- Subtexto: "One operating surface for independent conversations,
  side-by-side model evaluation, multi-agent orchestration, provider
  integrations and fully custom agent architectures."
- Card do composer com abas "Chat" (selecionada) / "Compare" /
  "Collaborate", placeholder "Ask anything — or send one prompt to many
  models at once…", botão "+", pílula "Choose a model" com bolinha verde,
  botão de microfone, botão redondo verde com seta para cima.
- Botões: "Open the control room →" (verde) e "Download apps" (branco).

### 2.2. HacingHub — Providers (print de 0:24, celular)

- Topo: hambúrguer, "H… > P…", lupa, selo âmbar "status unknown",
  bolinha de tema, "?", avatar.
- Eyebrow: "INFRASTRUCTURE · PROVIDERS".
- Título: "Provider and model registry".
- Descrição: "Providers supply models and inference. Register a provider,
  verify connectivity, discover models and control exactly which models
  are available to chats, comparisons and agents."
- Botão "+ Add provider" (roxo).
- Banner com borda âmbar: "**No HacingHub server connected.** Providers
  live on the server, so nothing here can be tested, discovered or
  registered until one is connected — and no provider below can be used
  yet. Connect a server from the home page, then come back here."
- "How connections work" (recolhível):
  - "1 · PROVIDER — The service — OpenAI, Anthropic, Ollama… — the API
    HacingHub talks to."
  - "2 · ACCOUNT CONNECTION — OAuth login — A linked account (e.g.
    Hugging Face) that authorizes access."
  - "3 · CREDENTIAL — API key or token — Encrypted at rest, never shown
    again. Inference needs one."

### 2.3. HacingHub — Settings (print de 0:23, celular)

- "Approvals — Tool runs waiting for your approval." (toggle ligado,
  roxo).
- "Activity — Confirmations such as saved settings and created items."
  (toggle ligado).
- "Notifications appear as pop-up toasts while you work. Turn a type off
  to hide those pop-ups; errors and approval notices still appear inline
  on the page where they happened."
- Card "Conecte seu servidor HacingHub": "Conversas, provedores, agentes
  e todo o resto vivem no servidor. Informe o endereço uma vez — ele fica
  salvo neste navegador."
  - "1 Endereço do servidor — A origem da sua API HacingHub; o app chama
    /api nela."
  - "2 Sessão social — Entre com Google, Microsoft ou GitHub primeiro,
    se ainda não entrou."
  - "3 Troca de sessão — Sua sessão social vira uma sessão HacingHub
    completa no servidor."
  - Campo "Endereço do servidor", placeholder
    "https://hub.exemplo.com".
  - Ajuda: "A origem da sua API HacingHub; o app chama /api nela. Se
    você ainda não tem um servidor em produção, rode a API localmente ou
    implante uma e volte aqui."
  - Botão roxo "Conectar servidor" (ícone de plugue).

## 3. O bug, exatamente como funciona

Erro: `Request failed with HTTP 404`, visto pelo Gustavo no app.

### 3.1. O mecanismo, passo a passo

1. O app web é estático, servido pelo GitHub Pages em
   `https://g3stavo73.github.io/HacingHub/app/`. Lá não existe API
   nenhuma — só arquivos.
2. Quando o app precisa falar com a API, ele calcula a base em
   `apps/web/src/api.ts`, função `resolveApiBase()` (linhas 29–37),
   nesta ordem:
   - endereço salvo no navegador (se o usuário conectou um servidor);
   - `VITE_HACINGHUB_API_URL` definida no build;
   - `''` — mesma origem.
3. O workflow `.github/workflows/pages.yml` **não define
   `VITE_HACINGHUB_API_URL`** (só `VITE_BASE` e
   `VITE_FIREBASE_API_KEY`). Sem servidor salvo, a base fica `''` e
   `apiUrl()` (`api.ts:73–76`) monta `/api<path>` na origem
   `g3stavo73.github.io`.
4. O navegador faz, por exemplo,
   `GET https://g3stavo73.github.io/HacingHub/api/providers`. O GitHub
   Pages responde **HTTP 404 com uma página HTML** ("Page not found ·
   GitHub Pages", 9.379 bytes — confirmado ao vivo).
5. O `request()` em `api.ts:113–121` monta a mensagem
   `` `Request failed with HTTP ${response.status}` ``. Como o corpo do
   404 é HTML, `response.json()` falha no `catch` e a mensagem genérica
   permanece — por isso o erro aparece sem detalhe nenhum.
6. O `ErrorBanner` (`apps/web/src/components/ui.tsx:135–136`) mostra
   `error.message` ao pé da letra, em banner vermelho.

### 3.2. Onde aparece (páginas que carregam sem guarda de servidor)

| Página | Carrega sem guarda | Chamada que dá 404 | Banner |
|---|---|---|---|
| Chat / Conversas (`MultiChat.tsx`) | `:114–116` | `GET /conversations` (`:82`) | `:402–404` |
| Arena (`Comparison.tsx`) | `:70–72` | `GET /comparisons?limit=50` (`:50`) | `:219–221` |
| Orchestration (`Orchestration.tsx`) | `:150–153` | `GET /orchestrations?limit=50` (`:130`) | `:313` |
| Agent Systems (`AgentSystems.tsx`) | `:44–46` | `GET /agent-systems` (`:35`) | `:120–122` |
| Terminal (`Terminal.tsx`) | `:84–86` | `GET /terminal/sessions` (`:63`) | `:178` |
| IDE (`IDE.tsx`) | `:127–129` | `GET /ide/tree` (`:118`) | `:202–204` |
| Usage (`Usage.tsx`) | `:56–58` | `GET /usage/summary`, `/usage/timeseries`, `/usage/records` (`:41–43`) | `:138–140` |
| Agent Tools (`Tools.tsx`) | `:250–252` e `:275–279` | `GET /tool-invocations`, `/approvals`, `/integrations`, `/integration-runs`, `/integrations/cli/discover` (`:238–260`) | `:708` |
| Editor de sistema (`AgentSystemEditor.tsx`) | `:172`, `:184` | `GET /agent-systems/:id` | `:449` |

Outros lugares com o mesmo erro:

- **Enviar mensagem no chat**: `MultiChat.tsx:310` mostra "Stream
  interrupted" com a mesma mensagem.
- **Conectar servidor com URL errada**: `ServerConnect.tsx:17–22`
  devolve `error.message` ao pé da letra para `ApiError` (o
  `POST /auth/firebase` contra a origem digitada dá 404).
- **Providers**: `Providers.tsx:453–457` dispara
  `GET /providers/oauth/capabilities` no mount sem guarda, mas o
  `.catch(() => setCapabilities(null))` engole — invisível na tela, mas
  gera um 404 em toda visita (só aparece na aba Network).

### 3.3. Por que NÃO aparece na Home / Settings / Providers

Dashboard (home), Settings e o carregamento de uso de Providers são
guardados por `serverConnected` / `hasServer()` / token
(`Dashboard.tsx:194`, `Settings.tsx:435–437`, `Providers.tsx:468`,
`Tools.tsx:278,305`, `Login.tsx:249`, `store.tsx:184,206,222,242`). Por
isso os prints do Gustavo (Providers + Settings, sem servidor) não
mostram banner — o 404 só aparece ao abrir o Chat ou uma página do menu
"More".

### 3.4. O que NÃO é o bug

- **Nenhuma rota falta na API.** As 6 suspeitas foram verificadas uma a
  uma e todas existem: `POST /providers/:id/test`
  (`routes/providers.ts:167`), `POST /terminal/sessions/:id/exec`
  (`terminal.ts:67`), `POST /integrations/:id/execute`
  (`integrations.ts:109`), `/auth/github/link`
  (`githubAuth.ts:135,150`), `/auth/huggingface/start`
  (`huggingFaceAuth.ts:140`), `/providers/oauth/huggingface/start`
  (`providerOAuth.ts:55`).
- **Nenhum asset estático falta.** O `site/app/index.html` referencia
  o CSS e o JS que existem em `site/app/assets/`; as refs da landing
  existem. (Detalhe: o hash do JS publicado difere do local porque o
  build do CI embute o `VITE_FIREBASE_API_KEY` real — não é problema.)
- **O selo "status unknown" no topo não é o erro.** É só
  `services === null` (`Layout.tsx:121–127`, `:154–165`) porque o
  `PlatformProvider` só busca quando há token (`store.tsx:431–467`).

### 3.5. Reprodução

1. Abrir `https://g3stavo73.github.io/HacingHub/app/` logado com o
   Google (sessão só-Firebase, sem servidor conectado).
2. Abrir o Chat (Conversas) ou qualquer página do "More" (Arena,
   Orchestration, Agent Systems, Terminal, IDE, Usage, Tools).
3. A página mostra o banner vermelho "Request failed with HTTP 404".
   Na aba Network: `GET https://g3stavo73.github.io/api/conversations`
   → 404, corpo HTML do GitHub Pages.

### 3.6. O fix exato

Guardar os carregamentos sem guarda igual às páginas que já são
guardadas — mostrar o estado "sem servidor" em vez de chamar a API:

- Em cada um de `MultiChat.tsx:114–116`, `Comparison.tsx:70–72`,
  `Orchestration.tsx:150–153`, `AgentSystems.tsx:44–46`,
  `Terminal.tsx:84–86`, `IDE.tsx:127–129`, `Usage.tsx:56–58`,
  `Tools.tsx:250–252` e `:275–279`, e `AgentSystemEditor.tsx` (load
  inicial): envolver o load com `if (!serverConnected) return;` usando
  `useAuth().serverConnected` (ou `hasServer()` de `api.ts`, como
  `Tools.tsx` já faz em `:278`/`:305`). Exemplo em
  `MultiChat.tsx:114–116`:
  `useEffect(() => { if (!serverConnected) return; void refreshList(); }, [refreshList, serverConnected]);`
  + estado vazio de "sem servidor" no lugar do banner de erro.
- Endurecer `Providers.tsx:453–457` com a mesma guarda (hoje dispara um
  404 silencioso a cada visita).
- Opcional, complementar: em `apps/web/src/api.ts`, no `request()`,
  falhar cedo com mensagem amigável quando `!hasServer()` em build
  standalone — isso só muda a mensagem; a guarda por página é o fix real.
- Longo prazo (fora deste bugfix): publicar uma API HacingHub e definir
  `VITE_HACINGHUB_API_URL` no `pages.yml`, ou estender o modo demo do
  Dashboard para as demais páginas.

## 4. O que entra na 0.6.5 (do exato para o nosso)

### 4.1. Telas — do OpenHands para o HacingHub

- Menu de download igual ao "Get OpenHands": "Try it now" (HacingHub
  Cloud, no navegador), npm, npx, Docker, "All setup options". O menu da
  0.6.0 já existe; aqui ele cresce para esse formato.
- Hero e seções no tom do OpenHands ("Your agents. Your models. Your
  runtime.", automações, integrações via MCP), sem copiar marca, logo ou
  layout exato.
- Templates de automação ("Build it once. Let agents keep it running."):
  entram os templates visíveis + disparo manual; o disparo automático por
  evento externo fica documentado como próximo passo.

### 4.2. Chat e interface — da Arena para o HacingHub

- Sidebar exatamente na ordem da Arena: New Chat, Leaderboard, Inbox,
  Search, "See more"; conversas recentes em cima, OLDER embaixo; card
  promocional com "Try it now" e "Hide this" (salvo); conta embaixo com
  avatar + e-mail.
- Com os nossos recursos: seletor de modelo real, Mode picker (Chat /
  Compare / Collaborate), menu "More", estado "sem servidor".

### 4.3. Experiência do agente — do OpenHands Cloud para o HacingHub

- Blocos "Pensando" com o raciocínio real do modelo dentro da conversa.
- Comandos de terminal + saída inline no chat.
- Painel "Arquivos" ao lado da conversa, no workspace do projeto.
- Botão VSCode, alternância Rico/Simples, workspace por projeto
  (`/workspace/project/<nome>`).

### 4.4. Fim do "HacingHub server" — servidor automático

- O card "Conecte seu servidor HacingHub" da Settings (seção 2.3) some da
  frente do usuário. O campo de endereço vira "Avançado", escondido.
- O app resolve sozinho, nesta ordem: endereço salvo → origem do build →
  modo demo. Na Web, sem servidor, o demo funciona (0.6.0). No desktop,
  o app acompanha o servidor local. A CLI é cliente da API, nunca algo
  de que o Cloud dependa.
- Limite honesto: continua não existindo API pública hospedada. Provedores,
  agentes e terminal de verdade continuam precisando de um servidor
  HacingHub alcançável — escrito na tela, sem rodeio.

### 4.5. Terminal e IDE integrados à conversa e ao repositório

- Uma conversa pode ter um repositório específico. Terminal e IDE operam
  no workspace daquele repositório e o chat mostra o contexto do repo
  (nome, branch).
- Mesmas proteções: workspace por usuário, aprovação para o agente
  escrever (via `file_write`), terminal com aprovação e limites.
- Sem repo ligado: workspace padrão da conversa, como hoje.

### 4.6. Bugs e versão

- Fix do 404 (seção 3.6) + caça a bugs no app e nos scripts de backend
  (`scripts/`, `services/`), com teste para cada comportamento de API
  corrigido.
- Bump 0.6.0 → 0.6.5 em todos os lugares (package.json + lock,
  `platform.ts` VERSION, CLI, Python worker, PHP gateway, policy engine
  .NET, README, landing, CHANGELOG) + rascunho em
  `docs/release-notes-0.6.5.md`. Tag e release depois, no navegador.
- Prints novos da plataforma só depois do deploy.

## 5. Ordem de trabalho

1. Documentação (este arquivo + docs de comportamento novas/atualizadas).
2. Scripts e implementação.
3. Caça a bugs e correções, incluindo o 404.
4. Verificação: `typecheck`, `build:pages`, `npm test` (205 testes na
   0.6.0 — tem que continuar tudo verde e crescer), `assemble-pages`.
5. Push pelo navegador, CI/Pages verdes, QA visual ao vivo, release 0.6.5.

## 6. O que NÃO entra nesta versão

- API pública hospedada do HacingHub (não existe; nada aqui inventa uma).
- Chave privada do GitHub App (pendente desde a 0.3.0 — precisa do Gustavo).
- Rotação da chave do Firebase + purga do commit `cd9ad73` (proposta
  aguardando confirmação do Gustavo).
- Disparo automático de automações por evento externo.
- Sincronização/backup dos stores de contexto (arquivos locais; o backup é
  copiar o diretório de dados).

## 7. Decisões e interpretações

- **1 milhão = tokens estimados** (caracteres / 4), decidido na 0.6.0 e
  documentado como estimativa, nunca contagem exata de tokenizer.
- **Tema claro = interface branca, letras pretas** (o "interface preta"
  da mensagem original foi lido como typo); escuro = interface preta,
  letras brancas.
- **"Servidor automático"** = o app resolve sozinho (demo → endereço salvo
  → origem do build), nunca um backend hospedado inventado.
- **Inspiração ≠ cópia**: OpenHands e Arena são moldes de experiência;
  marca, logo, layout exato e interface completa deles não entram.

## 8. Verificação (antes de declarar pronto)

- `npm run typecheck -w @hacinghub/web` → exit 0.
- `npm run build:pages -w @hacinghub/web` → exit 0.
- `npm test` na raiz → todos passando (205 na 0.6.0 + novos testes).
- `node scripts/assemble-pages.mjs` → exit 0; `site/index.html` com
  "Release 0.6.5".
- QA visual ao vivo no site publicado (landing, login, menu More, demo).
