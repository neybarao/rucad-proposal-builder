// Regras do construtor sem nenhuma dependência do navegador: valores, datas,
// numeração, formato das propostas, pendências e backup.
import { defaultBlocks, defaultScheduleNotes, defaultTemplate } from "./defaults.js";

export const SCHEMA_VERSION = 3;
const BACKUP_APP = "rucad-propostas";

export const nowIso = () => new Date().toISOString();
export const uid = () =>
  globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;

const text = (value, fallback = "") =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : fallback;
const safeId = (value) => (typeof value === "string" && /^[\w-]+$/.test(value) ? value : uid());
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// ---------------------------------------------------------------- valores

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatMoney = (value) => money.format(Number(value) || 0);

/**
 * Lê o que foi digitado na coluna de valor. Nunca adivinha: um texto com números
 * que não seja claramente um valor em reais volta como inválido.
 */
export function parseMoney(input) {
  const raw = String(input ?? "").replace(/\u00a0/g, " ").trim();
  if (!raw) return { value: 0, label: "", invalid: "" };
  if (!/\d/.test(raw)) {
    return /[a-zà-ú]{2}/i.test(raw) && !/^R\$$/i.test(raw)
      ? { value: 0, label: raw, invalid: "" }
      : { value: 0, label: "", invalid: raw };
  }
  const match = raw.match(/^(-?)\s*(?:R\$)?\s*(-?)\s*([\d.,]+)$/i);
  const digits = match?.[3] || "";
  let normalized = null;
  if (/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(digits)) {
    normalized = digits.replaceAll(".", "").replace(",", ".");
  } else if (/^\d+\.\d{1,2}$/.test(digits)) {
    normalized = digits;
  } else if (/^\d{1,3}(,\d{3})+\.\d{2}$/.test(digits)) {
    normalized = digits.replaceAll(",", "");
  }
  if (normalized === null || (match[1] && match[2])) return { value: 0, label: "", invalid: raw };
  const value = Number(normalized);
  return { value: value && (match[1] || match[2]) ? -value : value, label: "", invalid: "" };
}

export const moneyText = (row) => row.invalid || row.label || formatMoney(row.value);

// Soma em centavos para não acumular erro de ponto flutuante.
export const tableTotal = (rows) =>
  (rows || []).reduce((sum, row) => sum + Math.round((Number(row.value) || 0) * 100), 0) / 100;
export const investmentTotal = (tables) =>
  (tables || []).reduce((sum, table) => sum + Math.round(tableTotal(table.rows) * 100), 0) / 100;

// ---------------------------------------------------------------- datas

const MONTHS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"
];
export const letterDate = (date = new Date()) =>
  `Campo Grande - MS, ${date.getDate()} de ${MONTHS[date.getMonth()]} de ${date.getFullYear()}.`;

export function parseScheduleDate(value) {
  const match = String(value || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]) - 1;
  const year = Number(match[3].length === 2 ? `20${match[3]}` : match[3]);
  const date = new Date(year, month, day);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null;
  return date;
}

export const daysBetween = (start, end) => Math.round((end - start) / 86400000);

export function ganttItems(schedule) {
  return (schedule || [])
    .map((row) => {
      const start = parseScheduleDate(row.start);
      const end = parseScheduleDate(row.end);
      return start && end && end >= start ? { ...row, startDate: start, endDate: end } : null;
    })
    .filter(Boolean);
}

// ---------------------------------------------------------------- numeração

export function numberParts(value) {
  const match = String(value || "").trim().match(/^(\d[\d\s]*)\s*\/\s*(\d{4})/);
  if (!match) return null;
  return { number: Number(match[1].replace(/\s/g, "")), year: Number(match[2]) };
}

const highest = (proposals, counters, year) =>
  proposals.reduce((max, proposal) => {
    const parts = numberParts(proposal.meta.number);
    return parts?.year === year ? Math.max(max, parts.number) : max;
  }, Number(counters?.[year]) || 0);

/** Próximo número do ano, sem reaproveitar números de propostas excluídas. */
export function nextNumber(proposals, counters = {}, year = new Date().getFullYear()) {
  return `${String(highest(proposals, counters, year) + 1).padStart(5, "0")}/${year}`;
}

