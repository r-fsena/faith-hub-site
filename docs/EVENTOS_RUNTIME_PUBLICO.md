# Páginas públicas de Eventos — runtime e validação

Implementação local. Este documento não registra implantação, configuração de DNS, migração ou ativação de flags em produção.

## Rotas e identidade

- `/e/{igreja}/{evento}` renderiza somente a identidade/conteúdo publicado da igreja e o fluxo de ingresso, sem cabeçalho, contratação ou WhatsApp comercial da plataforma.
- O conteúdo vem de `GET /public/events/{igreja}/{evento}`. Publicação e atualização não exigem reconstruir o site.
- A conta do comprador usa o mesmo Cognito configurado em `publicAuth.ts`; login, cadastro, confirmação de e-mail e recuperação de senha não chamam `/members/self-register`, propostas SaaS ou provisionamento.
- A criação de conta solicita nome, e-mail e celular obrigatório conforme o schema do pool atual. O celular brasileiro com DDD é convertido para `+55`; números internacionais devem incluir `+` e código do país. O atributo `phone_number` é validado e enviado somente no cadastro, sem incluir um novo campo no checkout. A confirmação continua por e-mail, sem promessa de envio de SMS. A instrução de senha corresponde à política inspecionada: mínimo de oito caracteres, maiúsculas, minúsculas, número e símbolo.
- Ofertas públicas podem ser consultadas antes do login. A compra exige identidade com e-mail verificado. Os participantes de uma caravana não precisam criar conta.
- Compras e ingressos usam `Authorization` e escopo explícito de organização. Códigos de transferência são privados, informados em campo autenticado; não entram no link público ou em metadados.
- Página despublicada preserva o acesso de compradores via `GET /public/events/{igreja}/{evento}/purchase-context`, autorizado pelo servidor apenas para quem possui pedido/ingresso correspondente. Desligar novas vendas não apaga compras.

## Renderização e compartilhamento

O build gera `dist/event-template.html` e preserva `dist-ssr/entry-server.js`. A função `renderEventDocument` consulta exclusivamente a API pública, filtra campos por allowlist e produz HTML, título, descrição, imagem e Open Graph por evento. Nunca consulta pedidos ou contas durante SSR. O JSON de bootstrap é escapado e contém somente os campos públicos permitidos.

`event-server.mjs` implementa o host HTTP: `/e/*` recebe SSR; arquivos compilados de `/assets/*` recebem cache imutável; páginas dinâmicas recebem `no-store`. Só aceita GET/HEAD. A origem canônica é configuração confiável, não o cabeçalho `Host` fornecido pelo visitante.

O arquivo `event-runtime.config.json` descreve build, artefatos, variáveis e rota necessários à publicação. O host independente precisa das dependências de produção instaladas com o lockfile (`npm ci --omit=dev` no pacote final). O adaptador Amplify descrito abaixo incorpora essas dependências no bundle e dispensa instalação no runtime. A versão de Node deve ser compatível com os gates do projeto.

Exemplo local, usando uma API **isolada**:

```bash
npm ci
npm run typecheck
npm run build
EVENTS_API_URL=http://127.0.0.1:4400 EVENT_SITE_ORIGIN=http://127.0.0.1:5188 npm run serve:events
```

Em uma publicação futura, a origem da API usada no build (`VITE_EVENTS_API_URL`, ou `VITE_API_URL`) e `EVENTS_API_URL` do runtime devem apontar para a mesma versão/ambiente aprovado. Configurar `EVENT_SITE_ORIGIN` com o domínio HTTPS público. O endpoint da API precisa aceitar o domínio do site em sua política CORS, incluindo `Authorization` e `x-organization-id`.

O `amplify.yml` revisado prepara um pacote híbrido em `.amplify-hosting`. A configuração real do app ainda precisa ser migrada conforme o roteiro abaixo; o arquivo local não comprova publicação. A regra SPA de `public/_redirects` permite abrir a tela no navegador, mas **não substitui SSR para robôs de compartilhamento**. Publicar somente `dist` não conclui esse roteamento nem comprova Open Graph por evento. A infraestrutura e a regra de borda precisam constar de manifesto, autorização e reversão específicos no fluxo formal do projeto.

