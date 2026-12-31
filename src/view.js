// Monta o HTML do editor e do documento. Não guarda estado.
import {
  daysBetween, formatMoney, ganttItems, investmentTotal, moneyText, standardFrom, tableTotal
} from "./core.js";
import { createPaginator } from "./paginate.js";

const LOGO = "assets/rucad-logotype-color-dark-h.svg";
const PAGE_BG = '<img class="page-bg" src="assets/timbrado-a4.svg" alt="" aria-hidden="true" />';

const CLIENTS = Array.from({ length: 30 }, (_, index) => {
  const number = String(index + 1).padStart(2, "0");
  return `<div class="client-logo-card"><img src="assets/clients/logo${number}.png" alt="Cliente RUCAD ${number}" /></div>`;
}).join("");

// "plaintext-only" impede colar imagens e formatação que não seriam salvas.
const EDIT_MODE = (() => {
  const probe = document.createElement("div");
  try {
    probe.contentEditable = "plaintext-only";
    return probe.contentEditable;
  } catch {
    return "true";
  }
})();

export const escapeHtml = (value = "") =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

/**
 * Campo editável. `part` identifica o trecho quando um texto longo ocupa várias
 * folhas; `separator` guarda o espaço original entre um trecho e o próximo.
 */
function field(key, value, { className = "", placeholder = "", tag = "span", part = null, title = "" } = {}) {
  const fragment =
    part && part.fragment !== null && part.fragment !== undefined
      ? ` data-fragment="${part.fragment}" data-separator="${escapeHtml(part.separator)}"`
      : "";
  const multiline = tag === "div" ? ' data-multiline aria-multiline="true"' : "";
  const label = placeholder ? ` data-placeholder="${escapeHtml(placeholder)}" aria-label="${escapeHtml(placeholder)}"` : "";
  return `<${tag} class="editable ${className}" contenteditable="${EDIT_MODE}" role="textbox" spellcheck="true" data-edit="${escapeHtml(key)}"${fragment}${multiline}${label}${title ? ` title="${escapeHtml(title)}"` : ""}>${escapeHtml(value)}</${tag}>`;
}

const heading = (title, continued) => `<h2>${title}${continued ? " <small>continuação</small>" : ""}</h2>`;
const section = (html, { id = "", className = "" } = {}) =>
  `<section class="doc-section ${className}"${id ? ` id="${id}"` : ""}>${html}</section>`;

const lineGroups = (value) =>
  value
    .split(/\n\s*\n/)
    .map((group) => group.split("\n").map((line) => line.trim()).filter(Boolean))
    .filter((group) => group.length);

function bankHtml(value) {
  let index = -1;
  const cards = lineGroups(value).map((group, groupIndex) => {
    const find = (label) => group.find((line) => line.toLowerCase().startsWith(label))?.slice(label.length).trim();
    const title = groupIndex === 0 ? find("razão social:") || "Dados da empresa" : find("banco:") || `Conta ${groupIndex + 1}`;
    const rows = group.map((line) => {
      index += 1;
      const colon = line.indexOf(":");
      const label = colon < 0 ? "" : line.slice(0, colon).trim();
      const content = colon < 0 ? line : line.slice(colon + 1).trim();
      return `<div class="bank-row"><dt>${escapeHtml(label)}</dt><dd>${field(`bank:${index}`, content, { className: "bank-value", placeholder: label || "Informação" })}</dd></div>`;
    });
    return `<div class="bank-card"><h3>${escapeHtml(title)}</h3><dl>${rows.join("")}</dl></div>`;
  });
  return `<div class="bank-grid">${cards.join("")}</div>`;
}

function engineersHtml(value) {
  let index = -1;
  const cards = lineGroups(value).map((group) => {
    const lines = group.map((line, position) => {
      index += 1;
      return field(`engineer:${index}`, line, { className: `engineer-line ${position === 0 ? "engineer-name" : ""}` });
    });
    return `<div class="engineer-card">${lines.join("")}</div>`;
  });
  return `<div class="engineers-grid">${cards.join("")}</div>`;
}