/** Guarda um número como usado. Saltos grandes são tratados como erro de digitação. */
export function registerNumber(counters, value, others = []) {
  const parts = numberParts(value);
  if (!parts) return counters;
  const top = highest(others, counters, parts.year);
  if (top > 0 && parts.number - top > 100) return counters;
  return { ...counters, [parts.year]: Math.max(Number(counters?.[parts.year]) || 0, parts.number) };
}

// ---------------------------------------------------------------- formato das propostas

export function normalizeTemplate(source) {
  const defaults = defaultTemplate();
  const result = { id: defaults.id };
  for (const key of ["presentation", "bank", "validity", "engineers"]) {
    result[key] = text(source?.[key], defaults[key]);
  }
  return result;
}

export const standardFrom = ({ presentation, bank, validity, engineers }) => ({
  presentation,
  bank,
  validity,
  engineers
});

export function blankProposal(template, number, date = new Date()) {
  const now = nowIso();
  return {
    id: uid(),
    schemaVersion: SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    meta: { number, date: letterDate(date), client: "", contact: "", title: "", enterprise: "", location: "" },
    blocks: defaultBlocks(),
    standard: standardFrom(template),
    investment: {
      tables: ["Materiais (Faturamento Direto)", "Serviços (Empreitada Global)"].map((title) => ({
        id: uid(),
        title,
        rows: [{ id: uid(), item: "1", description: "", value: 0, label: "", invalid: "" }]
      }))
    },
    schedule: [
      { id: uid(), task: "Aprovação da Proposta Comercial", responsible: "Cliente", start: "", end: "" },
      { id: uid(), task: "Aquisição/fabricação dos materiais e entrega no local da obra", responsible: "Fornecedores", start: "", end: "" },
      { id: uid(), task: "Execução da Obra", responsible: "Rucad Engenharia", start: "", end: "" }
    ],
    scheduleNotes: defaultScheduleNotes,
    touchedSections: {}
  };
}

export function duplicateOf(source, number, date = new Date()) {
  const copy = structuredClone(source);
  const now = nowIso();
  return {
    ...copy,
    id: uid(),
    createdAt: now,
    updatedAt: now,
    meta: { ...copy.meta, number, date: letterDate(date) },
    investment: { tables: withNewIds(copy.investment.tables) },
    schedule: copy.schedule.map((row) => ({ ...row, id: uid() })),
    touchedSections: {}
  };
}

const withNewIds = (tables) =>
  tables.map((table) => ({ ...table, id: uid(), rows: table.rows.map((row) => ({ ...row, id: uid() })) }));

const normalizeRow = (row) => ({
  id: safeId(row?.id),
  item: text(row?.item),
  description: text(row?.description),
  value: Number.isFinite(Number(row?.value)) ? Number(row.value) : 0,
  label: text(row?.label),
  invalid: text(row?.invalid)
});

function normalizeTables(investment) {
  const list = Array.isArray(investment?.tables)
    ? investment.tables
    : [
        { title: "Materiais (Faturamento Direto)", rows: investment?.materials },
        { title: "Serviços (Empreitada Global)", rows: investment?.services }
      ].filter((table) => Array.isArray(table.rows));
  return list.filter(isObject).map((table, index) => ({
    id: safeId(table.id),
    title: text(table.title) || `Tabela ${index + 1}`,
    rows: (Array.isArray(table.rows) ? table.rows : []).filter(isObject).map(normalizeRow)
  }));
}

/**
 * Traz uma proposta salva por qualquer versão para o formato atual. Só completa o
 * que falta: um campo que a pessoa deixou vazio continua vazio.
 */
export function normalizeProposal(source, template) {
  if (!isObject(source) || typeof source.id !== "string" || !source.id) throw new Error("Proposta em formato desconhecido");
  const now = nowIso();
  const validDate = (value) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : now);
  const fields = (keys, values, fallback = {}) =>
    Object.fromEntries(keys.map((key) => [key, text(values?.[key], fallback[key] ?? "")]));
  return {
    id: safeId(source.id),
    schemaVersion: SCHEMA_VERSION,
    createdAt: validDate(source.createdAt),
    updatedAt: validDate(source.updatedAt),
    meta: fields(["number", "date", "client", "contact", "title", "enterprise", "location"], source.meta),
    blocks: fields(["opening", "scope", "compliance", "notes", "guarantees", "payment"], source.blocks),
    // Antes da versão 3 estes textos eram compartilhados por todas as propostas.
    standard: fields(["presentation", "bank", "validity", "engineers"], source.standard, template),
    investment: { tables: normalizeTables(source.investment) },
    schedule: (Array.isArray(source.schedule) ? source.schedule : []).filter(isObject).map((row) => ({
      id: safeId(row.id),
      ...fields(["task", "responsible", "start", "end"], row)
    })),
    scheduleNotes: text(source.scheduleNotes),
    touchedSections: isObject(source.touchedSections) ? source.touchedSections : {}
  };
}