## Pacote para Amplify Hosting Compute

`scripts/build-event-hosting.mjs` implementa um adaptador para a [deployment specification oficial](https://docs.aws.amazon.com/amplify/hosting/userguide/ssr-deployment-specification.html). O build mantém o site em Vite/React e gera:

```text
.amplify-hosting/
  deploy-manifest.json          # /e/* Compute; /assets/* Static; /* Static
  static/                      # páginas e assets atuais, preservados
  compute/default/
    server.mjs                 # Node 22, porta 3000, interface 0.0.0.0
    event-server.mjs
    runtime-config.json        # somente duas origens públicas
    package.json
    dist/event-template.html
    dist-ssr/entry-server.js    # renderer e dependências incorporados
```

O diretório computacional é autocontido e limitado a 220 MB. Não copia `.env`, credenciais, `node_modules` inteiro nem arquivos do backend. O template bruto e `_redirects` ficam fora da área estática publicada. Não há instalação de dependências no processo de atendimento HTTP. O pacote registra explicitamente as origens públicas para não depender da propagação das variáveis do build ao runtime; a AWS [explica essa distinção](https://docs.aws.amazon.com/amplify/hosting/userguide/ssr-environment-variables.html).

Exemplo de preparação da release aprovada, após os guards e `npm ci`, em Node 22:

```bash
VITE_EVENTS_API_URL=https://usl72lj2m5.execute-api.us-east-2.amazonaws.com \
EVENTS_API_URL=https://usl72lj2m5.execute-api.us-east-2.amazonaws.com \
EVENT_SITE_ORIGIN=https://faithhubs.com npm run build:hosting
node --test tests/event-ssr.test.cjs tests/event-presentation.test.cjs tests/event-hosting.test.cjs
```

As três variáveis precisam ser declaradas na configuração revisada da branch antes do job. O adaptador recusa origem ausente, credenciais em URL, protocolos inseguros e divergência entre API do cliente e do SSR. A referência acima é a API que contém `communityApi`; o fallback legado do cliente não é uma indicação de destino de release.

### Mudança operacional, impacto e reversão

1. Registrar no manifesto da release o SHA do site, job anterior aprovado, plataforma, `buildSpec`, 35 regras, variáveis, papel IAM e domínios atuais. Usar a leitura atual do app, sem assumir que o baseline histórico ainda corresponde à produção. Manter autobuild, autobranches e previews desligados.
2. Configurar o mesmo app `dcd98qkjlz7f5` como `WEB_COMPUTE`, conforme a [migração documentada](https://docs.aws.amazon.com/amplify/hosting/userguide/redeploy-ssg-to-ssr.html). O app precisa de **service role SSR para logs no CloudWatch**. A **SSR Compute role**, usada para acessar outros serviços AWS pelo código, é distinta e não é necessária neste renderer, que apenas consulta a API pública HTTPS. Conferir escopo e confiança antes de reutilizar/criar um papel. [Papéis IAM oficiais](https://docs.aws.amazon.com/amplify/hosting/userguide/add-IAM-roles.html).
3. Conferir o override de `buildSpec` salvo no app: ele deve corresponder ao `amplify.yml` revisado, incluindo guards e artefato `.amplify-hosting`. Atualizar somente o arquivo no Git não substitui uma configuração explícita mais antiga do app. Publicar a versão pelo fluxo formal; publicar código não libera flags.
4. Manter as 34 regras explícitas de marketing byte a byte. Na 35ª regra, excluir `/e` e `/e/*` do fallback de SPA. As regras do app são processadas **antes** das rotas do manifest; sem essa exclusão a LP vira `/index.html` antes de chegar ao SSR. `prepare-event-hosting-rules.mjs` produz proposta e cópia de reversão, sem chamadas AWS. Recusa quantidade/layout inesperados:

```bash
node scripts/prepare-event-hosting-rules.mjs regras-atuais.json proposta-regras-eventos.json
```

5. Enquanto o pacote computacional não estiver publicado com sucesso, conservar o fallback anterior e as novas páginas/vendas desligadas. Após o sucesso, aplicar a exclusão de `/e/*` registrada e verificar HTTP real com JavaScript desativado: título/OG/canonical por evento, atualização após publicar nova revisão sem build, 404 sem conteúdo antigo, assets, páginas de marketing, login e CORS. O parâmetro de convite não entra no canonical nem nos metadados. Nenhum pedido privado é consultado durante SSR.
6. Em falha, desligar a exposição de páginas/vendas afetadas conforme autorização, restaurar as regras anteriores e a versão anterior aprovada do site pelo fluxo de release. Restaurar também `buildSpec`/variáveis/plataforma da baseline quando necessário para a volta ao pacote estático; conferir o resultado técnico, os domínios e o marketing. Não reverter banco ou apagar pedidos para reverter o frontend. Não remover um papel IAM se outro recurso depender dele.

Impactos novos: execuções SSR e logs no CloudWatch, latência da consulta pública e manutenção da configuração de hosting. `/e/*` usa `no-store`; erros da API retornam página indisponível e não preservam metadados antigos. Assets e páginas institucionais continuam estáticos. O roteiro não cria infraestrutura, não confirma IAM nem registra deploy realizado.

## Validação isolada

```bash
npm run typecheck
npm run build
npm run test:events
node --test tests/event-presentation.test.cjs
node --test tests/buyer-phone.test.cjs
node tests/event-hero-carousel.browser.cjs
node tests/event-caravans-individual.browser.cjs
```

Os testes SSR exercitam a função de renderização e o host HTTP real contra uma API local sintética, incluindo metadados específicos, bloqueio de campos privados, escape de HTML, despublicação, falha da API e métodos HTTP. O teste de navegador usa componentes reais com Cognito/API isolados: caravana com N participantes, comprador distinto, repetição idempotente após resposta interrompida, Pix pendente sem QR de ingresso, confirmação com N QRs, solicitação de cancelamento por item, viewport móvel e recuperação após despublicação. Não cria contas, cobra ou envia mensagens em serviços reais.

Capturas locais de verificação: `/tmp/faith-hubs-event-checkout-mobile.png` e `/tmp/faith-hubs-event-recovery-mobile.png`. São evidências sintéticas, não telas ou dados de produção.

Atualização local de 16/12/2026: o carrossel aceita até oito imagens, com navegação manual, teclado, toque e movimento reduzido. A primeira capa editada orienta SSR e Open Graph. `events.hero_carousel` desligada mantém apenas a primeira imagem, sem descartar a sequência salva. Vídeo na capa permanece fora desta entrega.

A jornada de adesão com pagamentos individuais foi implementada atrás de `events.caravan_individual_signup`. A criação usa “Organizar caravana”; o acompanhamento fica em “Minhas compras → Minhas caravanas”. O convite não reserva vagas nem concede desconto; cada participante compra seu ingresso. O responsável recebe totais e apenas os nomes autorizados, sem contatos, valores individuais ou QRs. Revogar convite não cancela ingressos existentes. Os testes usam identidades isoladas e dados fictícios.

Rascunhos do checkout são recuperados automaticamente neste navegador por organização, evento e comprador. Não armazenam cartão, Pix ou dados da cobrança. Datas de realização preservam o dia escolhido no Studio, inclusive quando a API serializa meia-noite como ISO; expiração de reserva e validade de convite continuam sendo instantes com horário.

## Limites de liberação

- As flags, direitos comerciais, estado do evento, validade, vagas e recebedor continuam sendo decisões do servidor; a interface não habilita uma venda negada.
- A disponibilidade de Pix depende da configuração de recebimento centralizado da plataforma e da política financeira/repasse homologada. A igreja é a organizadora; o Faith Hubs intermedeia o recebimento. A interface não inventa cobrança nem QR. Cartão não é oferecido.
- Solicitar cancelamento por participante não representa estorno concluído. A confirmação financeira deve seguir o processamento homologado.
- Compra centralizada e adesão com pagamento individual são modalidades distintas; sua liberação depende das flags e da elegibilidade do evento. Código e simulação local não comprovam implantação ou ativação em produção.
