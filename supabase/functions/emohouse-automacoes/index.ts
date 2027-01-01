// EMOHOUSE — Edge Function "emohouse-automacoes"
//
// O cofre e o dedo no botão das Automações:
//   - Guarda os endereços dos webhooks (segredo) na tabela
//     automation_command_secrets, que o navegador nunca acessa.
//   - Executa comandos chamando o webhook a partir do servidor, sem o
//     endereço aparecer no site, nas respostas ou nos logs.
//   - Roda as rotinas vencidas quando o cron chama a ação run_due.
//
// Ações (POST JSON {action, ...}):
//   set_secret    {command_id, url, method, body}  (login obrigatório)
//   delete_secret {command_id}                     (login obrigatório)
//   execute       {command_id, origin}             (login obrigatório)
//   test          {url, method, body, command_id?} (login obrigatório)
//                 rascunho: testa o endereço digitado na hora;
//                 {command_id} sem url: testa o comando já salvo,
//                 usando o segredo guardado (origem "teste" no
//                 histórico, sem mexer no último estado do aparelho)
//   run_due       {} + header x-emohouse-cron-secret (só o cron)
//   export_protected_secrets {house_id, password}  (login + membro)
//                 cifra os webhooks da casa COM A SENHA DESTA
//                 requisição (PBKDF2-SHA256 + AES-GCM) e devolve só
//                 o bloco cifrado: o endereço nunca volta em texto
//                 ao navegador. A senha não é guardada nem logada.
//   weather_search {house_id, query}               (login + membro)
//   weather_now    {house_id, config?, force?}     (login + membro)
//   set_weather_secret / delete_weather_secret     (login + membro)
//   create_sensor_token / delete_sensor_token      (login + membro)
//   set_sensor_poll / delete_sensor_poll           (login + membro)
//   phase4_status  {house_id}                      (login + membro)
//   delete_phase4_secrets {house_id, scope, device_ids?} (login + membro)
//   sensor_ingest  {device_id, readings} + header
//                  x-emohouse-sensor-token (chave própria do sensor,
//                  guardada só como hash; mostrada uma única vez)
//   import_protected_secrets {house_id, password, protected_secrets,
//                 command_id_map} (login + membro) abre o bloco aqui
//                 no servidor e grava cada webhook direto no cofre,
//                 no comando novo indicado pelo mapa. Senha errada
//                 não abre nada (autenticação do AES-GCM).
//
// Segurança:
//   - A verificação de JWT da plataforma fica DESLIGADA nesta função
//     (ver AUTOMACOES-ATIVACAO.md) porque o cron não tem login de
//     usuário. Em troca, a função confere tudo por conta própria:
//     ações de usuário exigem o JWT válido de um membro da casa, e
//     run_due exige o segredo próprio EMOHOUSE_CRON_SECRET.
//   - Só https; endereços locais/privados/reservados são bloqueados
//     (proteção contra SSRF). Limitação conhecida: um nome público que
//     resolva para IP privado via DNS (DNS rebinding) não é detectado
//     aqui, pois o runtime não expõe a resolução de DNS para conferência
//     antes da chamada. Na prática, os webhooks cadastrados são de
//     serviços conhecidos (ex.: SEQUEmatic), cadastrados pela própria
//     família; mesmo assim, só cadastre endereços de serviços confiáveis.
//   - Erros e logs nunca incluem o endereço do webhook nem o corpo.

const deno = (globalThis as any).Deno;

function envGet(name: string): string {
  try {
    return deno?.env?.get?.(name) ?? "";
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------

export interface Schedule {
  // Formato do frontend (o que o app grava hoje):
  type?: string; // "once" | "weekly" | "interval"
  at?: string; // once: instante ISO (UTC)
  every?: number; // interval: a cada N
  unit?: string; // interval: "hours" | "days"
  start?: string; // interval: instante ISO (UTC) da âncora
  from?: string; // período opcional, data "AAAA-MM-DD" em São Paulo
  to?: string; // idem, inclusivo
  // Compartilhados / formato antigo (kind), aceito por compatibilidade:
  kind?: string;
  time?: string;
  days?: number[];
  every_hours?: number;
  every_days?: number;
  start_date?: string;
  end_date?: string;
  timezone?: string;
  // Gatilho (fase 4): {type:"trigger", trigger:{...}, from?, to?}
  trigger?: unknown;
}

interface CommandRow {
  id: string;
  house_id: string;
  device_id: string;
  name: string;
  method: string;
  has_secret: boolean;
}

interface CallResult {
  success: boolean;
  status: number | null;
  message: string;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ---------------------------------------------------------------------
// Validação do endereço do webhook (SSRF)
// ---------------------------------------------------------------------

export function isPrivateOrReservedIpv4(
  a: number,
  b: number,
  c: number,
  _d: number,
): boolean {
  if (a === 0) return true; // 0.0.0.0/8 "esta rede"
  if (a === 10) return true; // privado
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local (inclui metadata 169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // privado
  if (a === 192 && b === 168) return true; // privado
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 e TEST-NET-1 192.0.2.0/24
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast e reservados (inclui 255.255.255.255)
  return false;
}

function parseIpv6Groups(host: string): number[] | null {
  let h = host.toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  if (h.includes("%")) return null; // zone id: bloqueia
  // Cauda IPv4 embutida, ex.: ::ffff:192.168.0.1
  const v4Tail = h.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4Tail) {
    const parts = v4Tail.slice(1).map(Number);
    if (parts.some((p) => p > 255)) return null;
    const hi = ((parts[0] << 8) | parts[1]).toString(16);
    const lo = ((parts[2] << 8) | parts[3]).toString(16);
    h = h.slice(0, h.length - v4Tail[0].length) + hi + ":" + lo;
  }
  const halves = h.split("::");
  if (halves.length > 2) return null;
  const parseSide = (s: string): number[] | null => {
    if (s === "") return [];
    const out: number[] = [];
    for (const piece of s.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(piece)) return null;
      out.push(parseInt(piece, 16));
    }
    return out;
  };
  const left = parseSide(halves[0]);
  if (left === null) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const right = parseSide(halves[1]);
  if (right === null) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...Array(missing).fill(0), ...right];
}

export function isPrivateOrReservedIpv6(host: string): boolean {
  const g = parseIpv6Groups(host);
  if (g === null) return true; // não entendeu: bloqueia por segurança
  const embeddedV4 = (hi: number, lo: number) =>
    isPrivateOrReservedIpv4(hi >> 8, hi & 0xff, lo >> 8, lo & 0xff);
  if (g.every((x) => x === 0)) return true; // :: não especificado
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1 loopback
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (antigo)
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 único local
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentação
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // descarte
  // IPv4 mapeado ::ffff:a.b.c.d e compatível ::a.b.c.d
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return embeddedV4(g[6], g[7]);
  }
  // NAT64 64:ff9b::a.b.c.d
  if (g[0] === 0x0064 && g[1] === 0xff9b) return embeddedV4(g[6], g[7]);
  return false;
}

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".intranet",
  ".lan",
  ".home",
  ".corp",
  ".invalid",
  ".test",
  ".example",
];

export type UrlValidation =
  | { ok: true; url: URL }
  | { ok: false; error: string };

export function validateWebhookUrl(raw: unknown): UrlValidation {
  const invalid = (error: string): UrlValidation => ({ ok: false, error });
  if (typeof raw !== "string" || raw.trim() === "") {
    return invalid("Informe o endereço do webhook.");
  }
  if (raw.length > 2048) return invalid("Endereço longo demais.");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return invalid("Endereço inválido. Confira e tente de novo.");
  }
  if (url.protocol !== "https:") {
    return invalid("O endereço precisa começar com https://");
  }
  if (url.username || url.password) {
    return invalid("Endereço com usuário/senha embutido não é aceito.");
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return invalid("Endereço inválido. Confira e tente de novo.");
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    return invalid("Endereço local ou interno não é aceito.");
  }
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const parts = v4.slice(1).map(Number);
    if (parts.some((p) => p > 255)) return invalid("Endereço inválido.");
    if (isPrivateOrReservedIpv4(parts[0], parts[1], parts[2], parts[3])) {
      return invalid("Endereço local ou interno não é aceito.");
    }
    return { ok: true, url };
  }
  if (host.includes(":")) {
    if (isPrivateOrReservedIpv6(host)) {
      return invalid("Endereço local ou interno não é aceito.");
    }
    return { ok: true, url };
  }
  // Nome sem ponto (ex.: "roteador") é nome interno da rede local.
  if (!host.includes(".")) {
    return invalid("Endereço local ou interno não é aceito.");
  }
  return { ok: true, url };
}

export type MethodBodyValidation =
  | { ok: true; method: "GET" | "POST"; body: string | null }
  | { ok: false; error: string };

export function validateMethodBody(
  method: unknown,
  body: unknown,
): MethodBodyValidation {
  const m = typeof method === "string" ? method.toUpperCase() : "GET";
  if (m !== "GET" && m !== "POST") {
    return { ok: false, error: "Método precisa ser GET ou POST." };
  }
  if (body !== undefined && body !== null && typeof body !== "string") {
    return { ok: false, error: "Corpo (body) precisa ser texto." };
  }
  const text = typeof body === "string" ? body : null;
  if (text && new TextEncoder().encode(text).length > 10240) {
    return { ok: false, error: "Corpo (body) grande demais (máximo 10 KB)." };
  }
  // GET não leva corpo; ignora silenciosamente se vier algo.
  return { ok: true, method: m, body: m === "POST" ? text : null };
}

// ---------------------------------------------------------------------
// Agendamento das rotinas (fuso America/Sao_Paulo)
//
// schedule (JSON gravado na rotina pelo frontend, que também calcula
// o next_run_at inicial; aqui o servidor recalcula o seguinte com a
// MESMA semântica de autoComputeNextRun em automacoes/index.html):
//   once:     {type:"once", at:"2026-12-21T01:00:00.000Z"}
//   weekly:   {type:"weekly", days:[1,2,3,4,5], time:"07:30:00"}
//             (0=domingo ... 6=sábado; time é horário de parede em
//              America/Sao_Paulo)
//   interval: {type:"interval", every:6, unit:"hours"|"days",
//              start:"2026-12-19T11:00:00.000Z"}
//             (passo fixo a partir de start: every horas corridas ou
//              every × 24h corridas — "days" NÃO é horário de parede,
//              é o mesmo instante + N×86400000 ms, igual ao frontend)
//   qualquer um pode levar from/to opcionais "AAAA-MM-DD": período
//   inclusivo em datas de America/Sao_Paulo (a execução precisa cair
//   num dia de SP entre from e to). No interval, o from só empurra o
//   candidato para frente mantendo a fase da âncora start.
//   max_runs/runs_done ficam fora do schedule (colunas da rotina) e
//   são tratados no run_due: esgotou => enabled=false, next=null.
//
// Compatibilidade: o formato antigo {kind, start_date, end_date,
// every_hours/every_days, time, timezone?} continua aceito, com a
// semântica original (interval em dias pelo horário de parede no
// fuso da rotina; end_date inclusivo).
// ---------------------------------------------------------------------

const DEFAULT_TIMEZONE = "America/Sao_Paulo";

interface DateParts {
  y: number;
  m: number;
  d: number;
}

function parseDateStr(s: unknown): DateParts | null {
  if (typeof s !== "string") return null;
  const match = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return { y, m, d };
}

function parseTimeStr(
  s: unknown,
): { hh: number; mm: number; ss: number } | null {
  if (s === undefined || s === null || s === "") {
    return { hh: 0, mm: 0, ss: 0 };
  }
  if (typeof s !== "string") return null;
  const match = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  const ss = match[3] ? Number(match[3]) : 0;
  if (hh > 23 || mm > 59 || ss > 59) return null;
  return { hh, mm, ss };
}

function dateKey(p: DateParts): number {
  return p.y * 10000 + p.m * 100 + p.d;
}

function addDays(p: DateParts, n: number): DateParts {
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function daysBetween(a: DateParts, b: DateParts): number {
  const ms = Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d);
  return Math.round(ms / 86400000);
}

function weekdayOf(p: DateParts): number {
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
}

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function zonedParts(
  date: Date,
  tz: string,
): DateParts & { hh: number; mm: number; ss: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  return {
    y: get("year"),
    m: get("month"),
    d: get("day"),
    hh: get("hour") % 24,
    mm: get("minute"),
    ss: get("second"),
  };
}

/** Converte uma data/hora "de parede" num fuso para o instante UTC. */
export function zonedTimeToUtc(
  p: DateParts,
  hh: number,
  mm: number,
  ss: number,
  tz: string,
): Date {
  const wanted = Date.UTC(p.y, p.m - 1, p.d, hh, mm, ss);
  let guess = wanted;
  for (let i = 0; i < 3; i++) {
    const seen = zonedParts(new Date(guess), tz);
    const seenAsUtc = Date.UTC(seen.y, seen.m - 1, seen.d, seen.hh, seen.mm, seen.ss);
    const corrected = wanted - (seenAsUtc - guess);
    if (corrected === guess) break;
    guess = corrected;
  }
  return new Date(guess);
}

function parseInstant(s: unknown): Date | null {
  if (typeof s !== "string" || s.trim() === "") return null;
  const dt = new Date(s);
  return isNaN(dt.getTime()) ? null : dt;
}

/** Formato do frontend: {type, at | days+time | every+unit+start, from?, to?}. */
function validateScheduleFrontend(s: Schedule): string | null {
  if (
    s.type !== "once" && s.type !== "weekly" && s.type !== "interval" &&
    s.type !== "trigger"
  ) {
    return "Agendamento inválido.";
  }
  if (s.type === "trigger" && sanitizeTrigger(s.trigger) === null) {
    return "Gatilho inválido. Confira condição, valor e janela.";
  }
  const from = s.from !== undefined && s.from !== null && s.from !== ""
    ? parseDateStr(s.from)
    : null;
  const to = s.to !== undefined && s.to !== null && s.to !== ""
    ? parseDateStr(s.to)
    : null;
  if (s.from !== undefined && s.from !== null && s.from !== "" && from === null) {
    return "Data inicial do período inválida.";
  }
  if (s.to !== undefined && s.to !== null && s.to !== "" && to === null) {
    return "Data final do período inválida.";
  }
  if (from && to && dateKey(to) < dateKey(from)) {
    return "Período invertido: a data final vem antes da inicial.";
  }
  if (s.type === "once" && parseInstant(s.at) === null) {
    return "Rotina única precisa de data e hora.";
  }
  if (s.type === "weekly") {
    if (
      !Array.isArray(s.days) || s.days.length === 0 ||
      s.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
    ) {
      return "Rotina semanal precisa dos dias da semana.";
    }
    if (
      s.time === undefined || s.time === null || s.time === "" ||
      parseTimeStr(s.time) === null
    ) {
      return "Horário do agendamento inválido.";
    }
  }
  if (s.type === "interval") {
    if (
      typeof s.every !== "number" || !Number.isInteger(s.every) ||
      s.every < 1 || s.every > 100000
    ) {
      return "Rotina de intervalo precisa do período (inteiro, a partir de 1).";
    }
    if (s.unit !== undefined && s.unit !== "hours" && s.unit !== "days") {
      return "Unidade do intervalo precisa ser horas ou dias.";
    }
    if (parseInstant(s.start) === null) {
      return "Rotina de intervalo precisa de quando a repetição começa.";
    }
  }
  return null;
}

export function validateSchedule(schedule: unknown): string | null {
  if (!schedule || typeof schedule !== "object" || Array.isArray(schedule)) {
    return "Agendamento inválido.";
  }
  const s = schedule as Schedule;
  // O frontend grava {type, ...}; {kind, ...} é o formato antigo.
  if (s.type !== undefined) return validateScheduleFrontend(s);
  if (s.kind !== "once" && s.kind !== "weekly" && s.kind !== "interval") {
    return "Agendamento inválido.";
  }
  if (parseTimeStr(s.time) === null) return "Horário do agendamento inválido.";
  if (s.timezone !== undefined && !isValidTimezone(String(s.timezone))) {
    return "Fuso horário do agendamento inválido.";
  }
  const start = s.start_date !== undefined ? parseDateStr(s.start_date) : null;
  const end = s.end_date !== undefined ? parseDateStr(s.end_date) : null;
  if (s.start_date !== undefined && start === null) return "Data inicial inválida.";
  if (s.end_date !== undefined && end === null) return "Data final inválida.";
  if (start && end && dateKey(end) < dateKey(start)) {
    return "Data final antes da inicial.";
  }
  if (s.kind === "once" && start === null) {
    return "Rotina única precisa de data.";
  }
  if (s.kind === "weekly") {
    if (
      !Array.isArray(s.days) || s.days.length === 0 ||
      s.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
    ) {
      return "Rotina semanal precisa dos dias da semana.";
    }
  }
  if (s.kind === "interval") {
    const hasDays = typeof s.every_days === "number" && s.every_days >= 1;
    const hasHours = typeof s.every_hours === "number" && s.every_hours > 0;
    if (!hasDays && !hasHours) return "Rotina de intervalo precisa do período.";
    if (hasDays && !Number.isInteger(s.every_days)) {
      return "Intervalo em dias precisa ser inteiro.";
    }
    if (hasHours && (s.every_hours as number) > 24 * 366) {
      return "Intervalo em horas grande demais.";
    }
  }
  return null;
}