const rowTools = (kind, id) => `
  <td class="row-tools"><div class="row-actions">
    <span class="drag-handle" title="Arrastar para reordenar" draggable="true">⋮⋮</span>
    <button class="icon-btn" data-action="delete-${kind}" data-id="${id}" title="Remover linha" aria-label="Remover linha">×</button>
  </div></td>`;

function investmentTable(paginator, table, index) {
  const rowHtml = (row, part) => {
    const id = `${table.id}:${row.id}`;
    const first = !part?.fragment;
    return `
      <tr data-drag="row:${id}">
        <td>${first ? field(`row:${id}:item`, row.item, { className: "cell-edit" }) : ""}</td>
        <td>${field(`row:${id}:description`, part ? part.text : row.description, { tag: "div", className: "cell-edit rich-cell", placeholder: "Descrição", part })}</td>
        <td class="money-cell">${first ? field(`row:${id}:value`, moneyText(row), { className: `cell-edit money-edit ${row.invalid ? "invalid" : ""}`, title: row.invalid ? "Valor não reconhecido. Use, por exemplo, 1.500,00" : "" }) : ""}</td>
        ${first ? rowTools("row", id) : '<td class="row-tools"></td>'}
      </tr>`;
  };
  const wrap = (rows, { continued, last }) =>
    section(
      `<div class="section-heading-row">
        <h2 class="numbered-heading"><span>${index + 1}.</span> ${field(`table:${table.id}`, table.title, { className: "heading-edit", placeholder: "Título da tabela" })}${continued ? "<small>continuação</small>" : ""}</h2>
        ${continued ? "" : `<button class="icon-btn section-remove" data-action="delete-table" data-id="${table.id}" title="Remover tabela" aria-label="Remover tabela">×</button>`}
      </div>
      <table class="doc-table">
        <thead><tr><th class="col-item">Item</th><th>Descrição</th><th class="col-money">Valor</th><th class="row-tools"></th></tr></thead>
        <tbody>${rows}</tbody>
        ${last ? `<tfoot><tr><td colspan="2">Total</td><td class="money-cell" data-total="${table.id}">${formatMoney(tableTotal(table.rows))}</td><td class="row-tools"></td></tr></tfoot>` : ""}
      </table>
      ${last ? `<button class="ghost-add" data-action="add-row" data-id="${table.id}">Adicionar linha</button>` : ""}`,
      { id: index === 0 && !continued ? "investimento" : "", className: "investment-section" }
    );
  paginator.tableBlock(table.rows, { row: rowHtml, wrap, longText: (row) => row.description });
}

function scheduleTable(paginator, proposal) {
  const rowHtml = (row, part) => {
    const first = !part?.fragment;
    const cell = (name, placeholder) =>
      first ? field(`schedule:${row.id}:${name}`, row[name], { className: "cell-edit", placeholder }) : "";
    return `
      <tr data-drag="schedule:${row.id}">
        <td>${field(`schedule:${row.id}:task`, part ? part.text : row.task, { tag: "div", className: "cell-edit rich-cell", placeholder: "Tarefa", part })}</td>
        <td>${cell("responsible", "Responsável")}</td>
        <td>${cell("start", "dd/mm/aa")}</td>
        <td>${cell("end", "dd/mm/aa")}</td>
        ${first ? rowTools("schedule", row.id) : '<td class="row-tools"></td>'}
      </tr>`;
  };
  const wrap = (rows, { continued, last }) =>
    section(
      `${heading("Cronograma", continued)}
      <table class="doc-table schedule-table">
        <thead><tr><th>Tarefa</th><th>Responsável</th><th>Início</th><th>Término</th><th class="row-tools"></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${last ? '<button class="ghost-add" data-action="add-schedule">Adicionar linha no cronograma</button>' : ""}`,
      { id: continued ? "" : "cronograma" }
    );
  paginator.tableBlock(proposal.schedule, { row: rowHtml, wrap, longText: (row) => row.task });
}

