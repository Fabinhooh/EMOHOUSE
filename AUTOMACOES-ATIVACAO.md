# Automações do EMOHOUSE — ativação no Supabase (passo a passo)

Este guia liga o servidor das Automações no seu projeto Supabase gratuito.
São 4 passos no painel, nesta ordem:

1. Criar as tabelas (rodar um SQL).
2. Publicar a Edge Function `emohouse-automacoes` pelo GitHub (o "cofre"
   que guarda os endereços dos webhooks e aperta o botão por você).
3. Criar o segredo do relógio (`EMOHOUSE_CRON_SECRET`).
4. Agendar o relógio (cron de 1 em 1 minuto) que acorda as rotinas.

Depois é só testar no app (passo 5). Não precisa de cartão nem de plano pago.

> **Regra de ouro:** nenhum segredo vai para o chat, para o GitHub ou para
> print de tela. O endereço do webhook do SEQUEmatic só é colado no campo do
> próprio app EMOHOUSE. O segredo do relógio só é colado no painel do
> Supabase (em dois lugares, explicados abaixo). Você nunca precisa me mandar
> senha, chave `service_role` ou endereço de webhook.

Arquivos usados:

- `schema-supabase-automacoes.sql` — as tabelas (passo 1).
- `supabase/functions/emohouse-automacoes/index.ts` — a função (passo 2).

---

## Passo 1 — Criar as tabelas

1. Abra o painel do Supabase e entre no projeto do EMOHOUSE (o mesmo das
   outras áreas).
2. No menu da esquerda, clique em **SQL Editor**.
3. Clique em **New query** (nova consulta).
4. Abra o arquivo `schema-supabase-automacoes.sql`, copie **tudo** e cole na
   área do editor.
5. Clique em **Run** (ou Ctrl+Enter).
6. O resultado esperado é **Success. No rows returned** (sucesso, sem linhas).

Conferência rápida: no menu **Table Editor** devem aparecer 9 tabelas novas
começando com `automation_`: `automation_rooms`, `automation_devices`,
`automation_device_rooms`, `automation_commands`,
`automation_command_secrets`, `automation_scenes`,
`automation_scene_steps`, `automation_routines` e `automation_history`.

Pode rodar esse SQL de novo sem medo se precisar: ele não apaga dados, só
cria o que estiver faltando e reaplica as permissões.

> A tabela `automation_command_secrets` é onde moram os endereços dos
> webhooks. Ela foi criada **sem nenhuma permissão de leitura pelo
> navegador** — nem você logado no app consegue lê-la. Só a Edge Function do
> passo 2, rodando no servidor, acessa essa tabela. É de propósito.

## Passo 2 — Publicar a Edge Function pelo GitHub (automático)

O código da função já mora no repositório do EMOHOUSE, em
`supabase/functions/emohouse-automacoes/index.ts`, e uma automação do GitHub
publica ele no Supabase sozinha. Você não copia nem cola código nenhum —
só faz isto, uma vez:

0. Crie o arquivo da automação no GitHub (só o dono do repositório pode
   criar esse tipo de arquivo; ele é pequeno, menos de 1 KB, colar não
   trava): no repositório `Fabinhooh/EMOHOUSE` → **Add file** →
   **Create new file** → no nome, escreva exatamente
   `.github/workflows/deploy-automacoes.yml` (as pastas se criam sozinhas
   ao digitar as barras) → cole o conteúdo abaixo → **Commit changes**.

   ```yaml
   name: Deploy Automações (Edge Function)

   # Publica a Edge Function emohouse-automacoes no Supabase.
   # Roda manualmente (botão Run workflow) ou quando o código da função muda na main.
   # O token de acesso fica nos segredos do repositório (SUPABASE_ACCESS_TOKEN),
   # nunca neste arquivo.

   on:
     workflow_dispatch:
     push:
       branches: [main]
       paths:
         - "supabase/functions/**"
         - "supabase/config.toml"
         - ".github/workflows/deploy-automacoes.yml"

   jobs:
     deploy:
       runs-on: ubuntu-latest
       steps:
         - name: Baixar o repositório
           uses: actions/checkout@v4

         - name: Instalar a ferramenta do Supabase
           uses: supabase/setup-cli@v1
           with:
             version: latest

         - name: Publicar a função emohouse-automacoes
           env:
             SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
           run: supabase functions deploy emohouse-automacoes --project-ref edjbkmygbmwgpzegwdvl --no-verify-jwt
   ```