/**
 * Formato do frontend, espelhando autoComputeNextRun de
 * automacoes/index.html: fuso sempre America/Sao_Paulo, período
 * from/to em datas de SP (inclusivo) e interval em passo fixo de
 * milissegundos a partir de start (days = every × 24h corridas).
 * Pressupõe validateSchedule já aprovado.
 */
function computeNextRunFrontend(s: Schedule, from: Date): Date | null {
  const tz = DEFAULT_TIMEZONE;
  const periodFrom = s.from ? parseDateStr(s.from) : null;
  const periodTo = s.to ? parseDateStr(s.to) : null;
  const spDateKey = (dt: Date) => {
    const p = zonedParts(dt, tz);
    return dateKey({ y: p.y, m: p.m, d: p.d });
  };
  const inPeriod = (dt: Date) => {
    const key = spDateKey(dt);
    return (periodFrom === null || key >= dateKey(periodFrom)) &&
      (periodTo === null || key <= dateKey(periodTo));
  };

  if (s.type === "trigger") {
    // Gatilho é avaliado a cada minuto pelo cron (o clima usa cache de
    // 12 min no servidor; sensor só conta leitura nova). Sem próxima
    // avaliação se o período já acabou.
    const next = new Date(from.getTime() + 60000);
    if (periodTo && spDateKey(next) > dateKey(periodTo)) return null;
    return next;
  }
  if (s.type === "once") {
    const at = parseInstant(s.at);
    if (!at || at.getTime() <= from.getTime() || !inPeriod(at)) return null;
    return at;
  }

  if (s.type === "weekly") {
    const days = new Set(s.days ?? []);
    const time = parseTimeStr(s.time) ?? { hh: 0, mm: 0, ss: 0 };
    const fromLocal = zonedParts(from, tz);
    let base: DateParts = { y: fromLocal.y, m: fromLocal.m, d: fromLocal.d };
    if (periodFrom && dateKey(periodFrom) > dateKey(base)) base = periodFrom;
    for (let i = 0; i < 400; i++) {
      const candidateDay = addDays(base, i);
      if (!days.has(weekdayOf(candidateDay))) continue;
      const candidate = zonedTimeToUtc(
        candidateDay,
        time.hh,
        time.mm,
        time.ss,
        tz,
      );
      if (periodTo && spDateKey(candidate) > dateKey(periodTo)) return null;
      if (candidate.getTime() > from.getTime() && inPeriod(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  // interval
  const start = parseInstant(s.start);
  if (!start) return null;
  const stepMs = (s.every as number) * (s.unit === "days" ? 86400000 : 3600000);
  let k = 0;
  if (from.getTime() >= start.getTime()) {
    k = Math.floor((from.getTime() - start.getTime()) / stepMs) + 1;
  }
  let candidate = new Date(start.getTime() + k * stepMs);
  if (periodFrom) {
    const earliest = zonedTimeToUtc(periodFrom, 0, 0, 0, tz).getTime();
    if (candidate.getTime() < earliest) {
      k += Math.ceil((earliest - candidate.getTime()) / stepMs);
      candidate = new Date(start.getTime() + k * stepMs);
    }
  }
  if (!inPeriod(candidate)) return null;
  return candidate;
}

/**
 * Próxima execução DEPOIS de `from`, ou null se a regra acabou
 * (once no passado, passou do período/end_date etc.). Quem chama
 * decide desligar a rotina quando vier null.
 */
export function computeNextRun(schedule: Schedule, from: Date): Date | null {
  if (validateSchedule(schedule) !== null) return null;
  if (schedule.type !== undefined) return computeNextRunFrontend(schedule, from);
  const tz = schedule.timezone ? String(schedule.timezone) : DEFAULT_TIMEZONE;
  const time = parseTimeStr(schedule.time) ?? { hh: 0, mm: 0, ss: 0 };
  const start = schedule.start_date ? parseDateStr(schedule.start_date) : null;
  const end = schedule.end_date ? parseDateStr(schedule.end_date) : null;
  const at = (p: DateParts) => zonedTimeToUtc(p, time.hh, time.mm, time.ss, tz);
  const withinEnd = (p: DateParts) => end === null || dateKey(p) <= dateKey(end);

  if (schedule.kind === "once") {
    if (!start || !withinEnd(start)) return null;
    const when = at(start);
    return when.getTime() > from.getTime() ? when : null;
  }

  const fromLocal = zonedParts(from, tz);
  const today: DateParts = { y: fromLocal.y, m: fromLocal.m, d: fromLocal.d };

  if (schedule.kind === "weekly") {
    const days = new Set(schedule.days ?? []);
    let base = today;
    if (start && dateKey(start) > dateKey(base)) base = start;
    for (let i = 0; i < 21; i++) {
      const candidate = addDays(base, i);
      if (!withinEnd(candidate)) return null;
      if (!days.has(weekdayOf(candidate))) continue;
      const when = at(candidate);
      if (when.getTime() > from.getTime()) return when;
    }
    return null;
  }

  // interval
  if (typeof schedule.every_days === "number" && schedule.every_days >= 1) {
    const n = schedule.every_days;
    const anchor = start ?? today;
    let k = 0;
    const diff = daysBetween(anchor, today);
    if (diff > 0) k = Math.max(0, Math.floor(diff / n) - 1);
    for (let i = 0; i < 10000; i++, k++) {
      const candidate = addDays(anchor, k * n);
      if (!withinEnd(candidate)) return null;
      const when = at(candidate);
      if (when.getTime() > from.getTime()) return when;
    }
    return null;
  }

  const everyHours = schedule.every_hours as number;
  const anchorDate = start ?? today;
  const anchor = at(anchorDate);
  const stepMs = everyHours * 3600000;
  let when: Date;
  if (anchor.getTime() > from.getTime()) {
    when = anchor;
  } else {
    const k = Math.floor((from.getTime() - anchor.getTime()) / stepMs) + 1;
    when = new Date(anchor.getTime() + k * stepMs);
  }
  const whenLocal = zonedParts(when, tz);
  if (!withinEnd({ y: whenLocal.y, m: whenLocal.m, d: whenLocal.d })) return null;
  return when;
}


// ---------------------------------------------------------------------
// Fase 4 — gatilhos de clima e de sensor (núcleo puro, testável)
//
// schedule do gatilho: {type:"trigger", from?, to?, trigger:{
//   kind:"weather"|"sensor",
//   metric:"temperatura"|"umidade"|"chuva_mm"|"chuva_probabilidade"
//          (clima) ou "temperatura"|"umidade"|"luminosidade" (sensor),
//   device_id (sensor), op:"above"|"below", value:number,
//   hysteresis:number (folga), min_interval_minutes:number,
//   confirmations:number (leituras seguidas), stale_minutes:number
//   (sensor), window:{days:[0..6], from:"HH:MM", to:"HH:MM"}|null }}
//
// Folga: disparou "acima de 25" com folga 2, só rearma quando cair a
// 23 ou menos — sem liga/desliga a cada leitura tremendo no limiar.
// Confirmação conta só leitura NOVA (chave distinta: hora da leitura
// do clima/sensor); reler o mesmo valor no cron não conta de novo.
// Fora da janela ou dentro do intervalo mínimo, a confirmação fica
// pendente e dispara na primeira avaliação liberada com valor ainda
// na condição (ex.: janela do sono abre às 20:00).
// ---------------------------------------------------------------------

export interface TriggerConfig {
  kind: "weather" | "sensor";
  metric: string;
  device_id: string | null;
  op: "above" | "below";
  value: number;
  hysteresis: number;
  min_interval_minutes: number;
  confirmations: number;
  stale_minutes: number;
  window: { days: number[]; from: string; to: string } | null;
}

export interface TriggerState {
  armed: boolean;
  count: number;
  pending: boolean;
  last_fired_at: string | null;
  last_key: string | null;
  last_value: number | null;
  last_at: string | null;
  reason: string;
}

const WEATHER_METRICS = [
  "temperatura",
  "umidade",
  "chuva_mm",
  "chuva_probabilidade",
];
const SENSOR_METRICS = ["temperatura", "umidade", "luminosidade"];
// Campos que um site personalizado pode mapear (gatilho usa só os 4
// primeiros; os demais são exibição/previsão no Hub e nas Automações).
const WEATHER_FIELDS = [
  ...WEATHER_METRICS,
  "sensacao",
  "vento_kmh",
  "pressao",
  "uv",
  "condicao",
  "previsao_horas",
  "previsao_dias",
];

function triggerNumber(v: unknown, fallback: number): number {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function sanitizeTrigger(raw: unknown): TriggerConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const t = raw as Record<string, unknown>;
  const kind = t.kind === "weather" || t.kind === "sensor" ? t.kind : null;
  if (!kind) return null;
  const metric = typeof t.metric === "string" ? t.metric : "";
  if (kind === "weather" && !WEATHER_METRICS.includes(metric)) return null;
  if (kind === "sensor" && !SENSOR_METRICS.includes(metric)) return null;
  const deviceId = typeof t.device_id === "string" && UUID_RE.test(t.device_id)
    ? t.device_id
    : null;
  if (kind === "sensor" && !deviceId) return null;
  const op = t.op === "above" || t.op === "below" ? t.op : null;
  if (!op) return null;
  const value = triggerNumber(t.value, NaN);
  if (!Number.isFinite(value) || value < -100 || value > 200000) return null;
  let window: TriggerConfig["window"] = null;
  if (t.window && typeof t.window === "object" && !Array.isArray(t.window)) {
    const w = t.window as Record<string, unknown>;
    const days = Array.isArray(w.days)
      ? [...new Set(w.days.map(Number).filter((d) =>
        Number.isInteger(d) && d >= 0 && d <= 6
      ))]
      : [];
    const from = typeof w.from === "string" && parseTimeStr(w.from) &&
        /^\d{1,2}:\d{2}/.test(w.from)
      ? w.from.slice(0, 5).padStart(5, "0")
      : null;
    const to = typeof w.to === "string" && parseTimeStr(w.to) &&
        /^\d{1,2}:\d{2}/.test(w.to)
      ? w.to.slice(0, 5).padStart(5, "0")
      : null;
    if (!days.length || !from || !to || from === to) return null;
    window = { days, from, to };
  } else if (t.window !== null && t.window !== undefined) {
    return null;
  }
  const clampInt = (v: unknown, min: number, max: number, fb: number) =>
    Math.max(min, Math.min(max, Math.round(triggerNumber(v, fb))));
  return {
    kind,
    metric,
    device_id: kind === "sensor" ? deviceId : null,
    op,
    value,
    hysteresis: Math.max(0, Math.min(1000, triggerNumber(t.hysteresis, 0))),
    min_interval_minutes: clampInt(t.min_interval_minutes, 0, 10080, 15),
    confirmations: clampInt(t.confirmations, 1, 20, 1),
    stale_minutes: clampInt(t.stale_minutes, 5, 1440, 60),
    window,
  };
}

export function emptyTriggerState(): TriggerState {
  return {
    armed: true,
    count: 0,
    pending: false,
    last_fired_at: null,
    last_key: null,
    last_value: null,
    last_at: null,
    reason: "aguardando leitura",
  };
}

export function sanitizeTriggerState(raw: unknown): TriggerState {
  const base = emptyTriggerState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const s = raw as Record<string, unknown>;
  return {
    armed: s.armed !== false,
    count: Math.max(0, Math.min(20, Math.round(triggerNumber(s.count, 0)))),
    pending: s.pending === true,
    last_fired_at: typeof s.last_fired_at === "string" ? s.last_fired_at : null,
    last_key: typeof s.last_key === "string" ? s.last_key : null,
    last_value: Number.isFinite(triggerNumber(s.last_value, NaN))
      ? triggerNumber(s.last_value, NaN)
      : null,
    last_at: typeof s.last_at === "string" ? s.last_at : null,
    reason: typeof s.reason === "string" ? s.reason.slice(0, 160) : base.reason,
  };
}

/** Janela de horário/dias em America/Sao_Paulo; from>to cruza a meia-noite. */
export function triggerWindowOk(
  trigger: TriggerConfig,
  now: Date,
): boolean {
  if (!trigger.window) return true;
  const p = zonedParts(now, DEFAULT_TIMEZONE);
  const weekday = weekdayOf({ y: p.y, m: p.m, d: p.d });
  const mins = p.hh * 60 + p.mm;
  const [fh, fm] = trigger.window.from.split(":").map(Number);
  const [th, tm] = trigger.window.to.split(":").map(Number);
  const from = fh * 60 + fm;
  const to = th * 60 + tm;
  if (from < to) {
    return trigger.window.days.includes(weekday) && mins >= from && mins < to;
  }
  // Janela que cruza a meia-noite (ex.: sono 20:00–08:00): a parte da
  // madrugada pertence ao dia em que a janela começou.
  if (mins >= from) return trigger.window.days.includes(weekday);
  if (mins < to) return trigger.window.days.includes((weekday + 6) % 7);
  return false;
}

export function evaluateTrigger(
  trigger: TriggerConfig,
  value: number | null,
  prevRaw: unknown,
  opts: { now: Date; readingKey: string; readingAt?: string | null },
): { fire: boolean; state: TriggerState; reason: string } {
  const state = sanitizeTriggerState(prevRaw);
  const now = opts.now;
  if (value === null || !Number.isFinite(value)) {
    state.reason = "sem leitura válida";
    return { fire: false, state, reason: state.reason };
  }
  const isNew = opts.readingKey !== state.last_key;
  const meets = trigger.op === "above"
    ? value >= trigger.value
    : value <= trigger.value;
  const rearmed = trigger.op === "above"
    ? value <= trigger.value - trigger.hysteresis
    : value >= trigger.value + trigger.hysteresis;
  if (isNew) {
    state.last_key = opts.readingKey;
    state.last_value = value;
    state.last_at = opts.readingAt ?? now.toISOString();
    if (!state.armed) {
      if (rearmed) {
        state.armed = true;
        state.count = 0;
        state.pending = false;
        state.reason = "rearmado pela folga";
      } else {
        state.count = 0;
        state.pending = false;
        state.reason = "aguardando sair da faixa de folga";
        return { fire: false, state, reason: state.reason };
      }
    }
    if (state.armed) {
      if (meets) {
        state.count = Math.min(trigger.confirmations, state.count + 1);
      } else {
        state.count = 0;
        state.pending = false;
        state.reason = "fora da condição";
        return { fire: false, state, reason: state.reason };
      }
    }
  } else if (!state.armed || !meets) {
    // Mesma leitura relida: só interessa se estava pendente.
    if (!state.pending) return { fire: false, state, reason: state.reason };
  }
  if (state.count < trigger.confirmations) {
    state.pending = false;
    state.reason = `confirmando ${state.count}/${trigger.confirmations}`;
    return { fire: false, state, reason: state.reason };
  }
  if (!triggerWindowOk(trigger, now)) {
    state.pending = true;
    state.reason = "condição confirmada, aguardando a janela de horário";
    return { fire: false, state, reason: state.reason };
  }
  const lastFired = state.last_fired_at
    ? Date.parse(state.last_fired_at)
    : NaN;
  if (
    Number.isFinite(lastFired) &&
    now.getTime() - lastFired < trigger.min_interval_minutes * 60000
  ) {
    state.pending = true;
    state.reason = "condição confirmada, aguardando o intervalo mínimo";
    return { fire: false, state, reason: state.reason };
  }
  state.armed = false;
  state.count = 0;
  state.pending = false;
  state.last_fired_at = now.toISOString();
  state.reason = "disparou";
  return { fire: true, state, reason: state.reason };
}

// --- Clima: configuração e leitura dos provedores ---

export interface WeatherCustomSite {
  id: string;
  name: string;
  paths: Record<string, string>;
}

export interface WeatherConfig {
  provider: string; // open-meteo | wttr | openweather | weatherapi | custom:<id>
  city_name: string;
  latitude: number;
  longitude: number;
  custom_sites: WeatherCustomSite[];
  configured: boolean;
}

export interface WeatherHour {
  time: string;
  temperatura: number | null;
  sensacao: number | null;
  umidade: number | null;
  chuva_mm: number | null;
  chuva_probabilidade: number | null;
  vento_kmh: number | null;
  condicao: string | null;
}

export interface WeatherDay {
  date: string;
  min: number | null;
  max: number | null;
  chuva_mm: number | null;
  chuva_probabilidade: number | null;
  vento_kmh: number | null;
  uv: number | null;
  condicao: string | null;
}

export interface WeatherReading {
  temperatura: number | null;
  umidade: number | null;
  chuva_mm: number | null;
  chuva_probabilidade: number | null;
  sensacao: number | null;
  vento_kmh: number | null;
  vento_direcao: string | null;
  pressao: number | null;
  uv: number | null;
  condicao: string | null;
  forecast: { hourly: WeatherHour[]; daily: WeatherDay[] };
  provider: string;
  provider_label: string;
  city_name: string;
  fetched_at: string;
  observed_at: string | null;
}

const WMO_CONDICAO: Record<number, string> = {
  0: "céu limpo", 1: "quase limpo", 2: "parcialmente nublado",
  3: "nublado", 45: "neblina", 48: "neblina", 51: "garoa fraca",
  53: "garoa", 55: "garoa forte", 56: "garoa gelada", 57: "garoa gelada",
  61: "chuva fraca", 63: "chuva", 65: "chuva forte", 66: "chuva gelada",
  67: "chuva gelada", 71: "neve fraca", 73: "neve", 75: "neve forte",
  77: "neve", 80: "pancadas fracas", 81: "pancadas de chuva",
  82: "pancadas fortes", 85: "pancadas de neve", 86: "pancadas de neve",
  95: "trovoada", 96: "trovoada com granizo", 99: "trovoada com granizo",
};

function ventoDirecao(deg: number | null): string | null {
  if (deg === null || !Number.isFinite(deg)) return null;
  const dirs = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function condicaoTexto(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null;
}

export function defaultWeatherConfig(): WeatherConfig {
  // Palhoça/SC (coordenadas públicas da cidade).
  return {
    provider: "open-meteo",
    city_name: "Palhoça/SC",
    latitude: -27.645,
    longitude: -48.6678,
    custom_sites: [],
    configured: false,
  };
}

export function sanitizeWeatherConfig(raw: unknown): WeatherConfig {
  const base = defaultWeatherConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const c = raw as Record<string, unknown>;
  const lat = triggerNumber(c.latitude, base.latitude);
  const lon = triggerNumber(c.longitude, base.longitude);
  const sites: WeatherCustomSite[] = [];
  if (Array.isArray(c.custom_sites)) {
    for (const item of c.custom_sites.slice(0, 10)) {
      if (!item || typeof item !== "object") continue;
      const site = item as Record<string, unknown>;
      const id = typeof site.id === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(site.id)
        ? site.id
        : null;
      if (!id || sites.some((x) => x.id === id)) continue;
      const rawPaths = site.paths && typeof site.paths === "object"
        ? site.paths as Record<string, unknown>
        : {};
      const paths: Record<string, string> = {};
      for (const metric of WEATHER_FIELDS) {
        const path = typeof rawPaths[metric] === "string"
          ? rawPaths[metric].trim().slice(0, 200)
          : "";
        if (/^[a-zA-Z0-9_.-]+$/.test(path)) paths[metric] = path;
      }
      sites.push({
        id,
        name: typeof site.name === "string" && site.name.trim()
          ? site.name.trim().slice(0, 80)
          : "Site personalizado",
        paths,
      });
    }
  }
  let provider = typeof c.provider === "string" ? c.provider : base.provider;
  if (
    !["open-meteo", "wttr", "openweather", "weatherapi"].includes(provider) &&
    !sites.some((x) => provider === `custom:${x.id}`)
  ) {
    provider = "open-meteo";
  }
  return {
    provider,
    city_name: typeof c.city_name === "string" && c.city_name.trim()
      ? c.city_name.trim().slice(0, 120)
      : base.city_name,
    latitude: Math.max(-90, Math.min(90, lat)),
    longitude: Math.max(-180, Math.min(180, lon)),
    custom_sites: sites,
    configured: c.configured === true,
  };
}

function weatherNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Caminho JSON com pontos e índices: "current.temp", "hourly.0.prob". */
export function parseJsonPath(data: unknown, path: string): unknown {
  if (!path) return undefined;
  let cur: unknown = data;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
        return undefined;
      }
      cur = cur[idx];
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

function nearestHourlyProbability(
  times: unknown,
  probs: unknown,
  now: Date,
): number | null {
  if (!Array.isArray(times) || !Array.isArray(probs)) return null;
  let best: number | null = null;
  let bestDiff = Infinity;
  times.forEach((t, i) => {
    const when = typeof t === "string" ? Date.parse(t) : NaN;
    const prob = weatherNum(probs[i]);
    if (!Number.isFinite(when) || prob === null) return;
    const diff = Math.abs(when - now.getTime());
    if (diff < bestDiff) {
      bestDiff = diff;
      best = prob;
    }
  });
  return best;
}

export function parseOpenMeteo(
  data: any,
  config: WeatherConfig,
  now: Date,
): WeatherReading {
  const cur = data?.current ?? {};
  const h = data?.hourly ?? {};
  const times: unknown[] = Array.isArray(h.time) ? h.time : [];
  const at = (arr: unknown, i: number) =>
    weatherNum(Array.isArray(arr) ? arr[i] : null);
  // Próximas 24h a partir da hora atual (horários já vêm em SP).
  const hourly: WeatherHour[] = [];
  // Horários do Open-Meteo vêm no relógio de São Paulo, sem fuso:
  // comparar como texto com o "agora" de São Paulo (não em UTC).
  const spThreshold = (() => {
    const p = zonedParts(new Date(now.getTime() - 3600000), DEFAULT_TIMEZONE);
    const z = (n: number) => String(n).padStart(2, "0");
    return `${p.y}-${z(p.m)}-${z(p.d)}T${z(p.hh)}:00`;
  })();
  times.forEach((t, i) => {
    if (hourly.length >= 24 || typeof t !== "string") return;
    if (t < spThreshold) return;
    const code = at(h.weather_code, i);
    hourly.push({
      time: t,
      temperatura: at(h.temperature_2m, i),
      sensacao: at(h.apparent_temperature, i),
      umidade: at(h.relative_humidity_2m, i),
      chuva_mm: at(h.precipitation, i),
      chuva_probabilidade: at(h.precipitation_probability, i),
      vento_kmh: at(h.wind_speed_10m, i),
      condicao: code !== null ? WMO_CONDICAO[code] ?? null : null,
    });
  });
  const d = data?.daily ?? {};
  const daily: WeatherDay[] = (Array.isArray(d.time) ? d.time : [])
    .slice(0, 7)
    .map((date: unknown, i: number) => {
      const code = at(d.weather_code, i);
      return {
        date: String(date),
        min: at(d.temperature_2m_min, i),
        max: at(d.temperature_2m_max, i),
        chuva_mm: at(d.precipitation_sum, i),
        chuva_probabilidade: at(d.precipitation_probability_max, i),
        vento_kmh: at(d.wind_speed_10m_max, i),
        uv: at(d.uv_index_max, i),
        condicao: code !== null ? WMO_CONDICAO[code] ?? null : null,
      };
    });
  const code = weatherNum(cur.weather_code);
  return {
    temperatura: weatherNum(cur.temperature_2m),
    umidade: weatherNum(cur.relative_humidity_2m),
    chuva_mm: weatherNum(cur.precipitation),
    chuva_probabilidade: nearestHourlyProbability(
      h.time,
      h.precipitation_probability,
      now,
    ),
    sensacao: weatherNum(cur.apparent_temperature),
    vento_kmh: weatherNum(cur.wind_speed_10m),
    vento_direcao: ventoDirecao(weatherNum(cur.wind_direction_10m)),
    pressao: weatherNum(cur.surface_pressure),
    uv: daily[0]?.uv ?? null,
    condicao: code !== null ? WMO_CONDICAO[code] ?? null : null,
    forecast: { hourly, daily },
    provider: "open-meteo",
    provider_label: "Open-Meteo",
    city_name: config.city_name,
    fetched_at: now.toISOString(),
    observed_at: typeof cur.time === "string" ? cur.time : null,
  };
}

export function parseWttr(
  data: any,
  config: WeatherConfig,
  now: Date,
): WeatherReading {
  const cur = Array.isArray(data?.current_condition)
    ? data.current_condition[0] ?? {}
    : {};
  const days = Array.isArray(data?.weather) ? data.weather : [];
  const sp = zonedParts(now, DEFAULT_TIMEZONE);
  const nowMins = sp.hh * 60 + sp.mm;
  let prob: number | null = null;
  let bestDiff = Infinity;
  const hourly: WeatherHour[] = [];
  days.slice(0, 2).forEach((day: any, dayIdx: number) => {
    const date = typeof day?.date === "string" ? day.date : "";
    (Array.isArray(day?.hourly) ? day.hourly : []).forEach((slot: any) => {
      const t = Number(slot?.time);
      if (!Number.isFinite(t)) return;
      const hh = Math.floor(t / 100);
      const mins = hh * 60 + (t % 100);
      if (dayIdx === 0) {
        const chance = weatherNum(slot?.chanceofrain);
        const diff = Math.abs(mins - nowMins);
        if (chance !== null && diff < bestDiff) {
          bestDiff = diff;
          prob = chance;
        }
        if (mins < nowMins - 180) return; // faixa já passada hoje
      }
      if (hourly.length >= 24) return;
      hourly.push({
        time: `${date}T${String(hh).padStart(2, "0")}:00`,
        temperatura: weatherNum(slot?.tempC),
        sensacao: weatherNum(slot?.FeelsLikeC),
        umidade: weatherNum(slot?.humidity),
        chuva_mm: weatherNum(slot?.precipMM),
        chuva_probabilidade: weatherNum(slot?.chanceofrain),
        vento_kmh: weatherNum(slot?.windspeedKmph),
        condicao: condicaoTexto(slot?.weatherDesc?.[0]?.value),
      });
    });
  });
  const daily: WeatherDay[] = days.slice(0, 7).map((day: any) => {
    const slots = Array.isArray(day?.hourly) ? day.hourly : [];
    const chances = slots.map((x: any) => weatherNum(x?.chanceofrain))
      .filter((x: number | null): x is number => x !== null);
    const winds = slots.map((x: any) => weatherNum(x?.windspeedKmph))
      .filter((x: number | null): x is number => x !== null);
    const uvs = slots.map((x: any) => weatherNum(x?.uvIndex))
      .filter((x: number | null): x is number => x !== null);
    return {
      date: String(day?.date ?? ""),
      min: weatherNum(day?.mintempC),
      max: weatherNum(day?.maxtempC),
      chuva_mm: weatherNum(day?.totalSnow_cm) !== null
        ? slots.reduce(
          (a: number, x: any) => a + (weatherNum(x?.precipMM) ?? 0),
          0,
        )
        : null,
      chuva_probabilidade: chances.length ? Math.max(...chances) : null,
      vento_kmh: winds.length ? Math.max(...winds) : null,
      uv: uvs.length ? Math.max(...uvs) : weatherNum(day?.uvIndex),
      condicao: condicaoTexto(slots[4]?.weatherDesc?.[0]?.value) ??
        condicaoTexto(slots[0]?.weatherDesc?.[0]?.value),
    };
  });
  return {
    temperatura: weatherNum(cur.temp_C),
    umidade: weatherNum(cur.humidity),
    chuva_mm: weatherNum(cur.precipMM),
    chuva_probabilidade: prob,
    sensacao: weatherNum(cur.FeelsLikeC),
    vento_kmh: weatherNum(cur.windspeedKmph),
    vento_direcao: condicaoTexto(cur.winddir16Point),
    pressao: weatherNum(cur.pressure),
    uv: weatherNum(cur.uvIndex),
    condicao: condicaoTexto(cur.weatherDesc?.[0]?.value),
    forecast: { hourly, daily },
    provider: "wttr",
    provider_label: "wttr.in",
    city_name: config.city_name,
    fetched_at: now.toISOString(),
    observed_at: typeof cur.observation_time === "string"
      ? cur.observation_time
      : null,
  };
}

export function parseOpenWeather(
  data: any,
  config: WeatherConfig,
  now: Date,
  forecastData?: any,
): WeatherReading {
  const list = Array.isArray(forecastData?.list) ? forecastData.list : [];
  const hourly: WeatherHour[] = list.slice(0, 8).map((item: any) => ({
    time: Number.isFinite(Number(item?.dt))
      ? new Date(Number(item.dt) * 1000).toISOString()
      : String(item?.dt_txt ?? ""),
    temperatura: weatherNum(item?.main?.temp),
    sensacao: weatherNum(item?.main?.feels_like),
    umidade: weatherNum(item?.main?.humidity),
    chuva_mm: weatherNum(item?.rain?.["3h"]) ?? 0,
    chuva_probabilidade: weatherNum(item?.pop) !== null
      ? Math.round((weatherNum(item?.pop) as number) * 100)
      : null,
    vento_kmh: weatherNum(item?.wind?.speed) !== null
      ? Math.round((weatherNum(item?.wind?.speed) as number) * 3.6)
      : null,
    condicao: condicaoTexto(item?.weather?.[0]?.description),
  }));
  // Próximos dias: agrupa a previsão de 3 em 3h por data (SP).
  const byDay = new Map<string, WeatherDay & { _probs: number[] }>();
  list.forEach((item: any) => {
    const dt = Number(item?.dt);
    if (!Number.isFinite(dt)) return;
    const p = zonedParts(new Date(dt * 1000), DEFAULT_TIMEZONE);
    const date = `${p.y}-${String(p.m).padStart(2, "0")}-${
      String(p.d).padStart(2, "0")
    }`;
    let day = byDay.get(date);
    if (!day) {
      day = {
        date, min: null, max: null, chuva_mm: 0,
        chuva_probabilidade: null, vento_kmh: null, uv: null,
        condicao: condicaoTexto(item?.weather?.[0]?.description),
        _probs: [],
      };
      byDay.set(date, day);
    }
    const tmin = weatherNum(item?.main?.temp_min);
    const tmax = weatherNum(item?.main?.temp_max);
    if (tmin !== null) day.min = day.min === null ? tmin : Math.min(day.min, tmin);
    if (tmax !== null) day.max = day.max === null ? tmax : Math.max(day.max, tmax);
    day.chuva_mm = (day.chuva_mm ?? 0) + (weatherNum(item?.rain?.["3h"]) ?? 0);
    const pop = weatherNum(item?.pop);
    if (pop !== null) day._probs.push(Math.round(pop * 100));
    const wind = weatherNum(item?.wind?.speed);
    if (wind !== null) {
      const kmh = Math.round(wind * 3.6);
      day.vento_kmh = day.vento_kmh === null ? kmh : Math.max(day.vento_kmh, kmh);
    }
  });
  const daily: WeatherDay[] = [...byDay.values()].slice(0, 6).map((day) => {
    const { _probs, ...rest } = day;
    return {
      ...rest,
      chuva_probabilidade: _probs.length ? Math.max(..._probs) : null,
    };
  });
  const windMs = weatherNum(data?.wind?.speed);
  return {
    temperatura: weatherNum(data?.main?.temp),
    umidade: weatherNum(data?.main?.humidity),
    chuva_mm: weatherNum(data?.rain?.["1h"]) ?? 0,
    chuva_probabilidade: hourly[0]?.chuva_probabilidade ?? null,
    sensacao: weatherNum(data?.main?.feels_like),
    vento_kmh: windMs !== null ? Math.round(windMs * 3.6) : null,
    vento_direcao: ventoDirecao(weatherNum(data?.wind?.deg)),
    pressao: weatherNum(data?.main?.pressure),
    uv: null,
    condicao: condicaoTexto(data?.weather?.[0]?.description),
    forecast: { hourly, daily },
    provider: "openweather",
    provider_label: "OpenWeather",
    city_name: config.city_name,
    fetched_at: now.toISOString(),
    observed_at: Number.isFinite(Number(data?.dt))
      ? new Date(Number(data.dt) * 1000).toISOString()
      : null,
  };
}

export function parseWeatherApi(
  data: any,
  config: WeatherConfig,
  now: Date,
): WeatherReading {
  const cur = data?.current ?? {};
  const forecastDays = Array.isArray(data?.forecast?.forecastday)
    ? data.forecast.forecastday
    : [];
  const hourly: WeatherHour[] = [];
  forecastDays.slice(0, 2).forEach((day: any) => {
    (Array.isArray(day?.hour) ? day.hour : []).forEach((h: any) => {
      if (hourly.length >= 24) return;
      const epoch = Number(h?.time_epoch);
      if (Number.isFinite(epoch) && epoch * 1000 < now.getTime() - 3600000) {
        return;
      }
      hourly.push({
        time: String(h?.time ?? "").replace(" ", "T"),
        temperatura: weatherNum(h?.temp_c),
        sensacao: weatherNum(h?.feelslike_c),
        umidade: weatherNum(h?.humidity),
        chuva_mm: weatherNum(h?.precip_mm),
        chuva_probabilidade: weatherNum(h?.chance_of_rain),
        vento_kmh: weatherNum(h?.wind_kph),
        condicao: condicaoTexto(h?.condition?.text),
      });
    });
  });
  const daily: WeatherDay[] = forecastDays.slice(0, 7).map((day: any) => ({
    date: String(day?.date ?? ""),
    min: weatherNum(day?.day?.mintemp_c),
    max: weatherNum(day?.day?.maxtemp_c),
    chuva_mm: weatherNum(day?.day?.totalprecip_mm),
    chuva_probabilidade: weatherNum(day?.day?.daily_chance_of_rain),
    vento_kmh: weatherNum(day?.day?.maxwind_kph),
    uv: weatherNum(day?.day?.uv),
    condicao: condicaoTexto(day?.day?.condition?.text),
  }));
  return {
    temperatura: weatherNum(cur.temp_c),
    umidade: weatherNum(cur.humidity),
    chuva_mm: weatherNum(cur.precip_mm),
    chuva_probabilidade: hourly[0]?.chuva_probabilidade ?? null,
    sensacao: weatherNum(cur.feelslike_c),
    vento_kmh: weatherNum(cur.wind_kph),
    vento_direcao: condicaoTexto(cur.wind_dir),
    pressao: weatherNum(cur.pressure_mb),
    uv: weatherNum(cur.uv),
    condicao: condicaoTexto(cur.condition?.text),
    forecast: { hourly, daily },
    provider: "weatherapi",
    provider_label: "WeatherAPI",
    city_name: config.city_name,
    fetched_at: now.toISOString(),
    observed_at: typeof cur.last_updated === "string"
      ? cur.last_updated
      : null,
  };
}

export function parseCustomWeather(
  data: unknown,
  config: WeatherConfig,
  site: WeatherCustomSite,
  now: Date,
): WeatherReading {
  const get = (metric: string) =>
    weatherNum(parseJsonPath(data, site.paths[metric] ?? ""));
  const getText = (metric: string) =>
    condicaoTexto(parseJsonPath(data, site.paths[metric] ?? ""));
  // Previsão personalizada (opcional): caminho para uma lista de objetos
  // com chaves conhecidas (time/date, temperatura/temp, umidade, ...).
  const pick = (obj: any, keys: string[]) => {
    for (const k of keys) {
      const v = weatherNum(obj?.[k]);
      if (v !== null) return v;
    }
    return null;
  };
  const pickText = (obj: any, keys: string[]) => {
    for (const k of keys) {
      const v = condicaoTexto(obj?.[k]);
      if (v) return v;
    }
    return null;
  };
  const rawHours = parseJsonPath(data, site.paths["previsao_horas"] ?? "");
  const hourly: WeatherHour[] = (Array.isArray(rawHours) ? rawHours : [])
    .slice(0, 24)
    .map((item: any) => ({
      time: pickText(item, ["time", "hora", "datetime"]) ?? "",
      temperatura: pick(item, ["temperatura", "temp", "temperature"]),
      sensacao: pick(item, ["sensacao", "feels_like", "feelslike"]),
      umidade: pick(item, ["umidade", "humidity"]),
      chuva_mm: pick(item, ["chuva_mm", "precip_mm", "precipitation"]),
      chuva_probabilidade: pick(item, [
        "chuva_probabilidade",
        "chance_of_rain",
        "pop",
      ]),
      vento_kmh: pick(item, ["vento_kmh", "wind_kph", "wind_speed"]),
      condicao: pickText(item, ["condicao", "condition", "descricao"]),
    }))
    .filter((h) => h.time || h.temperatura !== null);
  const rawDays = parseJsonPath(data, site.paths["previsao_dias"] ?? "");
  const daily: WeatherDay[] = (Array.isArray(rawDays) ? rawDays : [])
    .slice(0, 7)
    .map((item: any) => ({
      date: pickText(item, ["date", "data", "dia"]) ?? "",
      min: pick(item, ["min", "minima", "temp_min", "mintemp_c"]),
      max: pick(item, ["max", "maxima", "temp_max", "maxtemp_c"]),
      chuva_mm: pick(item, ["chuva_mm", "precip_mm", "totalprecip_mm"]),
      chuva_probabilidade: pick(item, [
        "chuva_probabilidade",
        "chance_of_rain",
        "daily_chance_of_rain",
      ]),
      vento_kmh: pick(item, ["vento_kmh", "wind_kph", "maxwind_kph"]),
      uv: pick(item, ["uv", "uv_index"]),
      condicao: pickText(item, ["condicao", "condition", "descricao"]),
    }))
    .filter((d) => d.date || d.max !== null);
  return {
    temperatura: get("temperatura"),
    umidade: get("umidade"),
    chuva_mm: get("chuva_mm"),
    chuva_probabilidade: get("chuva_probabilidade"),
    sensacao: get("sensacao"),
    vento_kmh: get("vento_kmh"),
    vento_direcao: null,
    pressao: get("pressao"),
    uv: get("uv"),
    condicao: getText("condicao"),
    forecast: { hourly, daily },
    provider: `custom:${site.id}`,
    provider_label: site.name,
    city_name: config.city_name,
    fetched_at: now.toISOString(),
    observed_at: null,
  };
}

export function weatherMetricValue(
  reading: WeatherReading,
  metric: string,
): number | null {
  const v = (reading as unknown as Record<string, unknown>)[metric];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// ---------------------------------------------------------------------
// Infra: CORS, respostas, banco (REST com chave de serviço), login
// ---------------------------------------------------------------------

const ALLOWED_ORIGIN = "https://fabinhooh.github.io";

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const isLocalhost = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    "Access-Control-Allow-Origin":
      origin === ALLOWED_ORIGIN || isLocalhost ? origin : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-emohouse-cron-secret, x-emohouse-sensor-token",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function jsonResponse(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

function supabaseBase(): string {
  return envGet("SUPABASE_URL").replace(/\/$/, "");
}

// Chaves novas (sb_publishable_/sb_secret_) vêm em SUPABASE_PUBLISHABLE_KEYS /
// SUPABASE_SECRET_KEYS como JSON por nome; as antigas (JWT) em
// SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY. Aceita os dois formatos.
function apiKeyFromEnv(jsonName: string, legacyName: string): string {
  const raw = envGet(jsonName);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const v = parsed.default ?? Object.values(parsed)[0];
        if (typeof v === "string" && v) return v;
      }
    } catch {
      if (!raw.startsWith("{")) return raw;
    }
  }
  return envGet(legacyName);
}
function serviceKey(): string {
  return apiKeyFromEnv("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
}
function publishableKey(): string {
  return apiKeyFromEnv("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY") ||
    serviceKey();
}

async function db(
  path: string,
  init: { method?: string; body?: unknown; prefer?: string } = {},
): Promise<any> {
  const base = supabaseBase();
  const key = serviceKey();
  if (!base || !key) throw new HttpError(500, "Servidor não configurado.");
  // Chave nova (sb_secret_) não é JWT: vai só no apikey. Mandar também em
  // Authorization: Bearer faz a plataforma recusar como JWT inválido.
  // Chave antiga (JWT eyJ...) pode ir nos dois, como sempre foi.
  const headers: Record<string, string> = {
    "apikey": key,
    "Content-Type": "application/json",
    ...(init.prefer ? { "Prefer": init.prefer } : {}),
  };
  if (key.startsWith("eyJ")) headers["Authorization"] = `Bearer ${key}`;
  const res = await fetch(`${base}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    // Só tabela, status e código no log; nunca valores nem segredos.
    let code = "", message = "";
    try {
      const parsed = JSON.parse(text);
      code = String(parsed?.code ?? "");
      message = String(parsed?.message ?? "").slice(0, 200);
    } catch { /* resposta sem JSON */ }
    console.error("erro no banco", res.status, path.split("?")[0], code);
    const detail = [code, message].filter(Boolean).join(": ");
    throw new HttpError(
      502,
      "Falha ao acessar o banco de dados" +
        (detail ? ` (${detail})` : ` (HTTP ${res.status})`) + ".",
    );
  }
  return text ? JSON.parse(text) : null;
}

interface UserInfo {
  id: string;
  email: string | null;
  token: string;
}

async function requireUser(req: Request): Promise<UserInfo> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) throw new HttpError(401, "Faça login para continuar.");
  const base = supabaseBase();
  if (!base) throw new HttpError(500, "Servidor não configurado.");
  const apikey = publishableKey();
  const res = await fetch(`${base}/auth/v1/user`, {
    headers: { "apikey": apikey, "Authorization": `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new HttpError(401, "Sessão inválida ou expirada. Faça login de novo.");
  }
  const user = await res.json().catch(() => null);
  if (!user?.id) {
    throw new HttpError(401, "Sessão inválida ou expirada. Faça login de novo.");
  }
  return { id: user.id, email: user.email ?? null, token };
}

/**
 * Confere que o usuário é da casa e devolve o nome para o histórico.
 * Hierarquia: convidado só lê — escrita/execução (padrão) exige papel
 * acima de convidado. Chamadores de leitura passam { writer: false }.
 * Sem a coluna role (SQL da hierarquia ainda não rodado), cai para o
 * select antigo e libera como antes (fail-open pré-SQL).
 */
async function requireMember(
  user: UserInfo,
  houseId: string,
  opts: { writer?: boolean } = {},
): Promise<string> {
  // Lê o vínculo com o JWT do próprio usuário (a RLS de house_members já
  // deixa cada um ver os próprios vínculos, como a tela faz). Assim não
  // dependemos de grant da chave de serviço nessa tabela antiga.
  const base = supabaseBase();
  const query = (select: string) =>
    `${base}/rest/v1/house_members?select=${select}` +
    `&house_id=eq.${encodeURIComponent(houseId)}` +
    `&user_id=eq.${encodeURIComponent(user.id)}&limit=1`;
  const headers = {
    "apikey": publishableKey(),
    "Authorization": `Bearer ${user.token}`,
  };
  let res = await fetch(query("display_name,role"), { headers });
  if (!res.ok) {
    let code = "", message = "";
    try {
      const parsed = await res.json();
      code = String(parsed?.code ?? "");
      message = String(parsed?.message ?? "");
    } catch { /* sem JSON */ }
    // 42703 = coluna inexistente; PostgREST também usa PGRST204/400 com
    // a coluna no texto. Só nesses casos tenta sem role.
    const missingRole = code === "42703" || code === "PGRST204" ||
      (res.status === 400 && /role/.test(message));
    if (!missingRole) {
      console.error("erro ao conferir vínculo", res.status, code);
      throw new HttpError(502, "Falha ao acessar o banco de dados" +
        (code ? ` (${code})` : ` (HTTP ${res.status})`) + ".");
    }
    res = await fetch(query("display_name"), { headers });
    if (!res.ok) {
      let retryCode = "";
      try { retryCode = String((await res.json())?.code ?? ""); } catch { /* sem JSON */ }
      console.error("erro ao conferir vínculo", res.status, retryCode);
      throw new HttpError(502, "Falha ao acessar o banco de dados" +
        (retryCode ? ` (${retryCode})` : ` (HTTP ${res.status})`) + ".");
    }
  }
  const rows = await res.json().catch(() => null);
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new HttpError(403, "Você não faz parte desta casa.");
  }
  if (opts.writer !== false && rows[0].role === "convidado") {
    throw new HttpError(
      403,
      "Convidados não executam comandos nem alteram automações. " +
        "Peça a um membro da casa.",
    );
  }
  return rows[0].display_name || user.email || "Membro da casa";
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new HttpError(400, `${label} inválido.`);
  }
  return value;
}

// Limite simples em memória: 30 execuções/testes por minuto por usuário.
// (Por instância da função; é um freio contra clique repetido e abuso,
// não uma garantia rígida.)
const rateHits = new Map<string, number[]>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (rateHits.get(userId) ?? []).filter((t) => now - t < 60000);
  if (recent.length >= 30) {
    rateHits.set(userId, recent);
    return false;
  }
  recent.push(now);
  rateHits.set(userId, recent);
  if (rateHits.size > 1000) {
    for (const [key, times] of rateHits) {
      if (times.every((t) => now - t >= 60000)) rateHits.delete(key);
    }
  }
  return true;
}

async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

// ---------------------------------------------------------------------
// Chamada do webhook
// ---------------------------------------------------------------------

function contentTypeFor(body: string): string {
  const trimmed = body.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      JSON.parse(trimmed);
      return "application/json";
    } catch {
      // não é JSON válido: manda como texto mesmo
    }
  }
  return "text/plain; charset=utf-8";
}

