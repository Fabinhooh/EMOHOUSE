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
  if (s.type !== "once" && s.type !== "weekly" && s.type !== "interval") {
    return "Agendamento inválido.";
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
      "authorization, x-client-info, apikey, content-type, x-emohouse-cron-secret",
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

/** Confere que o usuário é da casa e devolve o nome para o histórico. */
async function requireMember(user: UserInfo, houseId: string): Promise<string> {
  // Lê o vínculo com o JWT do próprio usuário (a RLS de house_members já
  // deixa cada um ver os próprios vínculos, como a tela faz). Assim não
  // dependemos de grant da chave de serviço nessa tabela antiga.
  const base = supabaseBase();
  const res = await fetch(
    `${base}/rest/v1/house_members?select=display_name` +
      `&house_id=eq.${encodeURIComponent(houseId)}` +
      `&user_id=eq.${encodeURIComponent(user.id)}&limit=1`,
    { headers: { "apikey": publishableKey(), "Authorization": `Bearer ${user.token}` } },
  );
  if (!res.ok) {
    let code = "";
    try { code = String((await res.json())?.code ?? ""); } catch { /* sem JSON */ }
    console.error("erro ao conferir vínculo", res.status, code);
    throw new HttpError(502, "Falha ao acessar o banco de dados" +
      (code ? ` (${code})` : ` (HTTP ${res.status})`) + ".");
  }
  const rows = await res.json().catch(() => null);
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new HttpError(403, "Você não faz parte desta casa.");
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
  opts: { updateLast?: boolean } = {},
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
    message: result.message,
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

  for (const routine of routines) {
    if (Date.now() > deadlineMs) break;
    const schedule = (routine.schedule ?? {}) as Schedule;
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
  const plain = JSON.stringify({
    version: 1,
    exported_at: new Date().toISOString(),
    secrets: list,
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
      count: list.length,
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
  return jsonResponse(req, 200, {
    ok: true,
    imported,
    skipped,
    command_ids: commandIds,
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