export function renumberRows(table) {
  if (!table.rows.every((row) => /^\d+$/.test(row.item.trim()))) return;
  table.rows.forEach((row, index) => {
    row.item = String(index + 1);
  });
}

export function moveRow(rows, fromId, toId) {
  const from = rows.findIndex((row) => row.id === fromId);
  if (from < 0 || fromId === toId || !rows.some((row) => row.id === toId)) return false;
  const [moved] = rows.splice(from, 1);
  rows.splice(rows.findIndex((row) => row.id === toId), 0, moved);
  return true;
}

// ---------------------------------------------------------------- edição de um campo

/** Troca a n-ésima linha não vazia de um texto com linhas "Rótulo: valor". */
function replaceLine(value, target, build) {
  let index = -1;
  return value
    .split("\n")
    .map((line) => {
      if (!line.trim()) return line;
      index += 1;
      return index === target ? build(line) : line;
    })
    .join("\n");
}

/** Aplica o texto de um campo editável à proposta. Devolve a seção alterada, ou null. */
export function applyEdit(proposal, key, value) {
  const [kind, a, b, c] = key.split(":");
  if (kind === "meta") {
    proposal.meta[a] = value;
    return "dados";
  }
  if (kind === "block") {
    proposal.blocks[a] = value;
    return { scope: "escopo", compliance: "escopo", payment: "fechamento", guarantees: "cronograma" }[a] || "dados";
  }
  if (kind === "standard") {
    proposal.standard[a] = value;
    return a === "presentation" ? "apresentacao" : "fechamento";
  }
  if (kind === "bank") {
    proposal.standard.bank = replaceLine(proposal.standard.bank, Number(a), (line) =>
      line.includes(":") ? `${line.slice(0, line.indexOf(":"))}: ${value}` : value || "-"
    );
    return "fechamento";
  }
  if (kind === "engineer") {
    // Uma linha vazia separaria o cartão em dois, então o campo apagado vira um traço.
    proposal.standard.engineers = replaceLine(proposal.standard.engineers, Number(a), () => value || "-");
    return "fechamento";
  }
  if (kind === "notes") {
    proposal.scheduleNotes = value;
    return "cronograma";
  }
  if (kind === "table") {
    const table = proposal.investment.tables.find((item) => item.id === a);
    if (!table) return null;
    table.title = value;
    return "investimento";
  }
  if (kind === "row") {
    const row = proposal.investment.tables.find((item) => item.id === a)?.rows.find((item) => item.id === b);
    if (!row) return null;
    if (c === "value") Object.assign(row, parseMoney(value));
    else row[c] = value;
    return "investimento";
  }
  if (kind === "schedule") {
    const row = proposal.schedule.find((item) => item.id === a);
    if (!row) return null;
    row[b] = value;
    return "cronograma";
  }
  return null;
}

// ---------------------------------------------------------------- pendências antes de exportar