1. Gere o token de acesso no Supabase: clique no seu avatar (canto do
   painel) → **Account** → **Access Tokens** → **Generate new token**.
   Dê um nome tipo `github-emohouse` e copie o token gerado.
   **Não mande esse token no chat** — ele só vai no passo seguinte.
2. Cole o token nos segredos do GitHub: abra o repositório
   `Fabinhooh/EMOHOUSE` → **Settings** → **Secrets and variables** →
   **Actions** → **New repository secret**. Preencha:
   - **Name:** `SUPABASE_ACCESS_TOKEN`
   - **Secret:** cole o token do passo anterior.
   Salve.
3. Rode a publicação: no repositório, aba **Actions** →
   **Deploy Automações (Edge Function)** → **Run workflow** → confirme.
4. Espere terminar: o resultado esperado é o job **verde, com sucesso**.
   Depois, em **Edge Functions** no painel do Supabase, a função
   `emohouse-automacoes` aparece publicada.

Daí em diante, toda vez que o código da função mudar na `main`, ela se
republica sozinha. Se um dia o token vencer ou for revogado, gere outro e
troque o segredo no GitHub do mesmo jeito.

### Por que o Verify JWT fica desligado? Não fica aberto?

Não fica. A publicação já sobe com `--no-verify-jwt` e o
`supabase/config.toml` mantém `verify_jwt = false` para os próximos
deploys. É o seguinte: essa verificação da plataforma só sabe conferir
"login de usuário". Mas quem chama a função de madrugada é o relógio
(cron), que não tem login de ninguém — com a verificação ligada, o
relógio seria barrado na porta e nenhuma rotina rodaria.

Por isso a função faz a conferência **por conta própria**, ação por ação:

- Executar comando, testar, salvar ou apagar endereço: a função exige o
  login válido de um membro da casa (o mesmo login do EMOHOUSE) e confere
  no banco se a pessoa é da casa dona daquele comando. Sem login, recusa.
- Rodar as rotinas vencidas (`run_due`): a função exige o segredo próprio
  do relógio (passo 3), comparado de forma segura. Sem o segredo certo,
  recusa.

Ou seja: desligar o Verify JWT só tira a porteira genérica da plataforma;
quem manda é a conferência específica de cada ação, dentro do código.

Você não precisa criar nenhuma variável `SUPABASE_URL`,
`SUPABASE_ANON_KEY` ou `SUPABASE_SERVICE_ROLE_KEY`: o Supabase já entrega
essas três automaticamente para a função. Não cole a `service_role` em
lugar nenhum.

### Alternativas (só se o GitHub não estiver disponível)

- **Colar no editor:** Edge Functions → Deploy a new function → Via
  Editor → nome `emohouse-automacoes` → colar o `index.ts` inteiro →
  Verify JWT desligado → Deploy. (O arquivo tem ~51 KB; em alguns
  aparelhos colar trava o painel — por isso o caminho principal é o
  GitHub.)
- **Linha de comando:** com a ferramenta do Supabase instalada e login
  feito, na pasta do repositório:
  `supabase functions deploy emohouse-automacoes --project-ref edjbkmygbmwgpzegwdvl --no-verify-jwt`

## Passo 3 — Criar o segredo do relógio

Este segredo é uma senha longa que só o relógio e a função conhecem. É ele
que prova "quem está chamando é o cron do EMOHOUSE", e não um estranho.

1. Gere uma senha longa e aleatória no seu gerenciador de senhas (40
   caracteres ou mais, letras e números). Guarde no gerenciador com um nome
   tipo "EMOHOUSE cron secret". Não invente uma senha fácil e não reuse
   senha de outro lugar.
2. No painel do Supabase, entre em **Edge Functions** e procure **Secrets**
   (segredos das funções; em algumas versões fica em
   **Project Settings → Edge Functions → Secrets**).
3. Clique em **Add new secret** e preencha:
   - **Name:** `EMOHOUSE_CRON_SECRET`
   - **Value:** cole a senha gerada.
4. Salve.

O valor não aparece de novo depois de salvo — é assim mesmo. Se um dia
precisar trocar, gere outra senha e atualize nos **dois** lugares: aqui e no
cabeçalho do cron (passo 4).

