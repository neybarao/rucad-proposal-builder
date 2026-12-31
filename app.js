import {
  applyEdit, blankProposal, duplicateOf, findIssues, formatMoney, investmentTotal, makeBackup, moveRow, nextNumber,
  normalizeProposal, normalizeTemplate, nowIso, pdfFilename, planImport, registerNumber, renumberRows, SCHEMA_VERSION,
  tableTotal, uid
} from "./src/core.js";
import { openStorage } from "./src/storage.js";
import { renderCards, renderDocument, renderIssues, renderShell } from "./src/view.js";

const HISTORY_LIMIT = 200;
const SAVE_DELAY = 350;
const RETRY_DELAY = 5000;
const TYPING_PAUSE = 1500;
const BACKUP_REMINDER_DAYS = 7;

const app = document.querySelector("#app");
const measure = document.querySelector("#measure");
const dialog = document.querySelector("#dialog");

let storage;
let proposals = [];
let activeId = null;
let template = normalizeTemplate(null);
let counters = {};
let lastBackup = null;
let notice = "";
let overflowed = false;

const activeProposal = () => proposals.find((proposal) => proposal.id === activeId) || null;
const newestId = () => [...proposals].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id || null;

// ---------------------------------------------------------------- gravação

const dirty = new Set();
let saveTimer = null;
let saveError = false;
let saving = Promise.resolve();

function showSaveState() {
  const node = document.querySelector(".save-state");
  if (!node) return;
  node.classList.toggle("error", saveError);
  node.textContent = saveError
    ? "Não foi possível salvar. Baixe um backup antes de fechar."
    : dirty.size
      ? "Salvando..."
      : `Salvo em ${storage.mode}`;
}

function touch(proposal) {
  proposal.updatedAt = nowIso();
  dirty.add(proposal.id);
  storage.draft(proposal);
  showSaveState();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, SAVE_DELAY);
}

/** Grava agora tudo o que está pendente. As gravações acontecem uma de cada vez. */
function flush() {
  clearTimeout(saveTimer);
  saving = saving.then(async () => {
    for (const id of [...dirty]) {
      const proposal = proposals.find((item) => item.id === id);
      dirty.delete(id);
      if (!proposal) continue;
      try {
        const saved = await storage.save(structuredClone(proposal));
        if (!saved) await keepBothVersions(proposal);
        if (!dirty.has(id)) storage.clearDraft(id);
        saveError = false;
      } catch (error) {
        console.error("Falha ao salvar", error);
        dirty.add(id);
        saveError = true;
        saveTimer = setTimeout(flush, RETRY_DELAY);
        break;
      }
    }
    showSaveState();
    const list = document.querySelector(".proposal-stack");
    if (list) list.innerHTML = renderCards(proposals, activeId);
  });
  return saving;
}

/** Duas abas alteraram a mesma proposta ao mesmo tempo: nenhuma das versões é descartada. */
async function keepBothVersions(mine) {
  const copy = { ...structuredClone(mine), id: uid() };
  await storage.save(copy);
  const stored = await storage.load(mine.id);
  proposals = proposals.map((item) => (item.id === mine.id && stored ? normalizeProposal(stored, template) : item));
  proposals.push(copy);
  forgetHistory(mine.id);
  if (activeId === mine.id) activeId = copy.id;
  notice = `A proposta ${mine.meta.number} foi alterada em outra aba ao mesmo tempo. As duas versões estão na lista, para você escolher qual manter.`;
  render();
}

async function saveSetting(value) {
  try {
    await storage.putSetting(value);
  } catch (error) {
    console.error("Falha ao salvar", error);
    saveError = true;
    showSaveState();
  }
}

// ---------------------------------------------------------------- desfazer e refazer

// Cada passo guarda só a proposta que mudou (ou null, se ela não existia), então
// desfazer nunca mexe em outra proposta.
let undoStack = [];
let redoStack = [];
let typing = null;

const snapshot = (id) => {
  const proposal = proposals.find((item) => item.id === id);
  return { id, before: proposal ? structuredClone(proposal) : null };
};