async function callWebhook(
  url: string,
  method: "GET" | "POST",
  body: string | null,
  timeoutMs = 10000,
): Promise<CallResult> {
  let current = url;
  let currentMethod: "GET" | "POST" = method;
  let currentBody = body;
  const deadline = Date.now() + timeoutMs;

  // Redirecionamentos seguidos à mão, no máximo 3, revalidando cada
  // destino com as mesmas regras (nada de cair num endereço interno).
  for (let hop = 0; hop <= 3; hop++) {
    const validation = validateWebhookUrl(current);
    if (!validation.ok) {
      return {
        success: false,
        status: null,
        message: "Endereço bloqueado por segurança.",
      };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return {
        success: false,
        status: null,
        message: "Tempo esgotado ao chamar o dispositivo.",
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    let res: Response;
    try {
      res = await fetch(validation.url.href, {
        method: currentMethod,
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "EMOHOUSE-Automacoes/1.0",
          "Accept": "*/*",
          ...(currentMethod === "POST" && currentBody
            ? { "Content-Type": contentTypeFor(currentBody) }
            : {}),
        },
        body: currentMethod === "POST" && currentBody ? currentBody : undefined,
      });
    } catch (err) {
      clearTimeout(timer);
      const aborted = err instanceof Error && err.name === "AbortError";
      return {
        success: false,
        status: null,
        message: aborted
          ? "Tempo esgotado ao chamar o dispositivo."
          : "Não foi possível chamar o dispositivo.",
      };
    }
    clearTimeout(timer);
    const status = res.status;
    const location = res.headers.get("location");
    // Não lê o corpo da resposta (pode ecoar dados); só descarta.
    try {
      await res.body?.cancel();
    } catch {
      // corpo já encerrado; segue o jogo
    }
    if ([301, 302, 303, 307, 308].includes(status)) {
      if (!location || hop === 3) {
        return {
          success: false,
          status,
          message: `Redirecionamento não seguido (HTTP ${status}).`,
        };
      }
      try {
        current = new URL(location, validation.url).href;
      } catch {
        return {
          success: false,
          status,
          message: `Redirecionamento inválido (HTTP ${status}).`,
        };
      }
      if (status !== 307 && status !== 308) {
        currentMethod = "GET";
        currentBody = null;
      }
      continue;
    }
    const success = status >= 200 && status < 300;
    return {
      success,
      status,
      message: success
        ? `HTTP ${status}`
        : `O dispositivo respondeu HTTP ${status}.`,
    };
  }
  return { success: false, status: null, message: "Redirecionamentos demais." };
}

// ---------------------------------------------------------------------
// Execução de comando/cena com histórico
// ---------------------------------------------------------------------

async function getCommand(commandId: string): Promise<CommandRow> {
  const rows = await db(
    `automation_commands?select=id,house_id,device_id,name,method,has_secret` +
      `&id=eq.${encodeURIComponent(commandId)}&limit=1`,
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new HttpError(404, "Comando não encontrado.");
  }
  return rows[0] as CommandRow;
}

async function getDeviceName(deviceId: string): Promise<string> {
  try {
    const rows = await db(
      `automation_devices?select=name&id=eq.${encodeURIComponent(deviceId)}&limit=1`,
    );
    return rows?.[0]?.name || "Dispositivo";
  } catch {
    return "Dispositivo";
  }
}

async function recordHistory(entry: {
  house_id: string;
  command_id: string | null;
  device_name: string | null;
  command_name: string | null;
  actor_name: string;
  origin: string;
  success: boolean;
  message: string;
}): Promise<void> {
  try {
    await db("automation_history", {
      method: "POST",
      prefer: "return=minimal",
      body: entry,
    });
  } catch {
    console.error("falha ao gravar histórico");
  }
}

async function updateDeviceLast(
  deviceId: string,
  commandName: string,
  success: boolean,
  actorName: string,
): Promise<void> {
  try {
    await db(`automation_devices?id=eq.${encodeURIComponent(deviceId)}`, {
      method: "PATCH",
      prefer: "return=minimal",
      body: {
        last_command_name: commandName,
        last_status: success ? "sucesso" : "falha",
        last_at: new Date().toISOString(),
        last_by: actorName,
      },
    });
  } catch {
    console.error("falha ao atualizar último estado do dispositivo");
  }
}

/**
 * Executa um comando já carregado: lê o segredo, chama o webhook,
 * grava histórico e atualiza o último estado do dispositivo
 * (salvo opts.updateLast === false, usado no teste de comando já
 * salvo: histórico com origem "teste", sem mexer no last_*).
 * Quem chama já conferiu o direito de executar (membro ou rotina).
 */
async function executeLoadedCommand(
  command: CommandRow,
  origin: string,
  actorName: string,
  timeoutMs = 10000,
  opts: { updateLast?: boolean; detail?: string } = {},
): Promise<CallResult> {
  const deviceName = await getDeviceName(command.device_id);
  const secrets = await db(
    `automation_command_secrets?select=url,body` +
      `&command_id=eq.${encodeURIComponent(command.id)}&limit=1`,
  );
  let result: CallResult;
  if (!Array.isArray(secrets) || secrets.length === 0) {
    // Autocorreção: o selo has_secret não pode mentir.
    try {
      await db(`automation_commands?id=eq.${encodeURIComponent(command.id)}`, {
        method: "PATCH",
        prefer: "return=minimal",
        body: { has_secret: false },
      });
    } catch {
      // segue: o resultado abaixo já avisa o problema
    }
    result = {
      success: false,
      status: null,
      message: "Comando sem endereço configurado.",
    };
  } else {
    const mb = validateMethodBody(command.method, secrets[0].body);
    if (!mb.ok) {
      result = {
        success: false,
        status: null,
        message: "Configuração do comando inválida.",
      };
    } else {
      result = await callWebhook(secrets[0].url, mb.method, mb.body, timeoutMs);
    }
  }
  await recordHistory({
    house_id: command.house_id,
    command_id: command.id,
    device_name: deviceName,
    command_name: command.name,
    actor_name: actorName,
    origin,
    success: result.success,
    message: opts.detail
      ? `${result.message} · ${opts.detail}`.slice(0, 500)
      : result.message,
  });
  if (opts.updateLast !== false) {
    await updateDeviceLast(command.device_id, command.name, result.success, actorName);
  }
  return result;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function executeScene(
  sceneId: string,
  houseId: string,
  origin: string,
  actorName: string,
  deadlineMs: number,
  detail?: string,
): Promise<CallResult & { steps: number }> {
  const scenes = await db(
    `automation_scenes?select=id,house_id,name,interval_seconds` +
      `&id=eq.${encodeURIComponent(sceneId)}&limit=1`,
  );
  if (!Array.isArray(scenes) || scenes.length === 0) {
    return { success: false, status: null, message: "Cena não encontrada.", steps: 0 };
  }
  const scene = scenes[0];
  if (scene.house_id !== houseId) {
    return { success: false, status: null, message: "Cena não encontrada.", steps: 0 };
  }
  const steps = await db(
    `automation_scene_steps?select=command_id,sort` +
      `&scene_id=eq.${encodeURIComponent(sceneId)}&order=sort.asc&limit=100`,
  );
  if (!Array.isArray(steps) || steps.length === 0) {
    await recordHistory({
      house_id: houseId,
      command_id: null,
      device_name: null,
      command_name: scene.name,
      actor_name: actorName,
      origin,
      success: false,
      message: "Cena sem comandos.",
    });
    return { success: false, status: null, message: "Cena sem comandos.", steps: 0 };
  }
  const intervalMs =
    Math.min(30, Math.max(0, Number(scene.interval_seconds ?? 2) || 0)) * 1000;
  let okCount = 0;
  for (let i = 0; i < steps.length; i++) {
    if (i > 0 && intervalMs > 0) {
      const remaining = deadlineMs - Date.now();
      if (remaining <= 0) break;
      await sleep(Math.min(intervalMs, remaining));
    }
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0) break;
    try {
      const command = await getCommand(steps[i].command_id);
      if (command.house_id !== houseId) throw new HttpError(404, "Comando não encontrado.");
      const result = await executeLoadedCommand(
        command,
        origin,
        actorName,
        Math.min(10000, remaining),
        { detail },
      );
      if (result.success) okCount++;
    } catch {
      await recordHistory({
        house_id: houseId,
        command_id: steps[i].command_id,
        device_name: null,
        command_name: null,
        actor_name: actorName,
        origin,
        success: false,
        message: "Comando da cena não encontrado.",
      });
    }
  }
  const success = okCount === steps.length;
  return {
    success,
    status: null,
    steps: steps.length,
    message: success
      ? `Cena executada (${steps.length} comando${steps.length > 1 ? "s" : ""}).`
      : `Cena executada com falhas (${okCount}/${steps.length}).`,
  };
}

// ---------------------------------------------------------------------
// Ações de usuário (login + membro da casa)
// ---------------------------------------------------------------------

async function actionSetSecret(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const commandId = requireUuid(payload.command_id, "Comando");
  const urlValidation = validateWebhookUrl(payload.url);
  if (!urlValidation.ok) throw new HttpError(400, urlValidation.error);
  const mb = validateMethodBody(payload.method, payload.body);
  if (!mb.ok) throw new HttpError(400, mb.error);
  const command = await getCommand(commandId);
  await requireMember(user, command.house_id);
  await db("automation_command_secrets?on_conflict=command_id", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: {
      command_id: command.id,
      house_id: command.house_id,
      url: urlValidation.url.href,
      body: mb.body,
      updated_at: new Date().toISOString(),
    },
  });
  // O método mora na tabela visível do comando; mantém os dois em sintonia.
  await db(`automation_commands?id=eq.${encodeURIComponent(command.id)}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: { method: mb.method, has_secret: true },
  });
  return jsonResponse(req, 200, { ok: true, has_secret: true });
}

async function actionDeleteSecret(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const commandId = requireUuid(payload.command_id, "Comando");
  const command = await getCommand(commandId);
  await requireMember(user, command.house_id);
  await db(
    `automation_command_secrets?command_id=eq.${encodeURIComponent(command.id)}`,
    { method: "DELETE", prefer: "return=minimal" },
  );
  await db(`automation_commands?id=eq.${encodeURIComponent(command.id)}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: { has_secret: false },
  });
  return jsonResponse(req, 200, { ok: true, has_secret: false });
}