## Passo 4 — Agendar o relógio (cron de 1 em 1 minuto)

O relógio chama a função a cada minuto perguntando "tem rotina vencida?".
Se não tiver, a função responde rapidinho e nada acontece.

1. No painel, procure **Integrations → Cron**. Se não achar, use a busca do
   painel e digite "Cron" (em painéis mais antigos fica em
   **Database → Cron Jobs**).
2. Clique em **Create job** (criar tarefa).
3. Preencha:
   - **Name:** `emohouse-automacoes-1min`
   - **Schedule:** a cada 1 minuto. Se o painel pedir a expressão cron,
     escreva: `* * * * *`
   - **Type:** **HTTP request** (requisição HTTP).
   - **Method:** `POST`
   - **URL:** o endereço da função, no formato
     `https://SEU-PROJETO.supabase.co/functions/v1/emohouse-automacoes`
     (troque `SEU-PROJETO` pela referência do seu projeto — ela aparece no
     endereço do painel quando você está dentro do projeto, e também na tela
     da função em **Edge Functions**, que mostra a URL dela pronta para
     copiar).
   - **Headers** (cabeçalhos), dois:
     - `Content-Type` → `application/json`
     - `x-emohouse-cron-secret` → cole a **mesma senha** do passo 3.
   - **Body** (corpo): `{"action":"run_due"}`
   - **Timeout**, se houver o campo: o maior que o painel deixar
     (por exemplo 60 ou 120 segundos), para cenas com vários comandos
     caberem.
4. Salve e confirme que a tarefa ficou **ativa**.

> O cabeçalho com o segredo fica guardado na configuração dessa tarefa, que
> só quem administra o projeto no painel consegue ver. Mesmo assim, não
> tire print dessa tela para compartilhar.

### Alternativa por SQL (só se o painel não tiver o tipo HTTP request)

Se o seu painel só oferecer tarefa do tipo SQL, dá para fazer o mesmo com
`pg_cron` + `pg_net`, guardando o segredo no Vault do Supabase em vez de
escrevê-lo na tarefa. Resumo do caminho:

1. Em **Database → Extensions**, ative `pg_cron` e `pg_net` (se ainda não
   estiverem ativas).
2. No **SQL Editor**, guarde o segredo no Vault (cole a senha no lugar
   indicado, rode, e depois apague a consulta do editor):

   ```sql
   select vault.create_secret('COLE-A-SENHA-DO-PASSO-3-AQUI', 'EMOHOUSE_CRON_SECRET');
   ```

3. Ainda no SQL Editor, crie a tarefa (troque `SEU-PROJETO`):

   ```sql
   select cron.schedule(
     'emohouse-automacoes-1min',
     '* * * * *',
     $$
     select net.http_post(
       url := 'https://SEU-PROJETO.supabase.co/functions/v1/emohouse-automacoes',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'x-emohouse-cron-secret',
           (select decrypted_secret from vault.decrypted_secrets
             where name = 'EMOHOUSE_CRON_SECRET')
       ),
       body := '{"action":"run_due"}'::jsonb,
       timeout_milliseconds := 120000
     );
     $$
   );
   ```

   Para desfazer um dia: `select cron.unschedule('emohouse-automacoes-1min');`

Use **um** dos dois caminhos (painel HTTP **ou** SQL), nunca os dois ao
mesmo tempo, senão o relógio chama em dobro. (Mesmo em dobro a função se
protege para não executar a mesma rotina duas vezes, mas não precisa.)

## Passo 5 — Conferir e testar

### Conferência no painel

- [ ] **Table Editor:** as 9 tabelas `automation_*` existem.
- [ ] **Edge Functions:** `emohouse-automacoes` publicada, Verify JWT
      desligado.
- [ ] **Secrets:** existe `EMOHOUSE_CRON_SECRET` (só o nome aparece).
- [ ] **Cron:** tarefa `emohouse-automacoes-1min` ativa; depois de 2 ou 3
      minutos, o histórico de execuções dela mostra chamadas sem erro.

### Teste no app

1. Entre no EMOHOUSE e abra **Automações**.
2. Crie um cômodo (ex.: Cozinha/Sala) e um dispositivo (ex.: Ar da
   cozinha/sala).