function gantt(paginator, proposal) {
  const items = ganttItems(proposal.schedule);
  if (!items.length) {
    // Sem datas não há Gantt: a folha aparece só na tela, nunca no PDF.
    paginator.start({ className: "screen-only" });
    paginator.block(
      section(`${heading("Gantt do Projeto")}<div class="empty-gantt">Preencha início e término no cronograma para gerar o Gantt.</div>`, { id: "gantt" })
    );
    return;
  }
  const first = new Date(Math.min(...items.map((item) => item.startDate)));
  const lastDay = new Date(Math.max(...items.map((item) => item.endDate)));
  const span = daysBetween(first, lastDay) + 1;
  const formatDate = (date) =>
    new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      ...(first.getFullYear() === lastDay.getFullYear() ? {} : { year: "2-digit" })
    }).format(date);

  const ticks = [];
  for (let month = new Date(first.getFullYear(), first.getMonth(), 1); month <= lastDay; month = new Date(month.getFullYear(), month.getMonth() + 1, 1)) {
    const left = (Math.max(0, daysBetween(first, month)) / span) * 100;
    // Em obras longas, nem todo mês cabe na régua.
    if (!ticks.length || left - ticks.at(-1).left >= 7) ticks.push({ left, label: month.toLocaleDateString("pt-BR", { month: "short" }) });
  }
  const invalid = proposal.schedule.length - items.length;

  paginator.start();
  paginator.tableBlock(items, {
    row: (item) => {
      const left = (daysBetween(first, item.startDate) / span) * 100;
      const width = Math.max(4, ((daysBetween(item.startDate, item.endDate) + 1) / span) * 100);
      return `
        <div class="gantt-row">
          <div class="gantt-label"><strong>${escapeHtml(item.task || "Tarefa")}</strong><span>${escapeHtml(item.responsible)}</span></div>
          <div class="gantt-track"><div class="gantt-bar" style="left:${Math.min(left, 96)}%;width:${Math.min(width, 100 - Math.min(left, 96))}%"><span>${formatDate(item.startDate)} - ${formatDate(item.endDate)}</span></div></div>
        </div>`;
    },
    wrap: (rows, { continued, last }) =>
      section(
        `${heading("Gantt do Projeto", continued)}
        <div class="gantt-summary"><span>${formatDate(first)} - ${formatDate(lastDay)}</span><strong>${span} ${span === 1 ? "dia" : "dias"}</strong></div>
        <div class="gantt-chart">
          <div class="gantt-scale"><div></div><div class="gantt-months">${ticks.map((tick) => `<span style="left:${tick.left}%">${escapeHtml(tick.label)}</span>`).join("")}</div></div>
          ${rows}
        </div>
        ${last && invalid ? `<p class="gantt-warning">${invalid} tarefa(s) sem datas válidas não aparecem no Gantt.</p>` : ""}`,
        { id: continued ? "" : "gantt", className: "gantt-section" }
      )
  });
}