async function actionExecute(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  if (!checkRateLimit(user.id)) {
    throw new HttpError(429, "Muitas execuções seguidas. Aguarde um minuto.");
  }
  const commandId = requireUuid(payload.command_id, "Comando");
  const origin = payload.origin === undefined ? "manual" : payload.origin;
  if (origin !== "manual" && origin !== "cena" && origin !== "voz") {
    throw new HttpError(400, "Origem inválida.");
  }
  const command = await getCommand(commandId);
  const actorName = await requireMember(user, command.house_id);
  const result = await executeLoadedCommand(command, origin, actorName);
  return jsonResponse(req, 200, {
    ok: true,
    success: result.success,
    status: result.status,
    message: result.message,
  });
}

async function actionTest(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  if (!checkRateLimit(user.id)) {
    throw new HttpError(429, "Muitas execuções seguidas. Aguarde um minuto.");
  }
  // Sem url + com command_id: testa o comando já salvo, usando o
  // segredo guardado no cofre (o endereço nunca volta ao navegador).
  // Histórico com origem "teste" e sem atualizar o last_* do aparelho.
  const hasUrl = typeof payload.url === "string" && payload.url.trim() !== "";
  if (!hasUrl && payload.command_id !== undefined && payload.command_id !== null) {
    const commandId = requireUuid(payload.command_id, "Comando");
    const command = await getCommand(commandId);
    const actorName = await requireMember(user, command.house_id);
    const result = await executeLoadedCommand(command, "teste", actorName, 10000, {
      updateLast: false,
    });
    return jsonResponse(req, 200, {
      ok: true,
      success: result.success,
      status: result.status,
      message: result.message,
    });
  }
  // Com url: rascunho digitado na hora (command_id opcional só para
  // amarrar o histórico ao comando, sem tocar no last_*).
  const urlValidation = validateWebhookUrl(payload.url);
  if (!urlValidation.ok) throw new HttpError(400, urlValidation.error);
  const mb = validateMethodBody(payload.method, payload.body);
  if (!mb.ok) throw new HttpError(400, mb.error);

  let command: CommandRow | null = null;
  let actorName = user.email || "Membro da casa";
  if (payload.command_id !== undefined && payload.command_id !== null) {
    const commandId = requireUuid(payload.command_id, "Comando");
    command = await getCommand(commandId);
    actorName = await requireMember(user, command.house_id);
  }
  const result = await callWebhook(urlValidation.url.href, mb.method, mb.body);
  if (command) {
    await recordHistory({
      house_id: command.house_id,
      command_id: command.id,
      device_name: await getDeviceName(command.device_id),
      command_name: command.name,
      actor_name: actorName,
      origin: "teste",
      success: result.success,
      message: result.message,
    });
  }
  return jsonResponse(req, 200, {
    ok: true,
    success: result.success,
    status: result.status,
    message: result.message,
  });
}