3. Crie o comando **Ligar**, método **GET**, e cole o endereço do webhook do
   SEQUEmatic **só no campo do app**. Esse endereço vai direto para a tabela
   cofre no servidor e **não volta para a tela depois de salvo** — se um dia
   abrir o comando para editar e o campo estiver vazio, é normal: é a
   proteção funcionando. Para trocar o endereço, cole o novo por cima.
4. Use **Testar** antes de salvar: o ar deve apitar/ligar. Depois salve.
5. Execute **Ligar** e **Desligar** pela tela e confira no aparelho.
6. Abra o **histórico**: deve mostrar quem executou, quando, e se deu certo
   (ex.: "HTTP 200"). O endereço do webhook não aparece no histórico.
7. Teste de rotina: crie uma rotina única para daqui a 3 minutos executando
   um comando, espere passar o horário e confira o histórico — a origem deve
   ser "rotina" e o autor, "Rotina: nome dela". Depois apague ou desligue a
   rotina de teste.

Se o teste do passo 4 falhar, veja "Problemas comuns" abaixo antes de mexer
em qualquer segredo.

## Fase 4 — Clima, sensor Tuya via SEQUEmatic e clima no Hub (Hub 3.28)

### 1. Rodar o SQL da fase 4 (uma vez)

1. No Supabase, abra **SQL Editor → New query**.
2. Cole o conteúdo de `schema-supabase-automacoes-fase4.sql` (repositório
   EMOHOUSE) e toque em **Run**. Ele é idempotente: rodar de novo não
   apaga nada.
3. No EMOHOUSE, abra **Automações** e toque em **Verificar de novo** no
   aviso, se ele estiver na tela.

Sem esse SQL, as fases 1–3 continuam; o clima pode ficar configurado
neste aparelho, mas gatilho de clima/sensor não avalia no servidor e o
sensor não consegue enviar leitura.

### 2. Configurar o clima da casa

Em **Automações → engrenagem → Clima**:

- Padrão: **Palhoça/SC** com **Open-Meteo**, sem chave.
- **wttr.in** também não pede chave.
- **OpenWeather** e **WeatherAPI** usam a sua chave: cole no campo e
  salve; ela fica só no cofre do servidor e nunca volta para a tela.
- **Site personalizado**: nome + endereço HTTPS (segredo, só no cofre)
  + caminhos JSON de cada medida (ex.: `current.temp`,
  `hourly.0.prob`). Previsão por hora/dia é opcional: aponte para uma
  lista de objetos com chaves conhecidas (`time`, `temperatura`,
  `umidade`, `chuva_probabilidade`, `date`, `min`, `max`...).
- Cidade por busca ou nome + latitude/longitude manuais.
- **Atualizar leitura agora** mostra última leitura, fonte, hora e a
  previsão das próximas horas/dias. O servidor guarda cache de
  12 minutos para não estourar o plano gratuito.
- O **WeatherKit** (Clima da Apple) é o preferido, mas sem conta paga
  de desenvolvedor Apple não há acesso direto; fica como possibilidade
  futura, sem promessa.

### 3. Gatilho de clima

Em **Automações → Rotinas → + Rotina → Gatilho de clima**: escolha a
medida (temperatura, umidade, chuva em mm ou probabilidade), acima/
abaixo de um valor, folga para rearmar, intervalo mínimo entre
disparos, confirmação em leituras seguidas e janela opcional de
horário/dias. O servidor avalia a cada minuto (com o cache de clima)
e registra no histórico o gatilho, a cidade, o provedor e o valor.

### 4. Sensor Tuya via SEQUEmatic (caminho de hoje)

> Nesta fase o sensor entra **só pelo SEQUEmatic**. API Tuya/Smart
> Life, Alexa e Home Assistant **não** foram implementados; cada um só
> entra se o Fábio pedir explicitamente.

1. Em **Automações → Dispositivos**, cadastre (ou edite) o sensor com
   papel **Exibidor** (ou **Ambos**) e marque **Temperatura** e/ou
   **Umidade**.
2. Em **engrenagem → Sensores**, toque em **Gerar chave do sensor**.
   A chave aparece **uma única vez**: copie e não tire print com ela
   visível. O servidor guarda só a impressão digital; se perder ou
   vazar, gere outra (a anterior para de funcionar na hora).
3. No **SEQUEmatic**, confirme que a conta **Smart Life/Tuya** está
   vinculada (Linked Services) e o sensor aparece.