/** Devolve o HTML das folhas e se algum trecho não coube em uma folha inteira. */
export function renderDocument(proposal, template, measureEl) {
  const { meta, blocks, standard } = proposal;
  const paginator = createPaginator(measureEl);

  const textField = (key, value, options = {}) => (text, part) => field(key, text, { tag: "div", className: "block-edit", ...options, part });
  const titled = (title, key, value, { id = "", placeholder = title } = {}) => {
    const render = textField(key, value, { placeholder });
    paginator.textBlock(value, (text, part) =>
      section(heading(title, part.continued) + render(text, part), { id: part.continued ? "" : id })
    );
  };
  const standardButton = (keys, label) =>
    keys.some((key) => standard[key] !== standardFrom(template)[key])
      ? `<button class="ghost-add" data-action="save-standard" data-id="${keys.join(",")}">${label}</button>`
      : "";

  paginator.start();
  titled("Apresentação", "standard:presentation", standard.presentation, { id: "apresentacao" });
  paginator.block(standardButton(["presentation"], "Usar esta apresentação nas próximas propostas"));
  paginator.block(section(`<h2>Nossos clientes</h2><div class="client-grid">${CLIENTS}</div>`, { className: "compact" }));

  paginator.start();
  paginator.block(`
    <div class="letter-head" id="dados">
      <div>${field("meta:date", meta.date, { className: "line-edit", placeholder: "Local e data" })}</div>
      <strong>PROPOSTA COMERCIAL - ${field("meta:number", meta.number, { className: "line-edit", placeholder: "00000/ano" })}</strong>
      <div>À ${field("meta:client", meta.client, { className: "line-edit", placeholder: "Nome do cliente" })}</div>
      <div class="${meta.contact ? "" : "screen-only"}">A/C ${field("meta:contact", meta.contact, { className: "line-edit", placeholder: "Pessoa de contato" })}</div>
    </div>`);
  const opening = textField("block:opening", blocks.opening, { placeholder: "Texto de abertura" });
  paginator.textBlock(blocks.opening, (text, part) => section(opening(text, part)));
  titled("Escopo", "block:scope", blocks.scope, { id: "escopo", placeholder: "Descreva o escopo dos serviços" });
  const compliance = textField("block:compliance", blocks.compliance, { className: "block-edit note-block", placeholder: "Exigências técnicas (opcional)" });
  paginator.textBlock(blocks.compliance, (text, part) => `<div class="${blocks.compliance ? "" : "screen-only"}">${compliance(text, part)}</div>`);

  const { tables } = proposal.investment;
  tables.forEach((table, index) => {
    paginator.start();
    investmentTable(paginator, table, index);
  });
  if (!tables.length) {
    paginator.start();
    paginator.block(section("<h2>Investimento</h2>", { id: "investimento" }));
  }
  paginator.block(`
    <button class="ghost-add add-table" data-action="add-table">Adicionar tabela de investimento</button>
    <div class="grand-total"><span>Investimento total</span><strong data-grand-total>${formatMoney(investmentTotal(tables))}</strong></div>`);

  paginator.start({ className: blocks.notes ? "" : "screen-only" });
  titled("Observações", "block:notes", blocks.notes);

  paginator.start();
  scheduleTable(paginator, proposal);
  const notes = textField("notes", proposal.scheduleNotes, { className: "block-edit note-block", placeholder: "Observações do cronograma (opcional)" });
  paginator.textBlock(proposal.scheduleNotes, (text, part) => `<div class="${proposal.scheduleNotes ? "" : "screen-only"}">${notes(text, part)}</div>`);

  gantt(paginator, proposal);

  paginator.start({ className: blocks.guarantees ? "" : "screen-only" });
  titled("Garantias", "block:guarantees", blocks.guarantees);

  paginator.start();
  titled("Pagamento", "block:payment", blocks.payment, { id: "fechamento", placeholder: "Condições de pagamento" });
  paginator.block(section(`<h2>Dados da RUCAD</h2>${bankHtml(standard.bank)}`));
  const validity = textField("standard:validity", standard.validity, { placeholder: "Validade da proposta" });
  paginator.textBlock(standard.validity, (text, part) => section(validity(text, part), { className: "closing" }));
  paginator.block(`<div class="closing"><p>Atenciosamente,</p>${engineersHtml(standard.engineers)}</div>`);
  paginator.block(standardButton(["bank", "validity", "engineers"], "Usar estes dados da RUCAD, validade e responsáveis nas próximas propostas"));

  const { pages, overflowed } = paginator.finish();
  const cover = `
    <section class="cover-page page">
      ${PAGE_BG}
      <div class="cover-content">
        <div class="eyebrow">Proposta Comercial Nº ${field("meta:number", meta.number, { className: "inline-dark", placeholder: "00000/ano" })}</div>
        <h1>${field("meta:title", meta.title, { className: "title-edit", placeholder: "Título da proposta" })}</h1>
        <div class="cover-client">Cliente: ${field("meta:client", meta.client, { className: "inline-dark", placeholder: "Nome do cliente" })}</div>
      </div>
    </section>`;
  const html = pages.map(({ parts, className = "" }) => `<section class="page content-page ${className}">${PAGE_BG}${parts.join("")}</section>`).join("");
  return { html: `<article class="paper">${cover}${html}</article>`, overflowed };
}

const NAV = [
  ["dados", "Dados"],
  ["apresentacao", "Apresentação"],
  ["escopo", "Escopo"],
  ["investimento", "Investimento"],
  ["cronograma", "Cronograma"],
  ["gantt", "Gantt"],
  ["fechamento", "Fechamento"]
];