function remember(id, field = null) {
  const now = Date.now();
  const sameField = field && typing?.id === id && typing.field === field && now - typing.at < TYPING_PAUSE;
  typing = field ? { id, field, at: now } : null;
  if (sameField) return;
  undoStack.push(snapshot(id));
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  redoStack = [];
  showHistory();
}

function forgetHistory(id) {
  undoStack = undoStack.filter((step) => step.id !== id);
  redoStack = redoStack.filter((step) => step.id !== id);
}

function showHistory() {
  const set = (action, enabled) => {
    const button = document.querySelector(`[data-action="${action}"]`);
    if (button) button.disabled = !enabled;
  };
  set("undo", undoStack.length);
  set("redo", redoStack.length);
}

async function travel(from, to) {
  const step = from.pop();
  if (!step) return;
  typing = null;
  to.push(snapshot(step.id));
  if (step.before) {
    const restored = structuredClone(step.before);
    proposals = proposals.some((item) => item.id === step.id)
      ? proposals.map((item) => (item.id === step.id ? restored : item))
      : [...proposals, restored];
    activeId = step.id;
    touch(restored);
  } else {
    await dropProposal(step.id);
  }
  render();
}

async function dropProposal(id) {
  await flush();
  await storage.remove(id);
  storage.clearDraft(id);
  dirty.delete(id);
  proposals = proposals.filter((item) => item.id !== id);
  if (activeId === id) activeId = newestId();
}

// ---------------------------------------------------------------- tela

let stale = false; // o texto mudou desde a última distribuição em folhas
let pointerDown = false;
let leftField = false;
let rendering = false;

const editNodes = (key) => [...document.querySelectorAll("[data-edit]")].filter((node) => node.dataset.edit === key);
const nodeText = (node) => node.innerText.replace(/\u00a0/g, " ").replace(/\r/g, "").replace(/\n+$/, "");

/** Posição do cursor dentro do valor inteiro, mesmo que ele ocupe várias folhas. */
function captureFocus() {
  const node = document.activeElement?.closest?.("[data-edit]");
  const selection = getSelection();
  if (!node || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!node.contains(range.startContainer)) return null;
  const measureTo = (container, offset) => {
    const before = document.createRange();
    before.selectNodeContents(node);
    before.setEnd(container, offset);
    // Enquanto se digita, o navegador pode representar a quebra de linha como <br>.
    return before.toString().length + before.cloneContents().querySelectorAll("br").length;
  };
  const nodes = editNodes(node.dataset.edit);
  let base = 0;
  if (node.dataset.fragment) {
    for (const other of nodes) {
      if (other === node) break;
      base += nodeText(other).length + other.dataset.separator.length;
    }
  }
  return {
    key: node.dataset.edit,
    index: node.dataset.fragment ? 0 : nodes.indexOf(node),
    start: base + measureTo(range.startContainer, range.startOffset),
    end: base + measureTo(range.endContainer, range.endOffset)
  };
}