4. Crie uma **sequência periódica** (por exemplo, a cada 5 minutos).
5. Adicione a condição **Tuya Smart Life device status** do sensor
   (propriedade de temperatura/umidade), do jeito que a sua tela
   permitir.
6. Adicione a ação **Custom webhook call**:
   - Método **POST**, conteúdo **JSON**;
   - Endereço: o mostrado na tela da chave
     (`.../functions/v1/emohouse-automacoes`);
   - Cabeçalho (header): `x-emohouse-sensor-token` com a chave gerada;
   - Corpo JSON (troque os valores pela leitura real):

   ```json
   {
     "action": "sensor_ingest",
     "device_id": "ID_DO_DISPOSITIVO_MOSTRADO_NA_TELA",
     "readings": { "temperatura": 24.5, "umidade": 60 }
   }
   ```

   Se a sua tela do SEQUEmatic expuser a temperatura numa variável ou
   parâmetro, use-a no lugar do número (variáveis entre colchetes,
   ex.: `[minha_temperatura]`; parâmetros de sequência entre chaves,
   ex.: `{current_temp}` — confirme a sintaxe na sua conta).
   Sensor que reporta em décimos (245 = 24,5 °C): acrescente
   `"escala_temperatura": 10` ao corpo.
7. **Limitação honesta:** não foi confirmado que o SEQUEmatic entregue
   o número exato da temperatura ao webhook em todas as contas; a
   condição de status nem sempre expõe o valor. Se a sua tela só
   permitir condição por limiar/faixa, crie sequências por faixa
   (ex.: acima de 25, abaixo de 23) chamando a ingestão com o valor do
   limiar — o exibidor mostra o último limiar reportado, não
   necessariamente a temperatura exata. Valor exato e contínuo via
   API Smart Life/Tuya fica para o futuro, só se o Fábio pedir.
8. Teste: rode a sequência, confira o cartão do exibidor (valor,
   data/hora, origem "sensor") e o log do SEQUEmatic. Leitura velha/
   offline aparece avisada no cartão.
9. Alternativa **polling**: se o SEQUEmatic expuser a leitura num
   endereço HTTPS (número em texto puro ou JSON), configure em
   **engrenagem → Sensores → Polling**; o servidor consulta no máximo
   a cada 5 minutos. O endereço fica só no cofre.
10. Leitura **manual** continua funcionando para exibição e teste.

### 5. Gatilho de sensor (exemplo do sono, editável)

Em **Rotinas → + Rotina → Gatilho de sensor**: sensor, temperatura
**acima de 25 °C**, folga **2**, intervalo mínimo **15 min**,
confirmação **2 leituras seguidas**, janela **20:00–08:00** todos os
dias, acionando **Ligar ar**. Para o par termostático, crie outra
rotina **abaixo de 23 °C** acionando **Desligar ar**. A folga evita
liga-desliga; a confirmação evita disparo por leitura isolada; leitura
velha além do limite (padrão 60 min) não dispara.

### 6. Clima no Hub (página inicial)

Em **Ajustes (engrenagem do Hub) → Clima**, por pessoa neste aparelho:

- **Clima junto do widget de data**: resumo curto (temperatura,
  cidade, condição, chuva) na Saudação, sem poluir.
- Até **3 widgets de clima**, cada um com cidade escolhida **ou**
  localização atual do aparelho (só com permissão do navegador; fica
  guardada só a coordenada atual, sem histórico), provedor
  (Open-Meteo/wttr.in sem chave; OpenWeather/WeatherAPI/site
  personalizado pelo cofre das Automações) e métricas marcadas
  (temperatura, sensação, umidade, probabilidade de precipitação,
  chuva mm, vento, pressão, UV, condição).
- Widget arrasta e redimensiona como os outros; tocar nele abre as
  **próximas 24 horas** e os **próximos dias** com as métricas
  escolhidas. Fonte e hora sempre citadas; cache de 15 minutos.
- **Salvar e testar leitura** confere na hora quantas horas/dias de
  previsão o provedor devolveu.

### 7. Backup e zerar na fase 4

- Backup **comum** leva configuração do clima (sem chave/endereço),
  gatilhos e sensores **sem chave**. Backup **com senha** cifra também
  chaves do clima, endereços de sites personalizados, chave/hash e
  polling de sensor; ao importar, tudo volta direto ao cofre.