const shortDate = (value) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value));

export const renderCards = (proposals, activeId) =>
  [...proposals]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(
      (proposal) => `
        <button class="proposal-card ${proposal.id === activeId ? "active" : ""}" data-action="open" data-id="${proposal.id}">
          <strong>${escapeHtml(proposal.meta.number || "Sem número")}</strong>
          <span>${escapeHtml(proposal.meta.client || "Sem cliente")}</span>
          <small>${shortDate(proposal.updatedAt)}</small>
        </button>`
    )
    .join("");

export function renderShell({ proposals, activeId, proposal, documentHtml, lastBackup, backupDue, notice, insecure }) {
  const disabled = proposal ? "" : "disabled";
  return `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand"><img src="${LOGO}" alt="RUCAD" /></div>
        <div class="top-actions">
          <span class="save-state" role="status"></span>
          <button class="btn icon-action" data-action="undo" title="Desfazer (Ctrl+Z)" aria-label="Desfazer">↶</button>
          <button class="btn icon-action" data-action="redo" title="Refazer (Ctrl+Shift+Z)" aria-label="Refazer">↷</button>
          <button class="btn" data-action="duplicate" ${disabled}>Duplicar</button>
          <button class="btn btn-danger" data-action="delete" ${disabled}>Excluir</button>
          <button class="btn btn-primary" data-action="print" ${disabled}>Exportar PDF</button>
        </div>
      </header>
      ${insecure ? `<div class="notice notice-warn"><span>Você está no endereço antigo, sem conexão segura, e as propostas desta lista só existem aqui. Baixe o backup, abra o endereço seguro e use "Restaurar backup" lá.</span><button class="btn" data-action="backup">Baixar backup</button><a class="btn" href="${escapeHtml(insecure)}">Abrir endereço seguro</a></div>` : ""}
      ${notice ? `<div class="notice"><span>${escapeHtml(notice)}</span><button class="btn" data-action="dismiss">Entendi</button></div>` : ""}
      <div class="layout">
        <aside class="sidebar">
          <div class="section-title">Propostas</div>
          <button class="btn btn-primary full-width" data-action="new">Nova proposta</button>
          <nav class="document-nav" aria-label="Seções do documento">
            <div class="section-title">Documento</div>
            ${NAV.map(([id, label]) => `<a class="nav-link ${proposal?.touchedSections[id] ? "updated" : ""}" href="#${id}" data-nav="${id}"><span>${label}</span><small>editado</small></a>`).join("")}
          </nav>
          <div class="section-title proposal-list-title">Propostas locais</div>
          <div class="proposal-stack">${renderCards(proposals, activeId)}</div>
          <div class="backup-box ${backupDue ? "due" : ""}">
            <div class="section-title">Backup</div>
            <p>${lastBackup ? `Último: ${shortDate(lastBackup)}.` : "Nenhum backup baixado ainda."} As propostas ficam só neste navegador.</p>
            <button class="btn full-width" data-action="backup">Baixar backup</button>
            <button class="btn full-width" data-action="restore">Restaurar backup</button>
          </div>
        </aside>
        <main class="document-stage">${documentHtml || '<div class="empty-state">Crie uma proposta para começar.</div>'}</main>
      </div>
    </div>`;
}

export const renderIssues = (issues) => `
  <form method="dialog">
    <h2>Antes de exportar</h2>
    <p>${issues.length === 1 ? "Encontrei 1 ponto" : `Encontrei ${issues.length} pontos`} para conferir. Clique em um item para ir até ele.</p>
    <ul>${issues.map((issue) => `<li><button type="button" class="issue" data-action="goto" data-id="${escapeHtml(issue.key)}">${escapeHtml(issue.message)}</button></li>`).join("")}</ul>
    <div class="dialog-actions">
      <button class="btn" value="cancel">Voltar e corrigir</button>
      <button class="btn btn-primary" type="button" data-action="print-anyway">Exportar mesmo assim</button>
    </div>
  </form>`;