function restoreFocus(saved) {
  if (!saved) return;
  const nodes = editNodes(saved.key);
  let node = nodes[saved.index];
  let { start, end } = saved;
  if (node?.dataset.fragment) {
    for (const candidate of nodes) {
      node = candidate;
      const size = candidate.textContent.length;
      if (start <= size) break;
      start -= size + candidate.dataset.separator.length;
      end -= size + candidate.dataset.separator.length;
    }
  }
  if (!node) return;
  node.focus({ preventScroll: true });
  const content = node.firstChild;
  const range = document.createRange();
  if (content) {
    const clamp = (value) => Math.max(0, Math.min(value, content.length));
    range.setStart(content, clamp(start));
    range.setEnd(content, clamp(Math.max(start, end)));
  } else {
    range.selectNodeContents(node);
  }
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

function render() {
  const focus = captureFocus();
  const scroll = { x: scrollX, y: scrollY };
  const inner = [".sidebar", ".proposal-stack"].map((selector) => [selector, document.querySelector(selector)?.scrollTop || 0]);

  const proposal = activeProposal();
  let documentHtml = "";
  overflowed = false;
  if (proposal) ({ html: documentHtml, overflowed } = renderDocument(proposal, template, measure));

  const lastChange = proposals.reduce((latest, item) => (item.updatedAt > latest ? item.updatedAt : latest), "");
  const backupAge = lastBackup ? (Date.now() - Date.parse(lastBackup)) / 86400000 : Infinity;
  rendering = true;
  app.innerHTML = renderShell({
    proposals,
    activeId,
    proposal,
    documentHtml,
    lastBackup,
    backupDue: proposals.length > 0 && backupAge > BACKUP_REMINDER_DAYS && lastChange > (lastBackup || ""),
    notice,
    insecure: isInsecure() && proposals.length ? secureUrl() : ""
  });
  rendering = false;
  stale = false;
  leftField = false;
  showSaveState();
  showHistory();

  inner.forEach(([selector, top]) => {
    const node = document.querySelector(selector);
    if (node) node.scrollTop = top;
  });
  scrollTo({ left: scroll.x, top: scroll.y, behavior: "instant" });
  restoreFocus(focus);
}

/**
 * Redistribui as folhas quando a pessoa sai do campo que editou, e só depois que o
 * clique em andamento termina, para não perdê-lo. Durante a digitação a folha cresce.
 */
function settle() {
  setTimeout(() => {
    if (stale && leftField && !pointerDown && !dragging) render();
  }, 40);
}

function openProposal(id) {
  flush();
  typing = null;
  activeId = id;
  render();
  scrollTo({ top: 0, behavior: "instant" });
}

// ---------------------------------------------------------------- edição

function onInput(event) {
  const node = event.target.closest?.("[data-edit]");
  const proposal = activeProposal();
  if (!node || !proposal) return;
  const key = node.dataset.edit;
  remember(proposal.id, key);

  const nodes = editNodes(key);
  let value;
  if (node.dataset.fragment) {
    value = nodes
      .map((part) => ({ text: nodeText(part), separator: part.dataset.separator }))
      .filter((part) => part.text.trim())
      .map((part, index, parts) => part.text + (index < parts.length - 1 ? part.separator || "\n\n" : ""))
      .join("");
  } else {
    value = nodeText(node);
    nodes.forEach((other) => {
      if (other !== node) other.textContent = value.trim();
    });
  }

  const touched = applyEdit(proposal, key, value.trim());
  if (!touched) return;
  markTouched(proposal, touched);
  if (key.startsWith("row:") && key.endsWith(":value")) showTotals(proposal);
  stale = true;
  touch(proposal);
}

function markTouched(proposal, name) {
  proposal.touchedSections = { ...proposal.touchedSections, [name]: nowIso() };
  document.querySelector(`[data-nav="${name}"]`)?.classList.add("updated");
}

function showTotals(proposal) {
  proposal.investment.tables.forEach((table) => {
    const node = document.querySelector(`[data-total="${table.id}"]`);
    if (node) node.textContent = formatMoney(tableTotal(table.rows));
  });
  document.querySelector("[data-grand-total]").textContent = formatMoney(investmentTotal(proposal.investment.tables));
}

/** Mudança de estrutura (linhas e tabelas) na proposta aberta. */
function change(name, mutate) {
  const proposal = activeProposal();
  if (!proposal) return;
  remember(proposal.id);
  mutate(proposal);
  markTouched(proposal, name);
  touch(proposal);
  render();
}

const findTable = (proposal, id) => proposal.investment.tables.find((table) => table.id === id);
const newRow = (item) => ({ id: uid(), item, description: "", value: 0, label: "", invalid: "" });

function focusField(key) {
  const node = editNodes(key)[0] || document.getElementById(key);
  node?.scrollIntoView({ block: "center", behavior: "instant" });
  node?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- propostas

async function addProposal(proposal) {
  await flush();
  remember(proposal.id);
  proposals.push(proposal);
  activeId = proposal.id;
  counters = registerNumber(counters, proposal.meta.number, proposals);
  touch(proposal);
  await Promise.all([flush(), saveSetting({ id: "numbering", counters })]);
  render();
  scrollTo({ top: 0, behavior: "instant" });
}

async function deleteActive() {
  const proposal = activeProposal();
  if (!proposal || !confirm(`Excluir a proposta ${proposal.meta.number}? Ela sai apenas deste navegador.`)) return;
  remember(proposal.id);
  const others = proposals.filter((item) => item.id !== proposal.id);
  counters = registerNumber(counters, proposal.meta.number, others);
  try {
    await dropProposal(proposal.id);
    await saveSetting({ id: "numbering", counters });
  } catch (error) {
    console.error("Falha ao excluir", error);
    undoStack.pop();
    notice = "Não foi possível excluir a proposta. Tente de novo.";
  }
  render();
}

async function saveStandard(keys) {
  const proposal = activeProposal();
  template = { ...template, ...Object.fromEntries(keys.map((key) => [key, proposal.standard[key]])) };
  await saveSetting(template);
  notice = "Pronto. As próximas propostas começam com estes textos, e as que já existem continuam como estão.";
  render();
}

// ---------------------------------------------------------------- exportação

function preparePrint() {
  if (stale) render();
  const proposal = activeProposal();
  if (proposal) document.title = pdfFilename(proposal);
}

async function exportPdf({ force = false } = {}) {
  const proposal = activeProposal();
  if (!proposal) return;
  flush();
  document.activeElement?.blur?.();
  render();
  const issues = findIssues(proposal, proposals);
  if (overflowed) issues.push({ key: "fechamento", message: "Um trecho é maior que uma folha inteira e será cortado." });
  if (issues.length && !force) {
    dialog.innerHTML = renderIssues(issues);
    dialog.showModal();
    return;
  }
  await document.fonts?.ready;
  print();
}

// ---------------------------------------------------------------- backup

async function downloadBackup() {
  const data = JSON.stringify(makeBackup(proposals, template, counters), null, 2);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  link.download = `backup-propostas-rucad-${new Date().toLocaleDateString("sv-SE")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  lastBackup = nowIso();
  await saveSetting({ id: "backup-info", at: lastBackup });
  render();
}

function chooseBackup() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", async () => {
    if (input.files[0]) await restoreBackup(await input.files[0].text());
  });
  input.click();
}

async function restoreBackup(raw) {
  await flush();
  try {
    const plan = planImport(raw, proposals, template);
    const incoming = [...plan.add, ...plan.copies];
    if (plan.templateDiffers && confirm("O backup tem textos padrão diferentes dos atuais. Usar os do backup nas próximas propostas?")) {
      template = plan.template;
      await saveSetting(template);
    }
    for (const proposal of incoming) {
      await storage.save(proposal);
      proposals.push(proposal);
    }
    for (const [year, number] of Object.entries(plan.counters)) counters[year] = Math.max(counters[year] || 0, Number(number) || 0);
    await saveSetting({ id: "numbering", counters });
    if (!activeId) activeId = newestId();
    notice = [
      `Backup restaurado: ${plan.add.length} proposta(s) adicionada(s)`,
      plan.copies.length ? `${plan.copies.length} diferente(s) da atual, incluída(s) como cópia` : "",
      plan.same ? `${plan.same} já estava(m) aqui` : "",
      plan.broken ? `${plan.broken} ilegível(is), ignorada(s)` : ""
    ].filter(Boolean).join("; ") + ".";
  } catch (error) {
    notice = `Não foi possível restaurar o backup. ${error.message}`;
  }
  render();
}

// ---------------------------------------------------------------- eventos

const actions = {
  open: (id) => openProposal(id),
  undo: () => travel(undoStack, redoStack),
  redo: () => travel(redoStack, undoStack),
  new: () => addProposal(blankProposal(template, nextNumber(proposals, counters))),
  duplicate: () => addProposal(duplicateOf(activeProposal(), nextNumber(proposals, counters))),
  delete: deleteActive,
  print: () => exportPdf(),
  "print-anyway": () => {
    dialog.close();
    return exportPdf({ force: true });
  },
  goto: (key) => {
    dialog.close();
    focusField(key);
  },
  backup: downloadBackup,
  restore: chooseBackup,
  dismiss: () => {
    notice = "";
    render();
  },
  "save-standard": (keys) => saveStandard(keys.split(",")),
  "add-table": () => {
    const id = uid();
    change("investimento", (proposal) => {
      proposal.investment.tables.push({ id, title: `Nova tabela ${proposal.investment.tables.length + 1}`, rows: [newRow("1")] });
    });
    focusField(`table:${id}`);
  },
  "delete-table": (id) =>
    change("investimento", (proposal) => {
      proposal.investment.tables = proposal.investment.tables.filter((table) => table.id !== id);
    }),
  "add-row": (id) => {
    let row;
    change("investimento", (proposal) => {
      const table = findTable(proposal, id);
      row = newRow(String(table.rows.length + 1));
      table.rows.push(row);
    });
    focusField(`row:${id}:${row.id}:description`);
  },
  "delete-row": (id) =>
    change("investimento", (proposal) => {
      const [tableId, rowId] = id.split(":");
      const table = findTable(proposal, tableId);
      table.rows = table.rows.filter((row) => row.id !== rowId);
      renumberRows(table);
    }),
  "add-schedule": () => {
    const id = uid();
    change("cronograma", (proposal) => proposal.schedule.push({ id, task: "", responsible: "", start: "", end: "" }));
    focusField(`schedule:${id}:task`);
  },
  "delete-schedule": (id) =>
    change("cronograma", (proposal) => {
      proposal.schedule = proposal.schedule.filter((row) => row.id !== id);
    })
};

let dragging = null;
const clearDropTarget = () => document.querySelectorAll(".drop-target").forEach((node) => node.classList.remove("drop-target"));

/** Linha sob o cursor, se a que está sendo arrastada puder ser solta ali. */
function dropRow(event) {
  const row = event.target.closest?.("[data-drag]");
  if (!row || !dragging || row.dataset.drag === dragging) return null;
  const group = (key) => key.slice(0, key.lastIndexOf(":"));
  return group(row.dataset.drag) === group(dragging) ? row : null;
}

function bindEvents() {
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;
    try {
      await actions[button.dataset.action](button.dataset.id);
    } catch (error) {
      console.error(error);
      notice = "Algo deu errado e a ação não foi concluída. O que já estava salvo continua salvo.";
      render();
    }
  });

  app.addEventListener("input", onInput);
  app.addEventListener("focusout", () => {
    if (rendering) return;
    leftField = true;
    settle();
  });
  app.addEventListener("keydown", (event) => {
    const node = event.target.closest?.("[data-edit]");
    if (node && event.key === "Enter" && !event.isComposing && !("multiline" in node.dataset)) {
      event.preventDefault();
      node.blur();
    }
  });
  app.addEventListener("paste", (event) => {
    const node = event.target.closest?.("[data-edit]");
    if (!node) return;
    event.preventDefault();
    const pasted = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    document.execCommand("insertText", false, "multiline" in node.dataset ? pasted : pasted.replace(/\s*\n\s*/g, " ").trim());
  });

  addEventListener("pointerdown", () => (pointerDown = true), true);
  for (const name of ["pointerup", "pointercancel", "dragend"]) {
    addEventListener(name, () => {
      pointerDown = false;
      settle();
    }, true);
  }

  app.addEventListener("dragstart", (event) => {
    const row = event.target.closest?.(".drag-handle")?.closest("[data-drag]");
    if (!row) return;
    dragging = row.dataset.drag;
    row.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", dragging);
  });
  app.addEventListener("dragover", (event) => {
    const row = dropRow(event);
    clearDropTarget();
    if (!row) return;
    event.preventDefault();
    row.classList.add("drop-target");
  });
  app.addEventListener("drop", (event) => {
    const row = dropRow(event);
    if (!row) return;
    event.preventDefault();
    const [kind, ...from] = dragging.split(":");
    const to = row.dataset.drag.split(":").slice(1);
    if (kind === "schedule") change("cronograma", (proposal) => moveRow(proposal.schedule, from[0], to[0]));
    else {
      change("investimento", (proposal) => {
        const table = findTable(proposal, from[0]);
        moveRow(table.rows, from[1], to[1]);
        renumberRows(table);
      });
    }
  });
  app.addEventListener("dragend", () => {
    dragging = null;
    clearDropTarget();
    document.querySelector(".dragging")?.classList.remove("dragging");
  });

  document.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || dialog.open) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) actions.redo();
    else actions.undo();
  });

  // Ctrl+P também passa por aqui, então o PDF nunca sai com a tela desatualizada.
  const screenTitle = document.title;
  addEventListener("beforeprint", preparePrint);
  addEventListener("afterprint", () => setTimeout(() => (document.title = screenTitle), 1000));

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
  });
  addEventListener("pagehide", flush);
  addEventListener("beforeunload", (event) => {
    if (saveError) event.preventDefault();
  });

  storage.onChange(async ({ type, id }) => {
    if (type === "setting") {
      if (id === "global-template") template = normalizeTemplate(await storage.getSetting(id));
      if (id === "numbering") counters = (await storage.getSetting(id))?.counters || counters;
      return;
    }
    // Com edição pendente aqui, a gravação decide se houve conflito.
    if (dirty.has(id)) return;
    await saving;
    const stored = type === "saved" ? await storage.load(id) : null;
    if (dirty.has(id)) return;
    forgetHistory(id);
    proposals = proposals.filter((item) => item.id !== id);
    if (stored) proposals.push(normalizeProposal(stored, template));
    if (!proposals.some((item) => item.id === activeId)) activeId = newestId();
    render();
  });
}

// ---------------------------------------------------------------- início

const isInsecure = () => location.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const secureUrl = () => location.href.replace(/^http:/, "https:").replace(/#.*$/, "");

async function start() {
  storage = await openStorage();
  const conflicts = await storage.recoverDrafts();
  const rawTemplate = await storage.getSetting("global-template");
  const raw = await storage.loadAll();
  template = normalizeTemplate(rawTemplate);
  counters = (await storage.getSetting("numbering"))?.counters || {};
  lastBackup = (await storage.getSetting("backup-info"))?.at || null;

  // Sem propostas neste endereço não há o que preservar: segue direto para o seguro.
  if (isInsecure() && !raw.length) {
    location.replace(secureUrl());
    return;
  }

  const outdated = raw.filter((record) => record?.schemaVersion !== SCHEMA_VERSION);
  if (outdated.length && !(await storage.getSetting("before-v3"))) {
    // Cópia intacta de tudo o que existia, antes de mudar o formato.
    await storage.putSetting({ id: "before-v3", at: nowIso(), proposals: raw, template: rawTemplate || null });
  }
  let broken = 0;
  for (const record of raw) {
    try {
      const proposal = normalizeProposal(record, template);
      if (record.schemaVersion !== SCHEMA_VERSION) await storage.save(proposal);
      proposals.push(proposal);
    } catch (error) {
      console.error("Proposta ilegível, mantida sem alteração", record, error);
      broken += 1;
    }
  }
  for (const conflict of conflicts) {
    const copy = { ...normalizeProposal(conflict, template), id: uid() };
    await storage.save(copy);
    proposals.push(copy);
  }
  if (!rawTemplate) await storage.putSetting(template);
  if (conflicts.length) notice = "Recuperei uma edição que não tinha terminado de salvar. Ela está na lista como uma cópia.";
  if (broken) notice = `${broken} proposta(s) não puderam ser lidas e foram mantidas sem alteração.`;

  activeId = newestId();
  bindEvents();
  render();
  navigator.storage?.persist?.().catch(() => {});
  document.fonts?.ready.then(render);
}

start().catch((error) => {
  console.error(error);
  app.innerHTML = `<div class="empty-state"><strong>Não foi possível abrir as propostas.</strong><p>Nada foi apagado. Recarregue a página e, se continuar, não limpe os dados do navegador.</p></div>`;
});