// ---------------------------------------------------------------------
// Fase 4 — servidor: clima (cache 12 min), segredos, sensor, gatilhos
// ---------------------------------------------------------------------

const WEATHER_CACHE_MS = 12 * 60 * 1000;
const SENSOR_POLL_MS = 5 * 60 * 1000;

function isMissingTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /42P01|PGRST205|PGRST202|does not exist|schema cache/i.test(msg);
}

async function fetchJsonSafe(
  rawUrl: string,
  timeoutMs = 8000,
): Promise<{ ok: boolean; status: number | null; data: unknown }> {
  let current = rawUrl;
  const deadline = Date.now() + timeoutMs;
  for (let hop = 0; hop <= 3; hop++) {
    const validation = validateWebhookUrl(current);
    if (!validation.ok) return { ok: false, status: null, data: null };
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { ok: false, status: null, data: null };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    let res: Response;
    try {
      res = await fetch(validation.url.href, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "EMOHOUSE-Automacoes/1.0",
          "Accept": "application/json, text/plain",
        },
      });
    } catch {
      clearTimeout(timer);
      return { ok: false, status: null, data: null };
    }
    clearTimeout(timer);
    const status = res.status;
    const location = res.headers.get("location");
    if ([301, 302, 303, 307, 308].includes(status)) {
      try { await res.body?.cancel(); } catch { /* segue */ }
      if (!location || hop === 3) return { ok: false, status, data: null };
      try {
        current = new URL(location, validation.url).href;
      } catch {
        return { ok: false, status, data: null };
      }
      continue;
    }
    let text = "";
    try {
      text = await res.text();
    } catch {
      return { ok: false, status, data: null };
    }
    if (text.length > 512000) return { ok: false, status, data: null };
    let data: unknown = text;
    try { data = JSON.parse(text); } catch { /* texto puro (polling) */ }
    return { ok: status >= 200 && status < 300, status, data };
  }
  return { ok: false, status: null, data: null };
}

async function getPhase4Secret(
  houseId: string,
  kind: string,
  refId: string,
): Promise<string | null> {
  const rows = await db(
    `automation_phase4_secrets?select=secret` +
      `&house_id=eq.${encodeURIComponent(houseId)}` +
      `&kind=eq.${encodeURIComponent(kind)}` +
      `&ref_id=eq.${encodeURIComponent(refId)}&limit=1`,
  );
  return Array.isArray(rows) && rows.length ? String(rows[0].secret) : null;
}

async function setPhase4Secret(
  houseId: string,
  kind: string,
  refId: string,
  secret: string,
): Promise<void> {
  await db(
    "automation_phase4_secrets?on_conflict=house_id,kind,ref_id",
    {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: {
        house_id: houseId,
        kind,
        ref_id: refId,
        secret,
        updated_at: new Date().toISOString(),
      },
    },
  );
}

async function deletePhase4Secret(
  houseId: string,
  kind: string,
  refId: string,
): Promise<void> {
  await db(
    `automation_phase4_secrets?house_id=eq.${encodeURIComponent(houseId)}` +
      `&kind=eq.${encodeURIComponent(kind)}` +
      `&ref_id=eq.${encodeURIComponent(refId)}`,
    { method: "DELETE", prefer: "return=minimal" },
  );
}

interface WeatherConfigRow {
  config: WeatherConfig;
  last_reading: WeatherReading | null;
  exists: boolean;
  tableMissing: boolean;
}

async function getWeatherConfigRow(houseId: string): Promise<WeatherConfigRow> {
  try {
    const rows = await db(
      `automation_weather_config?select=config,last_reading` +
        `&house_id=eq.${encodeURIComponent(houseId)}&limit=1`,
    );
    if (Array.isArray(rows) && rows.length) {
      return {
        config: sanitizeWeatherConfig(rows[0].config),
        last_reading: rows[0].last_reading ?? null,
        exists: true,
        tableMissing: false,
      };
    }
    return {
      config: defaultWeatherConfig(),
      last_reading: null,
      exists: false,
      tableMissing: false,
    };
  } catch (err) {
    if (isMissingTableError(err)) {
      return {
        config: defaultWeatherConfig(),
        last_reading: null,
        exists: false,
        tableMissing: true,
      };
    }
    throw err;
  }
}

function weatherProviderLabel(config: WeatherConfig): string {
  if (config.provider === "open-meteo") return "Open-Meteo";
  if (config.provider === "wttr") return "wttr.in";
  if (config.provider === "openweather") return "OpenWeather";
  if (config.provider === "weatherapi") return "WeatherAPI";
  const site = config.custom_sites.find(
    (x) => config.provider === `custom:${x.id}`,
  );
  return site ? site.name : "Site personalizado";
}

/**
 * Leitura do clima com cache de 12 minutos gravado na linha da casa
 * (plano gratuito: o cron de 1 em 1 minuto não vira 1 chamada/min ao
 * provedor). Erro nunca inclui endereço nem chave.
 */
async function fetchWeatherReading(
  houseId: string,
  config: WeatherConfig,
  opts: { force?: boolean; cached?: WeatherReading | null } = {},
): Promise<WeatherReading> {
  const now = new Date();
  const cached = opts.cached ?? null;
  if (!opts.force && cached && cached.provider === config.provider) {
    const fetched = Date.parse(cached.fetched_at || "");
    if (Number.isFinite(fetched) && now.getTime() - fetched < WEATHER_CACHE_MS) {
      return cached;
    }
  }
  const lat = config.latitude;
  const lon = config.longitude;
  let url = "";
  let parse: (data: unknown) => WeatherReading;
  if (config.provider === "wttr") {
    url = `https://wttr.in/${lat},${lon}?format=j1`;
    parse = (data) => parseWttr(data, config, now);
  } else if (config.provider === "openweather") {
    const key = await getPhase4Secret(houseId, "weather_api_key", "openweather")
      .catch(() => null);
    if (!key) {
      throw new HttpError(
        400,
        "Falta a chave da OpenWeather nas Configurações (engrenagem) > Clima.",
      );
    }
    url = "https://api.openweathermap.org/data/2.5/weather" +
      `?lat=${lat}&lon=${lon}&units=metric&lang=pt_br&appid=${encodeURIComponent(key)}`;
    parse = (data) => parseOpenWeather(data, config, now);
  } else if (config.provider === "weatherapi") {
    const key = await getPhase4Secret(houseId, "weather_api_key", "weatherapi")
      .catch(() => null);
    if (!key) {
      throw new HttpError(
        400,
        "Falta a chave da WeatherAPI nas Configurações (engrenagem) > Clima.",
      );
    }
    // Plano gratuito da WeatherAPI: previsão de até 3 dias.
    url = "https://api.weatherapi.com/v1/forecast.json" +
      `?key=${encodeURIComponent(key)}&q=${lat},${lon}&days=3&aqi=no&alerts=no&lang=pt`;
    parse = (data) => parseWeatherApi(data, config, now);
  } else if (config.provider.startsWith("custom:")) {
    const siteId = config.provider.slice("custom:".length);
    const site = config.custom_sites.find((x) => x.id === siteId);
    if (!site) throw new HttpError(400, "Site personalizado não encontrado.");
    const siteUrl = await getPhase4Secret(
      houseId,
      "weather_custom_url",
      siteId,
    ).catch(() => null);
    if (!siteUrl) {
      throw new HttpError(
        400,
        "Falta o endereço do site personalizado nas Configurações > Clima.",
      );
    }
    url = siteUrl;
    parse = (data) => parseCustomWeather(data, config, site, now);
  } else {
    url = "https://api.open-meteo.com/v1/forecast" +
      `?latitude=${lat}&longitude=${lon}` +
      "&current=temperature_2m,relative_humidity_2m,apparent_temperature," +
      "precipitation,weather_code,surface_pressure,wind_speed_10m," +
      "wind_direction_10m" +
      "&hourly=temperature_2m,relative_humidity_2m,apparent_temperature," +
      "precipitation_probability,precipitation,weather_code,wind_speed_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min," +
      "precipitation_sum,precipitation_probability_max,wind_speed_10m_max," +
      "uv_index_max&forecast_days=7&timezone=America%2FSao_Paulo";
    parse = (data) => parseOpenMeteo(data, config, now);
  }
  const res = await fetchJsonSafe(url);
  if (!res.ok || res.data === null || typeof res.data !== "object") {
    throw new HttpError(
      502,
      `Não consegui ler o clima agora (${weatherProviderLabel(config)}` +
        `${res.status ? `, HTTP ${res.status}` : ""}). Tente de novo em alguns minutos.`,
    );
  }
  let reading = parse(res.data);
  if (config.provider === "openweather") {
    // Previsão 5 dias/3h em chamada extra (cache de 12 min segura o
    // plano gratuito); se falhar, a leitura atual continua valendo.
    try {
      const key = await getPhase4Secret(houseId, "weather_api_key", "openweather")
        .catch(() => null);
      if (key) {
        const fc = await fetchJsonSafe(
          "https://api.openweathermap.org/data/2.5/forecast" +
            `?lat=${lat}&lon=${lon}&units=metric&lang=pt_br&appid=${
              encodeURIComponent(key)
            }`,
        );
        if (fc.ok && fc.data && typeof fc.data === "object") {
          reading = parseOpenWeather(res.data, config, now, fc.data);
        }
      }
    } catch { /* previsão é bônus */ }
  }
  if (
    reading.temperatura === null && reading.umidade === null &&
    reading.chuva_mm === null && reading.chuva_probabilidade === null
  ) {
    throw new HttpError(
      502,
      `O provedor ${weatherProviderLabel(config)} respondeu sem valores aproveitáveis` +
        (config.provider.startsWith("custom:")
          ? " — confira os caminhos JSON do site personalizado."
          : "."),
    );
  }
  return reading;
}