export function findIssues(proposal, proposals = []) {
  const issues = [];
  const add = (key, message) => issues.push({ key, message });
  const { meta, blocks } = proposal;

  if (!numberParts(meta.number)) add("meta:number", "O número da proposta não está no formato 00000/ano.");
  else {
    const mine = numberParts(meta.number);
    const repeated = proposals.some((other) => {
      const parts = other.id !== proposal.id && numberParts(other.meta.number);
      return parts && parts.number === mine.number && parts.year === mine.year;
    });
    if (repeated) add("meta:number", `Outra proposta já usa o número ${meta.number}.`);
  }
  if (!meta.client.trim()) add("meta:client", "Falta o nome do cliente.");
  if (!meta.title.trim()) add("meta:title", "Falta o título da proposta.");
  if (!meta.date.trim()) add("meta:date", "Falta a data.");
  if (!blocks.scope.trim()) add("block:scope", "O escopo está vazio.");

  const texts = { ...Object.fromEntries(Object.entries(blocks).map(([key, value]) => [`block:${key}`, value])), notes: proposal.scheduleNotes };
  for (const [key, value] of Object.entries(texts)) {
    const placeholder = value.match(/\[[A-ZÀ-Ú][^\]\n]{1,60}\]/);
    if (placeholder) add(key, `Falta preencher ${placeholder[0]}.`);
  }

  for (const table of proposal.investment.tables) {
    for (const row of table.rows) {
      const name = `${table.title}, item ${row.item || "sem número"}`;
      if (row.invalid) add(`row:${table.id}:${row.id}:value`, `${name}: não entendi o valor "${row.invalid}". Ele não entrou no total.`);
      if (!row.description.trim() || row.description.trim() === "Nova linha") {
        add(`row:${table.id}:${row.id}:description`, `${name}: falta a descrição.`);
      }
    }
  }
  if (investmentTotal(proposal.investment.tables) <= 0) add("investimento", "O investimento total está zerado.");

  for (const row of proposal.schedule) {
    const name = `Cronograma, "${row.task.slice(0, 40) || "tarefa sem nome"}"`;
    const start = parseScheduleDate(row.start);
    const end = parseScheduleDate(row.end);
    if (!row.task.trim() || row.task.trim() === "Nova tarefa") add(`schedule:${row.id}:task`, `${name}: falta descrever a tarefa.`);
    if (!row.start.trim() && !row.end.trim()) {
      add(`schedule:${row.id}:start`, `${name}: faltam as datas, então ela não aparece no Gantt.`);
      continue;
    }
    if (!start) add(`schedule:${row.id}:start`, `${name}: início sem data válida (use dd/mm/aa).`);
    if (!end) add(`schedule:${row.id}:end`, `${name}: término sem data válida (use dd/mm/aa).`);
    if (start && end && end < start) add(`schedule:${row.id}:end`, `${name}: o término é antes do início.`);
  }
  return issues;
}

// ---------------------------------------------------------------- nome do PDF

function filenamePart(value, fallback) {
  return (
    String(value || fallback)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, "e")
      .replace(/[^a-zA-Z0-9-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || fallback
  );
}

export function pdfFilename(proposal) {
  const number = filenamePart(proposal.meta.number.replace(/\//g, "-"), "0000-0000");
  return `${number}_${filenamePart(proposal.meta.client, "Cliente")}_Proposta_Rucad`;
}

// ---------------------------------------------------------------- backup

export const makeBackup = (proposals, template, counters) => ({
  app: BACKUP_APP,
  schemaVersion: SCHEMA_VERSION,
  exportedAt: nowIso(),
  template,
  counters,
  proposals
});

const content = ({ updatedAt, touchedSections, ...rest }) => JSON.stringify(rest);

/**
 * Lê um arquivo de backup e diz o que falta neste navegador. Nada existente é
 * substituído: uma proposta diferente da atual entra como cópia.
 */
export function planImport(raw, current, currentTemplate) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("O arquivo não é um backup válido.");
  }
  if (data?.app !== BACKUP_APP || !Array.isArray(data.proposals)) throw new Error("O arquivo não é um backup do construtor de propostas.");
  if (Number(data.schemaVersion) > SCHEMA_VERSION) throw new Error("O backup foi feito em uma versão mais nova do construtor. Recarregue a página e tente de novo.");

  const template = normalizeTemplate(data.template);
  const byId = new Map(current.map((proposal) => [proposal.id, proposal]));
  const add = [];
  const copies = [];
  let same = 0;
  let broken = 0;
  for (const source of data.proposals) {
    let proposal;
    try {
      proposal = normalizeProposal(source, template);
    } catch {
      broken += 1;
      continue;
    }
    const existing = byId.get(proposal.id);
    if (!existing) {
      add.push(proposal);
      byId.set(proposal.id, proposal);
    } else if (content(existing) === content(proposal)) {
      same += 1;
    } else {
      copies.push({ ...proposal, id: uid(), investment: { tables: withNewIds(proposal.investment.tables) } });
    }
  }
  const counters = isObject(data.counters) ? data.counters : {};
  const templateDiffers = JSON.stringify(template) !== JSON.stringify(currentTemplate);
  return { add, copies, same, broken, template, templateDiffers, counters };
}