- **Zerar** ganhou as categorias **Configuração do clima** e
  **Chaves e acessos de sensor**; apagar um dispositivo leva a
  chave/polling dele e as rotinas de gatilho que usam ele.

## Custos e limites no plano gratuito

- **Edge Functions:** o plano gratuito inclui 500 mil invocações por mês.
  O relógio de 1 em 1 minuto usa cerca de 43 mil por mês
  (60 × 24 × 30 = 43.200), ou seja, menos de 10% do limite. Os cliques de
  vocês no app são troco perto disso.
- **Banco de dados:** 500 MB no gratuito. As tabelas das Automações são
  linhas de texto pequenas; mesmo anos de histórico ocupam pouco.
- **Cron (pg_cron/pg_net):** sem custo no plano gratuito.
- **Pausa por inatividade:** projetos gratuitos podem pausar depois de cerca
  de uma semana sem uso. Como o relógio chama a função a cada minuto, o
  projeto se mantém ativo. Se um dia as rotinas pararem e o painel mostrar
  o projeto pausado, é só clicar em restaurar (**Restore**) no painel.

## Problemas comuns

| Sintoma | O que conferir |
| --- | --- |
| No app, executar/testar dá erro de login ou "sessão expirada" | Saia e entre de novo no EMOHOUSE. A função exige login válido de membro da casa. |
| O cron roda mas a função responde 401 | Quase sempre é o **Verify JWT ligado** (passo 2, item 5) ou o segredo do cabeçalho diferente do segredo salvo no passo 3. Confira os dois; ao trocar o segredo, atualize nos dois lugares. |
| Rotina não executou no horário | A tarefa do cron está ativa? A rotina está ligada e com próximo horário futuro? O projeto não está pausado? Confira o histórico: se nem tentativa aparece, o relógio não chamou ou a rotina não estava vencida. |
| "Comando sem endereço configurado" | O comando foi criado mas o endereço não foi salvo (ou foi apagado). Edite o comando no app, cole o endereço de novo e salve. |
| Teste falha com HTTP 4xx/5xx ou tempo esgotado | Confira se o endereço colado é exatamente o do SEQUEmatic, se começa com `https://` e se o método (GET/POST) é o certo. Endereços `http://` e endereços da rede local (192.168..., localhost) são recusados por segurança. |
| Campo do endereço vazio ao editar o comando | Normal. O endereço salvo nunca volta para o navegador. Só cole de novo se quiser trocar. |
| Histórico vazio depois de executar | Atualize a tela. Se continuar vazio, veja os logs em **Edge Functions → emohouse-automacoes → Logs** (os logs não mostram o endereço do webhook, de propósito). |
| Executou duas vezes | Não deveria: a função "reivindica" a rotina antes de executar, então chamadas simultâneas do relógio não duplicam. Se acontecer, confira se não ficaram dois cron jobs criados (painel **e** SQL). |

## Segurança, em resumo

- O endereço do webhook mora só na tabela cofre, sem leitura pelo navegador,
  e a função nunca devolve esse endereço em resposta, histórico ou log.
- Só endereços `https://` de internet são aceitos; endereços locais,
  privados e de metadados de nuvem são bloqueados, inclusive quando um
  redirecionamento tenta levar para eles.
- Limitação conhecida, sem alarme: se um nome público da internet apontar
  escondido para um endereço interno (truque chamado DNS rebinding), a
  função não tem como enxergar isso antes de chamar. Na prática vocês só
  cadastram webhooks de serviços conhecidos e confiáveis, como o
  SEQUEmatic — continue assim e está tudo certo.
- Para desligar tudo temporariamente: desative a tarefa do cron (as rotinas
  param; os botões manuais continuam) ou desligue a rotina no app.

## Checklist final

- [ ] SQL rodado com sucesso e tabelas conferidas.
- [ ] Função `emohouse-automacoes` publicada com Verify JWT desligado.
- [ ] Segredo `EMOHOUSE_CRON_SECRET` criado e guardado no gerenciador.
- [ ] Cron de 1 em 1 minuto ativo, chamando `run_due` com o cabeçalho do
      segredo.
- [ ] Comando do ar testado no app (Testar, salvar, executar) e histórico
      conferido.
- [ ] Rotina de teste executou sozinha e foi apagada/desligada.