async function saveWeatherCache(
  houseId: string,
  config: WeatherConfig,
  reading: WeatherReading,
): Promise<void> {
  try {
    await db("automation_weather_config?on_conflict=house_id", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: {
        house_id: houseId,
        config,
        last_reading: reading,
        updated_at: new Date().toISOString(),
      },
    });
  } catch {
    // Sem a tabela da fase 4 não há cache; a leitura ainda vale agora.
  }
}

const METRIC_LABEL: Record<string, { label: string; unit: string }> = {
  temperatura: { label: "temperatura", unit: "ºC" },
  umidade: { label: "umidade", unit: "%" },
  luminosidade: { label: "luminosidade", unit: "lux" },
  chuva_mm: { label: "chuva", unit: "mm" },
  chuva_probabilidade: { label: "probabilidade de chuva", unit: "%" },
};

function fmtNumPt(value: number): string {
  return String(Math.round(value * 10) / 10).replace(".", ",");
}

function triggerDetail(
  trigger: TriggerConfig,
  value: number,
  sourceText: string,
): string {
  const meta = METRIC_LABEL[trigger.metric] ??
    { label: trigger.metric, unit: "" };
  const opText = trigger.op === "above" ? "acima de" : "abaixo de";
  return `Gatilho ${trigger.kind === "weather" ? "clima" : "sensor"}: ` +
    `${meta.label} ${fmtNumPt(value)} ${meta.unit} ` +
    `(${opText} ${fmtNumPt(trigger.value)} ${meta.unit}) · ${sourceText}`;
}

/** Executa o alvo de uma rotina (comando/cena) com origem/detalhe. */
async function executeRoutineTarget(
  routine: any,
  origin: string,
  actorName: string,
  detail: string | undefined,
  deadlineMs: number,
): Promise<CallResult> {
  try {
    if (routine.target_type === "scene") {
      const result = await executeScene(
        routine.target_id,
        routine.house_id,
        origin,
        actorName,
        deadlineMs,
        detail,
      );
      if (result.message === "Cena não encontrada.") {
        await recordHistory({
          house_id: routine.house_id,
          command_id: null,
          device_name: null,
          command_name: null,
          actor_name: actorName,
          origin,
          success: false,
          message: detail
            ? `Alvo da rotina não encontrado. · ${detail}`
            : "Alvo da rotina não encontrado.",
        });
      }
      return result;
    }
    const command = await getCommand(routine.target_id);
    if (command.house_id !== routine.house_id) {
      throw new HttpError(404, "Comando não encontrado.");
    }
    const remaining = Math.max(1000, deadlineMs - Date.now());
    return await executeLoadedCommand(
      command,
      origin,
      actorName,
      Math.min(10000, remaining),
      { detail },
    );
  } catch {
    await recordHistory({
      house_id: routine.house_id,
      command_id: routine.target_type === "command" ? routine.target_id : null,
      device_name: null,
      command_name: null,
      actor_name: actorName,
      origin,
      success: false,
      message: detail
        ? `Alvo da rotina não encontrado. · ${detail}`
        : "Alvo da rotina não encontrado.",
    });
    return {
      success: false,
      status: null,
      message: "Alvo da rotina não encontrado.",
    };
  }
}

interface TriggerStateRow {
  state: TriggerState;
  updated_at: string | null;
  tableMissing: boolean;
}

async function loadTriggerState(routineId: string): Promise<TriggerStateRow> {
  try {
    const rows = await db(
      `automation_trigger_state?select=state,updated_at` +
        `&routine_id=eq.${encodeURIComponent(routineId)}&limit=1`,
    );
    if (Array.isArray(rows) && rows.length) {
      return {
        state: sanitizeTriggerState(rows[0].state),
        updated_at: rows[0].updated_at ?? null,
        tableMissing: false,
      };
    }
    return { state: emptyTriggerState(), updated_at: null, tableMissing: false };
  } catch (err) {
    if (isMissingTableError(err)) {
      return { state: emptyTriggerState(), updated_at: null, tableMissing: true };
    }
    throw err;
  }
}

/**
 * Grava o estado do gatilho com trava otimista: só avança quem trocar
 * a linha que leu. Sem a tabela da fase 4, não dispara (sem estado não
 * há folga/confirmação confiáveis).
 */
async function saveTriggerState(
  routine: any,
  state: TriggerState,
  prevUpdatedAt: string | null,
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  if (prevUpdatedAt) {
    const claimed = await db(
      `automation_trigger_state?routine_id=eq.${encodeURIComponent(routine.id)}` +
        `&updated_at=eq.${encodeURIComponent(prevUpdatedAt)}`,
      {
        method: "PATCH",
        prefer: "return=representation",
        body: { state, updated_at: nowIso },
      },
    );
    return Array.isArray(claimed) && claimed.length > 0;
  }
  try {
    await db("automation_trigger_state", {
      method: "POST",
      prefer: "return=minimal",
      body: {
        routine_id: routine.id,
        house_id: routine.house_id,
        state,
        updated_at: nowIso,
      },
    });
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/23505|409|duplicate/i.test(msg)) return false;
    throw err;
  }
}

/**
 * Avalia um gatilho com um valor e dispara se for a hora. O estado é
 * gravado ANTES de executar (desarmado), para nunca duplicar.
 */
async function evaluateTriggerRoutine(
  routine: any,
  trigger: TriggerConfig,
  value: number | null,
  readingKey: string,
  readingAt: string | null,
  sourceText: string,
  deadlineMs: number,
  opts: { staleReason?: string } = {},
): Promise<{ fired: boolean; success?: boolean; reason: string }> {
  const schedule = (routine.schedule ?? {}) as Schedule;
  const now = new Date();
  const spDate = (() => {
    const p = zonedParts(now, DEFAULT_TIMEZONE);
    return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  })();
  if (
    (schedule.from && spDate < schedule.from) ||
    (schedule.to && spDate > schedule.to)
  ) {
    return { fired: false, reason: "fora do período da rotina" };
  }
  const loaded = await loadTriggerState(routine.id);
  if (loaded.tableMissing) {
    return {
      fired: false,
      reason: "falta o SQL da fase 4 (schema-supabase-automacoes-fase4.sql)",
    };
  }
  if (opts.staleReason) {
    const state = { ...loaded.state, reason: opts.staleReason };
    if (JSON.stringify(state) !== JSON.stringify(loaded.state)) {
      await saveTriggerState(routine, state, loaded.updated_at).catch(() => false);
    }
    return { fired: false, reason: opts.staleReason };
  }
  const outcome = evaluateTrigger(trigger, value, loaded.state, {
    now,
    readingKey,
    readingAt,
  });
  const changed = JSON.stringify(outcome.state) !== JSON.stringify(loaded.state);
  if (changed || outcome.fire) {
    const saved = await saveTriggerState(
      routine,
      outcome.state,
      loaded.updated_at,
    );
    if (!saved) {
      // Outra avaliação (cron/ingestão) chegou primeiro: não duplica.
      return { fired: false, reason: "avaliação simultânea ignorada" };
    }
  }
  if (!outcome.fire || value === null) {
    return { fired: false, reason: outcome.reason };
  }
  const origin = trigger.kind === "weather" ? "clima" : "sensor";
  const actorName = trigger.kind === "weather"
    ? `Clima: ${routine.name}`
    : `Sensor: ${routine.name}`;
  const detail = triggerDetail(trigger, value, sourceText);
  const result = await executeRoutineTarget(
    routine,
    origin,
    actorName,
    detail,
    deadlineMs,
  );
  const runsDone = (Number(routine.runs_done) || 0) + 1;
  const hasMax = routine.max_runs !== null && routine.max_runs !== undefined &&
    Number.isFinite(Number(routine.max_runs));
  const exhausted = hasMax && runsDone >= Number(routine.max_runs);
  try {
    await db(`automation_routines?id=eq.${encodeURIComponent(routine.id)}`, {
      method: "PATCH",
      prefer: "return=minimal",
      body: {
        runs_done: runsDone,
        last_run_at: now.toISOString(),
        enabled: exhausted ? false : routine.enabled,
        next_run_at: exhausted
          ? null
          : new Date(now.getTime() + 60000).toISOString(),
      },
    });
  } catch {
    console.error("falha ao atualizar rotina de gatilho após disparo");
  }
  return { fired: true, success: result.success, reason: result.message };
}

function parseReadingNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Atualiza as leituras de um dispositivo exibidor e avalia gatilhos. */
async function applySensorReadings(
  device: any,
  incoming: Record<string, unknown>,
  sourceLabel: string,
  deadlineMs: number,
): Promise<{ updated: string[]; fired: string[] }> {
  const nowIso = new Date().toISOString();
  const readings = Array.isArray(device.readings)
    ? device.readings.map((r: any) => ({ ...r }))
    : [];
  const updated: string[] = [];
  const ranges: Record<string, [number, number]> = {
    temperatura: [-50, 80],
    umidade: [0, 100],
    luminosidade: [0, 200000],
  };
  for (const [type, rawValue] of Object.entries(incoming)) {
    if (type === "estado") {
      const text = String(rawValue ?? "").trim().slice(0, 80);
      if (!text) continue;
      const existing = readings.find((r: any) => r.type === type);
      if (existing) {
        existing.value = text;
        existing.updated_at = nowIso;
        existing.source = "sensor";
      } else {
        readings.push({
          type,
          label: "Estado",
          unit: "",
          value: text,
          updated_at: nowIso,
          source: "sensor",
        });
      }
      updated.push(type);
      continue;
    }
    if (!SENSOR_METRICS.includes(type)) continue;
    const value = parseReadingNumber(rawValue);
    if (value === null) continue;
    const [min, max] = ranges[type];
    if (value < min || value > max) continue;
    const labels: Record<string, [string, string]> = {
      temperatura: ["Temperatura", "ºC"],
      umidade: ["Umidade", "%"],
      luminosidade: ["Luminosidade", "lux"],
    };
    const existing = readings.find((r: any) => r.type === type);
    if (existing) {
      existing.value = String(Math.round(value * 100) / 100);
      existing.updated_at = nowIso;
      existing.source = "sensor";
    } else {
      readings.push({
        type,
        label: labels[type][0],
        unit: labels[type][1],
        value: String(Math.round(value * 100) / 100),
        updated_at: nowIso,
        source: "sensor",
      });
    }
    updated.push(type);
  }
  if (!updated.length) return { updated, fired: [] };
  await db(`automation_devices?id=eq.${encodeURIComponent(device.id)}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: { readings },
  });
  device.readings = readings;
  // Avalia os gatilhos de sensor deste dispositivo na hora.
  const fired: string[] = [];
  let routines: any[] = [];
  try {
    routines = await db(
      `automation_routines?select=*&house_id=eq.${encodeURIComponent(device.house_id)}` +
        `&enabled=eq.true&limit=100`,
    );
  } catch {
    routines = [];
  }
  for (const routine of Array.isArray(routines) ? routines : []) {
    if (Date.now() > deadlineMs) break;
    const schedule = (routine.schedule ?? {}) as Schedule;
    if (schedule.type !== "trigger") continue;
    const trigger = sanitizeTrigger(schedule.trigger);
    if (!trigger || trigger.kind !== "sensor") continue;
    if (trigger.device_id !== device.id) continue;
    if (!updated.includes(trigger.metric)) continue;
    const reading = readings.find((r: any) => r.type === trigger.metric);
    const value = parseReadingNumber(reading?.value);
    const outcome = await evaluateTriggerRoutine(
      routine,
      trigger,
      value,
      `${device.id}:${trigger.metric}:${nowIso}`,
      nowIso,
      `${device.name} via ${sourceLabel}`,
      deadlineMs,
    );
    if (outcome.fired) fired.push(String(routine.name));
  }
  return { updated, fired };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const sensorHits = new Map<string, number[]>();
function checkSensorRateLimit(deviceId: string): boolean {
  const now = Date.now();
  const recent = (sensorHits.get(deviceId) ?? []).filter(
    (t) => now - t < 60000,
  );
  if (recent.length >= 60) {
    sensorHits.set(deviceId, recent);
    return false;
  }
  recent.push(now);
  sensorHits.set(deviceId, recent);
  return true;
}

async function getDeviceRow(deviceId: string): Promise<any> {
  const rows = await db(
    `automation_devices?select=*&id=eq.${encodeURIComponent(deviceId)}&limit=1`,
  );
  if (!Array.isArray(rows) || !rows.length) {
    throw new HttpError(404, "Dispositivo não encontrado.");
  }
  return rows[0];
}

// --- Ações de usuário da fase 4 (login + membro) ---

async function actionWeatherSearch(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const houseId = requireUuid(payload.house_id, "Casa");
  await requireMember(user, houseId, { writer: false }); // leitura
  const query = typeof payload.query === "string"
    ? payload.query.trim().slice(0, 80)
    : "";
  if (query.length < 2) {
    throw new HttpError(400, "Digite pelo menos 2 letras da cidade.");
  }
  const url = "https://geocoding-api.open-meteo.com/v1/search?name=" +
    `${encodeURIComponent(query)}&count=6&language=pt&format=json`;
  const res = await fetchJsonSafe(url);
  if (!res.ok || !res.data || typeof res.data !== "object") {
    throw new HttpError(502, "Busca de cidade indisponível agora.");
  }
  const results = Array.isArray((res.data as any).results)
    ? (res.data as any).results.slice(0, 6).map((r: any) => ({
      name: [r.name, r.admin1, r.country].filter(Boolean).join(", "),
      latitude: weatherNum(r.latitude),
      longitude: weatherNum(r.longitude),
    })).filter((r: any) => r.latitude !== null && r.longitude !== null)
    : [];
  return jsonResponse(req, 200, { ok: true, results });
}

async function actionWeatherNow(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const houseId = requireUuid(payload.house_id, "Casa");
  await requireMember(user, houseId, { writer: false }); // leitura
  const row = await getWeatherConfigRow(houseId);
  const override = payload.config !== undefined && payload.config !== null;
  const config = override
    ? sanitizeWeatherConfig(payload.config)
    : row.config;
  const reading = await fetchWeatherReading(houseId, config, {
    force: payload.force === true || override,
    cached: override ? null : row.last_reading,
  });
  if (!override && !row.tableMissing) {
    await saveWeatherCache(houseId, config, reading);
  }
  return jsonResponse(req, 200, {
    ok: true,
    reading,
    config,
    table_missing: row.tableMissing,
  });
}

async function actionSetWeatherSecret(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const houseId = requireUuid(payload.house_id, "Casa");
  await requireMember(user, houseId);
  const kind = payload.kind;
  if (kind === "weather_api_key") {
    const provider = payload.provider;
    if (provider !== "openweather" && provider !== "weatherapi") {
      throw new HttpError(400, "Provedor inválido para chave.");
    }
    const secret = typeof payload.secret === "string"
      ? payload.secret.trim()
      : "";
    if (secret.length < 8 || secret.length > 300) {
      throw new HttpError(400, "Chave inválida.");
    }
    await setPhase4Secret(houseId, kind, provider, secret);
    return jsonResponse(req, 200, { ok: true });
  }
  if (kind === "weather_custom_url") {
    const siteId = typeof payload.site_id === "string" ? payload.site_id : "";
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(siteId)) {
      throw new HttpError(400, "Site personalizado inválido.");
    }
    const validation = validateWebhookUrl(payload.url);
    if (!validation.ok) throw new HttpError(400, validation.error);
    await setPhase4Secret(houseId, kind, siteId, validation.url.href);
    return jsonResponse(req, 200, { ok: true });
  }
  throw new HttpError(400, "Tipo de segredo inválido.");
}

async function actionDeleteWeatherSecret(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const houseId = requireUuid(payload.house_id, "Casa");
  await requireMember(user, houseId);
  const kind = payload.kind;
  if (kind === "weather_api_key") {
    const provider = payload.provider;
    if (provider !== "openweather" && provider !== "weatherapi") {
      throw new HttpError(400, "Provedor inválido.");
    }
    await deletePhase4Secret(houseId, kind, provider);
    return jsonResponse(req, 200, { ok: true });
  }
  if (kind === "weather_custom_url") {
    const siteId = typeof payload.site_id === "string" ? payload.site_id : "";
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(siteId)) {
      throw new HttpError(400, "Site personalizado inválido.");
    }
    await deletePhase4Secret(houseId, kind, siteId);
    return jsonResponse(req, 200, { ok: true });
  }
  throw new HttpError(400, "Tipo de segredo inválido.");
}

async function actionPhase4Status(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const houseId = requireUuid(payload.house_id, "Casa");
  await requireMember(user, houseId, { writer: false }); // leitura
  try {
    const rows = await db(
      `automation_phase4_secrets?select=kind,ref_id` +
        `&house_id=eq.${encodeURIComponent(houseId)}&limit=200`,
    );
    const list = Array.isArray(rows) ? rows : [];
    const refs = (kind: string) =>
      list.filter((r: any) => r.kind === kind).map((r: any) => String(r.ref_id));
    return jsonResponse(req, 200, {
      ok: true,
      table_missing: false,
      api_key_providers: refs("weather_api_key"),
      custom_url_site_ids: refs("weather_custom_url"),
      sensor_token_device_ids: refs("sensor_token_hash"),
      sensor_poll_device_ids: refs("sensor_poll"),
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      return jsonResponse(req, 200, {
        ok: true,
        table_missing: true,
        api_key_providers: [],
        custom_url_site_ids: [],
        sensor_token_device_ids: [],
        sensor_poll_device_ids: [],
      });
    }
    throw err;
  }
}

async function actionCreateSensorToken(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const deviceId = requireUuid(payload.device_id, "Dispositivo");
  const device = await getDeviceRow(deviceId);
  await requireMember(user, device.house_id);
  if (device.role === "acionador") {
    throw new HttpError(
      400,
      "Este dispositivo é só acionador. Mude o papel para exibidor ou ambos antes de gerar a chave do sensor.",
    );
  }
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = "emo_sensor_" + bytesToBase64(bytes)
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await setPhase4Secret(
    device.house_id,
    "sensor_token_hash",
    device.id,
    await sha256Hex(token),
  );
  try {
    await db(`automation_devices?id=eq.${encodeURIComponent(device.id)}`, {
      method: "PATCH",
      prefer: "return=minimal",
      body: { ingest_enabled: true },
    });
  } catch { /* coluna da fase 4 ainda não existe */ }
  return jsonResponse(req, 200, {
    ok: true,
    // Mostrada uma única vez, só nesta resposta ao membro logado.
    token,
    device_id: device.id,
    endpoint: `${supabaseBase()}/functions/v1/emohouse-automacoes`,
    header_name: "x-emohouse-sensor-token",
  });
}

async function actionDeleteSensorToken(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const deviceId = requireUuid(payload.device_id, "Dispositivo");
  const device = await getDeviceRow(deviceId);
  await requireMember(user, device.house_id);
  await deletePhase4Secret(device.house_id, "sensor_token_hash", device.id);
  try {
    await db(`automation_devices?id=eq.${encodeURIComponent(device.id)}`, {
      method: "PATCH",
      prefer: "return=minimal",
      body: { ingest_enabled: false },
    });
  } catch { /* coluna da fase 4 ainda não existe */ }
  return jsonResponse(req, 200, { ok: true });
}

async function actionSetSensorPoll(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const deviceId = requireUuid(payload.device_id, "Dispositivo");
  const device = await getDeviceRow(deviceId);
  await requireMember(user, device.house_id);
  if (device.role === "acionador") {
    throw new HttpError(
      400,
      "Este dispositivo é só acionador. Mude o papel para exibidor ou ambos antes do polling.",
    );
  }
  const validation = validateWebhookUrl(payload.url);
  if (!validation.ok) throw new HttpError(400, validation.error);
  const readingType = typeof payload.reading_type === "string" &&
      SENSOR_METRICS.includes(payload.reading_type)
    ? payload.reading_type
    : "temperatura";
  const path = typeof payload.path === "string"
    ? payload.path.trim().slice(0, 200)
    : "";
  if (path && !/^[a-zA-Z0-9_.-]+$/.test(path)) {
    throw new HttpError(400, "Caminho JSON inválido.");
  }
  await setPhase4Secret(
    device.house_id,
    "sensor_poll",
    device.id,
    JSON.stringify({ url: validation.url.href, reading_type: readingType, path }),
  );
  return jsonResponse(req, 200, { ok: true });
}

async function actionDeleteSensorPoll(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const deviceId = requireUuid(payload.device_id, "Dispositivo");
  const device = await getDeviceRow(deviceId);
  await requireMember(user, device.house_id);
  await deletePhase4Secret(device.house_id, "sensor_poll", device.id);
  return jsonResponse(req, 200, { ok: true });
}

async function actionDeletePhase4Secrets(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  const houseId = requireUuid(payload.house_id, "Casa");
  await requireMember(user, houseId);
  const scope = payload.scope;
  const del = async (filter: string) => {
    try {
      await db(
        `automation_phase4_secrets?house_id=eq.${encodeURIComponent(houseId)}&${filter}`,
        { method: "DELETE", prefer: "return=minimal" },
      );
    } catch (err) {
      if (!isMissingTableError(err)) throw err;
    }
  };
  if (scope === "weather") {
    await del("kind=in.(weather_api_key,weather_custom_url)");
  } else if (scope === "sensor") {
    const ids = Array.isArray(payload.device_ids)
      ? payload.device_ids.filter((x: unknown) =>
        typeof x === "string" && UUID_RE.test(x)
      ).slice(0, 200)
      : [];
    if (ids.length) {
      await del(
        `kind=in.(sensor_token_hash,sensor_poll)&ref_id=in.(${ids.join(",")})`,
      );
    } else {
      await del("kind=in.(sensor_token_hash,sensor_poll)");
    }
  } else if (scope === "all") {
    await del("kind=neq.__none__");
  } else {
    throw new HttpError(400, "Escopo inválido.");
  }
  return jsonResponse(req, 200, { ok: true });
}

// --- Ingestão do sensor (sem login; chave própria do dispositivo) ---

async function actionSensorIngest(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const deviceId = requireUuid(payload.device_id, "Dispositivo");
  if (!checkSensorRateLimit(deviceId)) {
    throw new HttpError(429, "Muitas leituras seguidas. Aguarde um minuto.");
  }
  const token = req.headers.get("x-emohouse-sensor-token") ??
    (typeof payload.token === "string" ? payload.token : "") ??
    "";
  if (!token || token.length > 200) {
    throw new HttpError(401, "Chave do sensor ausente ou inválida.");
  }
  const device = await getDeviceRow(deviceId).catch(() => {
    throw new HttpError(401, "Chave do sensor ausente ou inválida.");
  });
  let storedHash: string | null = null;
  try {
    storedHash = await getPhase4Secret(
      device.house_id,
      "sensor_token_hash",
      device.id,
    );
  } catch (err) {
    if (isMissingTableError(err)) {
      throw new HttpError(
        503,
        "Falta rodar o SQL da fase 4 (schema-supabase-automacoes-fase4.sql).",
      );
    }
    throw err;
  }
  if (!storedHash || !(await safeEqual(await sha256Hex(token), storedHash))) {
    throw new HttpError(401, "Chave do sensor ausente ou inválida.");
  }
  if (device.role === "acionador") {
    throw new HttpError(400, "Dispositivo não é exibidor de informações.");
  }
  const incoming: Record<string, unknown> = {};
  const readingsObj = payload.readings && typeof payload.readings === "object" &&
      !Array.isArray(payload.readings)
    ? payload.readings as Record<string, unknown>
    : {};
  for (const type of [...SENSOR_METRICS, "estado"]) {
    if (readingsObj[type] !== undefined) incoming[type] = readingsObj[type];
    else if (payload[type] !== undefined) incoming[type] = payload[type];
  }
  // Sensor que reporta em décimos (ex.: 245 = 24,5 ºC): escala opcional.
  const escala = parseReadingNumber(payload.escala_temperatura);
  if (escala && escala > 1 && incoming.temperatura !== undefined) {
    const raw = parseReadingNumber(incoming.temperatura);
    if (raw !== null) incoming.temperatura = raw / escala;
  }
  if (!Object.keys(incoming).length) {
    throw new HttpError(
      400,
      "Nenhuma leitura no pedido. Envie temperatura, umidade, luminosidade ou estado.",
    );
  }
  const result = await applySensorReadings(
    device,
    incoming,
    "sensor (SEQUEmatic)",
    Date.now() + 60000,
  );
  if (!result.updated.length) {
    throw new HttpError(400, "Leitura fora da faixa aceita ou inválida.");
  }
  return jsonResponse(req, 200, {
    ok: true,
    updated: result.updated,
    fired: result.fired,
  });
}

/**
 * Polling de variável/endereço do sensor (ex.: variável do SEQUEmatic
 * que devolve o número em texto, ou JSON com caminho). Roda no
 * run_due, no máximo a cada 5 minutos por dispositivo.
 */
async function pollSensorDevices(deadlineMs: number): Promise<number> {
  let secrets: any[] = [];
  try {
    secrets = await db(
      "automation_phase4_secrets?select=house_id,ref_id,secret" +
        "&kind=eq.sensor_poll&limit=20",
    );
  } catch {
    return 0; // sem a tabela da fase 4, nada a fazer
  }
  let polled = 0;
  for (const row of Array.isArray(secrets) ? secrets : []) {
    if (Date.now() > deadlineMs) break;
    let cfg: { url?: string; reading_type?: string; path?: string };
    try {
      cfg = JSON.parse(String(row.secret));
    } catch {
      continue;
    }
    if (!cfg.url) continue;
    let device: any;
    try {
      device = await getDeviceRow(String(row.ref_id));
    } catch {
      continue;
    }
    if (device.house_id !== row.house_id || device.role === "acionador") {
      continue;
    }
    const readingType = cfg.reading_type && SENSOR_METRICS.includes(cfg.reading_type)
      ? cfg.reading_type
      : "temperatura";
    const existing = (Array.isArray(device.readings) ? device.readings : [])
      .find((r: any) => r.type === readingType);
    const lastAt = existing?.updated_at
      ? Date.parse(existing.updated_at)
      : NaN;
    if (
      existing?.source === "sensor" && Number.isFinite(lastAt) &&
      Date.now() - lastAt < SENSOR_POLL_MS
    ) {
      continue;
    }
    const res = await fetchJsonSafe(cfg.url);
    if (!res.ok) continue;
    const rawValue = cfg.path
      ? parseJsonPath(res.data, cfg.path)
      : (typeof res.data === "string" ? res.data.trim() : res.data);
    const value = parseReadingNumber(rawValue);
    if (value === null) continue;
    await applySensorReadings(
      device,
      { [readingType]: value },
      "polling do sensor",
      deadlineMs,
    );
    polled++;
  }
  return polled;
}

// ---------------------------------------------------------------------
// Ação do cron: executa as rotinas vencidas
// ---------------------------------------------------------------------

async function actionRunDue(req: Request): Promise<Response> {
  const cronSecret = envGet("EMOHOUSE_CRON_SECRET");
  if (!cronSecret) {
    throw new HttpError(503, "Agendamento não configurado no servidor.");
  }
  const provided = req.headers.get("x-emohouse-cron-secret") ?? "";
  if (!provided || !(await safeEqual(provided, cronSecret))) {
    throw new HttpError(401, "Não autorizado.");
  }

  const now = new Date();
  // Teto total da chamada: o que não couber fica para o próximo minuto
  // (continua vencido e é pego na chamada seguinte, sem duplicar).
  const deadlineMs = Date.now() + 110000;
  const routines = await db(
    `automation_routines?select=*&enabled=eq.true` +
      `&next_run_at=lte.${encodeURIComponent(now.toISOString())}` +
      `&order=next_run_at.asc&limit=20`,
  );
  const results: Array<Record<string, unknown>> = [];
  if (!Array.isArray(routines)) {
    return jsonResponse(req, 200, { ok: true, processed: 0, results });
  }

  // Fase 4: polling de sensor (máx. a cada 5 min por dispositivo) e
  // leitura do clima uma vez por casa (cache de 12 min no servidor).
  await pollSensorDevices(deadlineMs).catch(() => 0);
  const weatherByHouse = new Map<
    string,
    { reading?: WeatherReading; config?: WeatherConfig; error?: string }
  >();
  for (const routine of routines) {
    const sch = (routine.schedule ?? {}) as Schedule;
    if (sch.type !== "trigger") continue;
    const trigger = sanitizeTrigger(sch.trigger);
    if (!trigger || trigger.kind !== "weather") continue;
    if (weatherByHouse.has(routine.house_id)) continue;
    try {
      const row = await getWeatherConfigRow(routine.house_id);
      if (row.tableMissing) {
        weatherByHouse.set(routine.house_id, {
          error: "falta o SQL da fase 4 (schema-supabase-automacoes-fase4.sql)",
        });
        continue;
      }
      const reading = await fetchWeatherReading(routine.house_id, row.config, {
        cached: row.last_reading,
      });
      if (reading.fetched_at !== row.last_reading?.fetched_at) {
        await saveWeatherCache(routine.house_id, row.config, reading);
      }
      weatherByHouse.set(routine.house_id, { reading, config: row.config });
    } catch (err) {
      weatherByHouse.set(routine.house_id, {
        error: err instanceof Error ? err.message : "clima indisponível",
      });
    }
  }

  for (const routine of routines) {
    if (Date.now() > deadlineMs) break;
    const schedule = (routine.schedule ?? {}) as Schedule;
    if (schedule.type === "trigger") {
      const trigger = sanitizeTrigger(schedule.trigger);
      const runsDoneT = Number(routine.runs_done) || 0;
      const hasMaxT = routine.max_runs !== null &&
        routine.max_runs !== undefined &&
        Number.isFinite(Number(routine.max_runs));
      const exhaustedT = hasMaxT && runsDoneT >= Number(routine.max_runs);
      const periodEnded = schedule.to
        ? (() => {
          const p = zonedParts(now, DEFAULT_TIMEZONE);
          const key = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
          return key > String(schedule.to);
        })()
        : false;
      const nextEval = new Date(now.getTime() + 60000);
      // Reivindica a avaliação (mesma trava das rotinas por horário):
      // só avança quem trocar o next_run_at que estava lá.
      const claimedT = await db(
        `automation_routines?id=eq.${encodeURIComponent(routine.id)}` +
          `&enabled=eq.true&next_run_at=eq.${encodeURIComponent(routine.next_run_at)}`,
        {
          method: "PATCH",
          prefer: "return=representation",
          body: {
            next_run_at: !trigger || exhaustedT || periodEnded
              ? null
              : nextEval.toISOString(),
            enabled: !!trigger && !exhaustedT && !periodEnded,
          },
        },
      );
      if (!Array.isArray(claimedT) || claimedT.length === 0) continue;
      if (!trigger) {
        results.push({
          routine_id: routine.id,
          success: false,
          message: "Gatilho inválido; rotina desligada.",
        });
        continue;
      }
      if (exhaustedT || periodEnded) {
        results.push({
          routine_id: routine.id,
          success: false,
          message: exhaustedT
            ? "Limite de execuções já atingido; rotina desligada."
            : "Período da rotina acabou; rotina desligada.",
        });
        continue;
      }
      try {
        if (trigger.kind === "weather") {
          const weather = weatherByHouse.get(routine.house_id);
          if (!weather?.reading) {
            // Provedor fora do ar: tenta de novo em 5 minutos, sem
            // disparar e sem contar execução.
            await db(
              `automation_routines?id=eq.${encodeURIComponent(routine.id)}`,
              {
                method: "PATCH",
                prefer: "return=minimal",
                body: {
                  next_run_at: new Date(now.getTime() + 5 * 60000).toISOString(),
                },
              },
            ).catch(() => null);
            results.push({
              routine_id: routine.id,
              success: false,
              message: weather?.error ?? "Clima indisponível agora.",
            });
            continue;
          }
          const reading = weather.reading;
          const outcome = await evaluateTriggerRoutine(
            routine,
            trigger,
            weatherMetricValue(reading, trigger.metric),
            `clima:${reading.provider}:${reading.fetched_at}`,
            reading.fetched_at,
            `${reading.city_name} via ${reading.provider_label}`,
            deadlineMs,
          );
          results.push({
            routine_id: routine.id,
            success: outcome.fired ? !!outcome.success : true,
            fired: outcome.fired,
            message: outcome.fired
              ? outcome.reason
              : `Gatilho de clima avaliado: ${outcome.reason}.`,
          });
        } else {
          const device = await getDeviceRow(String(trigger.device_id))
            .catch(() => null);
          if (!device || device.house_id !== routine.house_id) {
            results.push({
              routine_id: routine.id,
              success: false,
              message: "Sensor do gatilho não encontrado.",
            });
            continue;
          }
          const reading = (Array.isArray(device.readings)
            ? device.readings
            : []).find((r: any) => r.type === trigger.metric);
          const value = parseReadingNumber(reading?.value);
          const updatedAt = reading?.updated_at
            ? Date.parse(reading.updated_at)
            : NaN;
          const stale = value === null || !Number.isFinite(updatedAt) ||
            now.getTime() - updatedAt > trigger.stale_minutes * 60000;
          const outcome = await evaluateTriggerRoutine(
            routine,
            trigger,
            value,
            `${device.id}:${trigger.metric}:${reading?.updated_at ?? "sem"}`,
            reading?.updated_at ?? null,
            `${device.name} (${reading?.source === "sensor" ? "sensor" : "manual"})`,
            deadlineMs,
            stale
              ? {
                staleReason: value === null
                  ? "sensor sem leitura ainda"
                  : "leitura do sensor velha/offline",
              }
              : {},
          );
          results.push({
            routine_id: routine.id,
            success: outcome.fired ? !!outcome.success : true,
            fired: outcome.fired,
            message: outcome.fired
              ? outcome.reason
              : `Gatilho de sensor avaliado: ${outcome.reason}.`,
          });
        }
      } catch {
        results.push({
          routine_id: routine.id,
          success: false,
          message: "Falha ao avaliar o gatilho; tenta de novo no próximo minuto.",
        });
      }
      continue;
    }
    const scheduleError = validateSchedule(schedule);
    const runsDone = Number(routine.runs_done) || 0;
    const runsAfter = runsDone + 1;
    const hasMaxRuns =
      routine.max_runs !== null && routine.max_runs !== undefined &&
      Number.isFinite(Number(routine.max_runs));
    // Já esgotou antes desta chamada (ex.: max_runs baixado na edição):
    // desliga sem executar de novo.
    const alreadyExhausted = hasMaxRuns && runsDone >= Number(routine.max_runs);
    const exhaustedByRuns = hasMaxRuns && runsAfter >= Number(routine.max_runs);
    const next = scheduleError || alreadyExhausted
      ? null
      : computeNextRun(schedule, now);
    const enabledAfter = !scheduleError && !alreadyExhausted &&
      !exhaustedByRuns && next !== null;

    // Reivindica a rotina ANTES de executar: só avança quem conseguir
    // trocar o next_run_at que estava lá. Se outra chamada do cron já
    // pegou, o PATCH não casa com nada e a gente pula. O preço: se a
    // função cair no meio, aquela execução se perde em vez de duplicar
    // (para ligar/desligar ar, não duplicar é o lado certo de errar).
    const claimed = await db(
      `automation_routines?id=eq.${encodeURIComponent(routine.id)}` +
        `&enabled=eq.true&next_run_at=eq.${encodeURIComponent(routine.next_run_at)}`,
      {
        method: "PATCH",
        prefer: "return=representation",
        body: {
          next_run_at: enabledAfter && next ? next.toISOString() : null,
          enabled: enabledAfter,
          // Esgotada antes da hora: não conta execução nem carimba
          // last_run_at, só desliga (enabled=false, next_run_at=null).
          last_run_at: alreadyExhausted
            ? (routine.last_run_at ?? null)
            : now.toISOString(),
          runs_done: alreadyExhausted ? runsDone : runsAfter,
        },
      },
    );
    if (!Array.isArray(claimed) || claimed.length === 0) continue;

    if (scheduleError) {
      results.push({
        routine_id: routine.id,
        success: false,
        message: "Agendamento inválido; rotina desligada.",
      });
      continue;
    }
    if (alreadyExhausted) {
      results.push({
        routine_id: routine.id,
        success: false,
        message: "Limite de execuções já atingido; rotina desligada.",
      });
      continue;
    }

    const actorName = `Rotina: ${routine.name}`;
    let result: CallResult;
    try {
      if (routine.target_type === "scene") {
        result = await executeScene(
          routine.target_id,
          routine.house_id,
          "rotina",
          actorName,
          deadlineMs,
        );
        if (result.message === "Cena não encontrada.") {
          await recordHistory({
            house_id: routine.house_id,
            command_id: null,
            device_name: null,
            command_name: null,
            actor_name: actorName,
            origin: "rotina",
            success: false,
            message: "Alvo da rotina não encontrado.",
          });
        }
      } else {
        const command = await getCommand(routine.target_id);
        if (command.house_id !== routine.house_id) {
          throw new HttpError(404, "Comando não encontrado.");
        }
        const remaining = Math.max(1000, deadlineMs - Date.now());
        result = await executeLoadedCommand(
          command,
          "rotina",
          actorName,
          Math.min(10000, remaining),
        );
      }
    } catch {
      await recordHistory({
        house_id: routine.house_id,
        command_id: routine.target_type === "command" ? routine.target_id : null,
        device_name: null,
        command_name: null,
        actor_name: actorName,
        origin: "rotina",
        success: false,
        message: "Alvo da rotina não encontrado.",
      });
      result = {
        success: false,
        status: null,
        message: "Alvo da rotina não encontrado.",
      };
    }
    results.push({
      routine_id: routine.id,
      success: result.success,
      message: result.message,
    });
  }

  return jsonResponse(req, 200, {
    ok: true,
    processed: results.length,
    results,
  });
}


// ---------------------------------------------------------------------
// Backup protegido por senha (fase 3)
// O desenho preserva a regra do cofre: webhook nunca volta em texto ao
// navegador. Na exportação, a função cifra os segredos da casa com a
// chave derivada da senha enviada só nesta requisição autenticada de
// membro e devolve apenas o bloco cifrado. Na importação, o bloco e a
// senha voltam à função, que abre aqui dentro e grava direto no cofre.
// A senha nunca é persistida nem logada; erros nunca trazem valores.
// ---------------------------------------------------------------------

const PBKDF2_ITERATIONS = 310000;

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}

function base64ToBytes(text: unknown, label: string, maxBytes: number): Uint8Array {
  if (typeof text !== "string" || text.length === 0 || text.length > maxBytes * 2) {
    throw new HttpError(400, `Bloco protegido inválido (${label}).`);
  }
  let bin: string;
  try {
    bin = atob(text);
  } catch {
    throw new HttpError(400, `Bloco protegido inválido (${label}).`);
  }
  if (bin.length > maxBytes) {
    throw new HttpError(400, `Bloco protegido inválido (${label}).`);
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveBackupKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function requireBackupPassword(payload: Record<string, unknown>): string {
  const password = payload.password;
  if (typeof password !== "string" || password.length < 8 || password.length > 200) {
    throw new HttpError(400, "Senha do backup inválida (pelo menos 8 caracteres).");
  }
  return password;
}

// Freio extra para as ações com senha: 10 por minuto por usuário.
const passwordHits = new Map<string, number[]>();
function checkPasswordRateLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (passwordHits.get(userId) ?? []).filter((t) => now - t < 60000);
  if (recent.length >= 10) {
    passwordHits.set(userId, recent);
    return false;
  }
  recent.push(now);
  passwordHits.set(userId, recent);
  return true;
}

async function actionExportProtected(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  if (!checkPasswordRateLimit(user.id)) {
    throw new HttpError(429, "Muitas tentativas seguidas. Aguarde um minuto.");
  }
  const houseId = requireUuid(payload.house_id, "Casa");
  const password = requireBackupPassword(payload);
  await requireMember(user, houseId);
  const commands = await db(
    `automation_commands?select=id,method&house_id=eq.${encodeURIComponent(houseId)}&limit=1000`,
  );
  const methodById = new Map<string, string>();
  if (Array.isArray(commands)) {
    for (const c of commands) methodById.set(String(c.id), String(c.method ?? "GET"));
  }
  const secrets = await db(
    `automation_command_secrets?select=command_id,url,body` +
      `&house_id=eq.${encodeURIComponent(houseId)}&limit=1000`,
  );
  const list = (Array.isArray(secrets) ? secrets : [])
    .filter((row) => methodById.has(String(row.command_id)))
    .map((row) => ({
      command_id: String(row.command_id),
      url: String(row.url ?? ""),
      body: row.body === null || row.body === undefined ? "" : String(row.body),
      method: methodById.get(String(row.command_id)) ?? "GET",
    }));
  // Fase 4: chaves do clima, endereços de sites personalizados, hash
  // da chave do sensor e polling também só saem cifrados aqui dentro.
  let phase4List: Array<Record<string, string>> = [];
  try {
    const rows = await db(
      `automation_phase4_secrets?select=kind,ref_id,secret` +
        `&house_id=eq.${encodeURIComponent(houseId)}&limit=200`,
    );
    phase4List = (Array.isArray(rows) ? rows : []).map((row: any) => ({
      kind: String(row.kind),
      ref_id: String(row.ref_id),
      secret: String(row.secret),
    }));
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }
  const plain = JSON.stringify({
    version: 2,
    exported_at: new Date().toISOString(),
    secrets: list,
    phase4_secrets: phase4List,
  });
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(password, salt, PBKDF2_ITERATIONS);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plain),
  );
  return jsonResponse(req, 200, {
    ok: true,
    protected_secrets: {
      format: "emohouse-automacoes-protegido",
      version: 1,
      kdf: "PBKDF2-SHA256",
      iterations: PBKDF2_ITERATIONS,
      cipher: "AES-GCM-256",
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipher)),
      count: list.length + phase4List.length,
      command_count: list.length,
      phase4_count: phase4List.length,
    },
  });
}

async function actionImportProtected(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const user = await requireUser(req);
  if (!checkPasswordRateLimit(user.id)) {
    throw new HttpError(429, "Muitas tentativas seguidas. Aguarde um minuto.");
  }
  const houseId = requireUuid(payload.house_id, "Casa");
  const password = requireBackupPassword(payload);
  await requireMember(user, houseId);
  const block = payload.protected_secrets as Record<string, unknown> | null;
  if (!block || typeof block !== "object" || Array.isArray(block)) {
    throw new HttpError(400, "Arquivo sem bloco protegido válido.");
  }
  const iterations = Number(block.iterations);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) {
    throw new HttpError(400, "Bloco protegido inválido (iterações).");
  }
  const salt = base64ToBytes(block.salt, "sal", 64);
  const iv = base64ToBytes(block.iv, "iv", 32);
  const ciphertext = base64ToBytes(block.ciphertext, "conteúdo", 400000);
  const rawMap = payload.command_id_map as Record<string, unknown> | null;
  if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) {
    throw new HttpError(400, "Mapa de comandos inválido.");
  }
  const entries = Object.entries(rawMap);
  if (entries.length > 1000) throw new HttpError(400, "Mapa de comandos grande demais.");
  const idMap = new Map<string, string>();
  for (const [oldId, newId] of entries) {
    if (UUID_RE.test(oldId) && typeof newId === "string" && UUID_RE.test(newId)) {
      idMap.set(oldId, newId);
    }
  }
  const key = await deriveBackupKey(password, salt, iterations);
  let plainText: string;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    );
    plainText = new TextDecoder().decode(plain);
  } catch {
    throw new HttpError(400, "Senha incorreta ou arquivo protegido danificado. Nada foi importado do cofre.");
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(plainText);
  } catch {
    throw new HttpError(400, "Bloco protegido danificado. Nada foi importado do cofre.");
  }
  const list = Array.isArray(parsed.secrets) ? parsed.secrets : [];
  if (list.length > 1000) throw new HttpError(400, "Bloco protegido grande demais.");
  let imported = 0;
  let skipped = 0;
  const commandIds: string[] = [];
  for (const item of list as Array<Record<string, unknown>>) {
    const oldId = typeof item?.command_id === "string" ? item.command_id : "";
    const newId = idMap.get(oldId);
    if (!newId) { skipped++; continue; }
    let command: CommandRow;
    try {
      command = await getCommand(newId);
    } catch {
      skipped++;
      continue;
    }
    if (command.house_id !== houseId) { skipped++; continue; }
    const urlValidation = validateWebhookUrl(item.url);
    const mb = validateMethodBody(item.method ?? command.method, item.body);
    if (!urlValidation.ok || !mb.ok) { skipped++; continue; }
    await db("automation_command_secrets?on_conflict=command_id", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: {
        command_id: command.id,
        house_id: houseId,
        url: urlValidation.url.href,
        body: mb.body,
        updated_at: new Date().toISOString(),
      },
    });
    await db(`automation_commands?id=eq.${encodeURIComponent(command.id)}`, {
      method: "PATCH",
      prefer: "return=minimal",
      body: { method: mb.method, has_secret: true },
    });
    imported++;
    commandIds.push(command.id);
  }
  // Fase 4: segredos do clima/sensor voltam direto ao cofre. Sensor
  // usa o mapa de dispositivos; clima só entra se a tela disser que a
  // configuração do clima do arquivo foi importada (weather_import).
  const phase4List = Array.isArray(parsed.phase4_secrets)
    ? parsed.phase4_secrets
    : [];
  const rawDeviceMap = payload.device_id_map as
    | Record<string, unknown>
    | null;
  const deviceMap = new Map<string, string>();
  if (rawDeviceMap && typeof rawDeviceMap === "object") {
    for (const [oldId, newId] of Object.entries(rawDeviceMap)) {
      if (UUID_RE.test(oldId) && typeof newId === "string" && UUID_RE.test(newId)) {
        deviceMap.set(oldId, newId);
      }
    }
  }
  const weatherImport = payload.weather_import === true;
  let phase4Imported = 0;
  const sensorDeviceIds: string[] = [];
  for (const item of phase4List as Array<Record<string, unknown>>) {
    const kind = typeof item?.kind === "string" ? item.kind : "";
    const refId = typeof item?.ref_id === "string" ? item.ref_id : "";
    const secret = typeof item?.secret === "string" ? item.secret : "";
    if (!secret || secret.length > 4096) { skipped++; continue; }
    try {
      if (kind === "weather_api_key" &&
          (refId === "openweather" || refId === "weatherapi")) {
        if (!weatherImport) { skipped++; continue; }
        await setPhase4Secret(houseId, kind, refId, secret);
        phase4Imported++;
      } else if (kind === "weather_custom_url" &&
          /^[a-zA-Z0-9-]{1,64}$/.test(refId)) {
        if (!weatherImport) { skipped++; continue; }
        const validation = validateWebhookUrl(secret);
        if (!validation.ok) { skipped++; continue; }
        await setPhase4Secret(houseId, kind, refId, validation.url.href);
        phase4Imported++;
      } else if (kind === "sensor_token_hash" || kind === "sensor_poll") {
        const newDeviceId = deviceMap.get(refId);
        if (!newDeviceId) { skipped++; continue; }
        const device = await getDeviceRow(newDeviceId).catch(() => null);
        if (!device || device.house_id !== houseId) { skipped++; continue; }
        if (kind === "sensor_poll") {
          let cfg: { url?: string };
          try { cfg = JSON.parse(secret); } catch { skipped++; continue; }
          if (!cfg.url || !validateWebhookUrl(cfg.url).ok) {
            skipped++;
            continue;
          }
        }
        await setPhase4Secret(houseId, kind, newDeviceId, secret);
        phase4Imported++;
        if (kind === "sensor_token_hash") {
          sensorDeviceIds.push(newDeviceId);
          try {
            await db(
              `automation_devices?id=eq.${encodeURIComponent(newDeviceId)}`,
              {
                method: "PATCH",
                prefer: "return=minimal",
                body: { ingest_enabled: true },
              },
            );
          } catch { /* coluna da fase 4 ainda não existe */ }
        }
      } else {
        skipped++;
      }
    } catch {
      skipped++;
    }
  }
  return jsonResponse(req, 200, {
    ok: true,
    imported,
    skipped,
    command_ids: commandIds,
    phase4_imported: phase4Imported,
    sensor_device_ids: sensorDeviceIds,
  });
}

// ---------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------

async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  let action = "";
  try {
    if (req.method !== "POST") {
      throw new HttpError(405, "Método não aceito.");
    }
    const raw = await req.text();
    if (raw.length > 524288) throw new HttpError(413, "Pedido grande demais.");
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(raw || "{}");
    } catch {
      throw new HttpError(400, "Pedido inválido.");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new HttpError(400, "Pedido inválido.");
    }
    action = typeof payload.action === "string" ? payload.action : "";
    switch (action) {
      case "health":
        return jsonResponse(req, 200, { ok: true, service: "emohouse-automacoes" });
      case "set_secret":
        return await actionSetSecret(req, payload);
      case "delete_secret":
        return await actionDeleteSecret(req, payload);
      case "execute":
        return await actionExecute(req, payload);
      case "test":
        return await actionTest(req, payload);
      case "run_due":
        return await actionRunDue(req);
      case "export_protected_secrets":
        return await actionExportProtected(req, payload);
      case "import_protected_secrets":
        return await actionImportProtected(req, payload);
      case "weather_search":
        return await actionWeatherSearch(req, payload);
      case "weather_now":
        return await actionWeatherNow(req, payload);
      case "set_weather_secret":
        return await actionSetWeatherSecret(req, payload);
      case "delete_weather_secret":
        return await actionDeleteWeatherSecret(req, payload);
      case "phase4_status":
        return await actionPhase4Status(req, payload);
      case "create_sensor_token":
        return await actionCreateSensorToken(req, payload);
      case "delete_sensor_token":
        return await actionDeleteSensorToken(req, payload);
      case "set_sensor_poll":
        return await actionSetSensorPoll(req, payload);
      case "delete_sensor_poll":
        return await actionDeleteSensorPoll(req, payload);
      case "delete_phase4_secrets":
        return await actionDeletePhase4Secrets(req, payload);
      case "sensor_ingest":
        return await actionSensorIngest(req, payload);
      default:
        throw new HttpError(400, "Ação desconhecida.");
    }
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse(req, err.status, { ok: false, error: err.message });
    }
    console.error("erro inesperado", action || "(sem ação)");
    return jsonResponse(req, 500, {
      ok: false,
      error: "Erro inesperado no servidor. Tente de novo.",
    });
  }
}

if (deno?.serve) {
  deno.serve(handler);
}
