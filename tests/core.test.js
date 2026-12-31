import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEdit, blankProposal, duplicateOf, findIssues, ganttItems, investmentTotal, makeBackup, nextNumber,
  normalizeProposal, normalizeTemplate, parseMoney, planImport, registerNumber
} from "../src/core.js";
import { splitToFit } from "../src/paginate.js";

const template = normalizeTemplate(null);
const blank = (number = "00001/2026") => blankProposal(template, number, new Date(2026, 4, 15));

test("valores claros são lidos corretamente", () => {
  const cases = {
    "1.500,50": 1500.5, "R$ 1.234.567,89": 1234567.89, "R$\u00a068.000,00": 68000, 1500: 1500, "1.500": 1500,
    "1500.50": 1500.5, "39,470.00": 39470, "-200,00": -200, "R$ -200,00": -200, "-R$ 200": -200, "0,1": 0.1, "": 0
  };
  for (const [input, value] of Object.entries(cases)) assert.deepEqual(parseMoney(input), { value, label: "", invalid: "" }, input);
});

test("valores ambíguos são recusados em vez de adivinhados", () => {
  for (const input of ["2x 1.500,00", "50 mil", "10.000,00 a 12.000,00", "1.50.000", "39,470", "12,50,00", "-", "R$", "--5", "1,5,"]) {
    const result = parseMoney(input);
    assert.equal(result.invalid, input);
    assert.equal(result.value, 0);
  }
});

test("textos sem número viram rótulo", () => {
  for (const label of ["Incluso", "A combinar", "Por conta do cliente"]) assert.deepEqual(parseMoney(label), { value: 0, label, invalid: "" });
});

test("a soma não acumula erro de centavos", () => {
  const rows = Array.from({ length: 10 }, () => ({ value: 0.1 }));
  assert.equal(investmentTotal([{ rows }, { rows }]), 2);
});

test("a numeração segue por ano e não reaproveita número excluído", () => {
  const list = [blank("00044/2026"), blank("00007/2025")];
  assert.equal(nextNumber(list, {}, 2026), "00045/2026");
  assert.equal(nextNumber(list, {}, 2027), "00001/2027");
  const counters = registerNumber({}, "00044/2026", [list[1]]);
  assert.equal(nextNumber([list[1]], counters, 2026), "00045/2026");
  assert.deepEqual(registerNumber({ 2026: 44 }, "99999/2026"), { 2026: 44 });
});

test("proposta nova não carrega dados de outro cliente e cobra o que falta", () => {
  const proposal = blank();
  assert.doesNotMatch(JSON.stringify(proposal), /MRV|Castelo|Wellington Arruda|100 DIAS/);
  assert.equal(proposal.meta.date, "Campo Grande - MS, 15 de maio de 2026.");
  const keys = findIssues(proposal).map((issue) => issue.key);
  for (const key of ["meta:client", "meta:title", "block:scope", "block:opening", "investimento"]) assert.ok(keys.includes(key), key);
});

test("pendências apontam número repetido, valor inválido e datas trocadas", () => {
  const proposal = blank("00044/2026");
  proposal.investment.tables[0].rows[0].invalid = "50 mil";
  Object.assign(proposal.schedule[0], { start: "10/05/26", end: "01/05/26" });
  const messages = findIssues(proposal, [proposal, blank("44/2026")]).map((issue) => issue.message).join("\n");
  assert.match(messages, /já usa o número/);
  assert.match(messages, /não entendi o valor "50 mil"/);
  assert.match(messages, /término é antes do início/);
});

test("campo apagado continua vazio ao reabrir", () => {
  const proposal = { ...blank(), scheduleNotes: "" };
  proposal.blocks.compliance = "";
  const again = normalizeProposal(JSON.parse(JSON.stringify(proposal)), template);
  assert.equal(again.scheduleNotes, "");
  assert.equal(again.blocks.compliance, "");
  assert.deepEqual(again, proposal);
});

test("formato antigo com materials e services é mantido", () => {
  const old = { id: "a1", meta: { number: "00010/2026", client: "X" }, investment: { materials: [{ id: "r", item: "1", description: "Poste", value: 10 }], services: [] } };
  const proposal = normalizeProposal(old, template);
  assert.equal(proposal.meta.client, "X");
  assert.equal(investmentTotal(proposal.investment.tables), 10);
  assert.equal(proposal.standard.bank, template.bank);
});

test("editar banco e engenheiro altera só a linha certa", () => {
  const proposal = blank();
  const lines = proposal.standard.bank.split("\n").filter(Boolean);
  const index = lines.findIndex((line) => line === "Agência: 0001");
  applyEdit(proposal, `bank:${index}`, "7777");
  applyEdit(proposal, "engineer:0", "Maria Teste");
  assert.equal(proposal.standard.bank, template.bank.replace("Agência: 0001", "Agência: 7777"));
  assert.equal(proposal.standard.engineers, template.engineers.replace("Jônatas de Almeida Carvalho", "Maria Teste"));
});

test("duplicar cria identificadores e número próprios", () => {
  const source = blank("00001/2026");
  const copy = duplicateOf(source, "00002/2026");
  assert.notEqual(copy.id, source.id);
  assert.notEqual(copy.investment.tables[0].rows[0].id, source.investment.tables[0].rows[0].id);
  assert.equal(copy.meta.number, "00002/2026");
});

test("Gantt ignora datas impossíveis", () => {
  const rows = [["31/02/26", "01/03/26"], ["01/03/26", "02/03/2026"], ["05/03/26", "01/03/26"]].map(([start, end]) => ({ start, end }));
  assert.equal(ganttItems(rows).length, 1);
});

test("backup vai e volta sem perda e nunca sobrescreve", () => {
  const a = blank("00001/2026");
  const b = blank("00002/2026");
  const raw = JSON.stringify(makeBackup([a, b], template, { 2026: 2 }));
  assert.deepEqual(planImport(raw, [], template).add, [a, b]);
  const changed = structuredClone(a);
  changed.meta.client = "Editado depois";
  const plan = planImport(raw, [changed, b], template);
  assert.deepEqual([plan.add.length, plan.copies.length, plan.same], [0, 1, 1]);
  assert.notEqual(plan.copies[0].id, a.id);
  assert.throws(() => planImport("{}", [], template), /não é um backup/);
  assert.throws(() => planImport("x", [], template), /não é um backup/);
  const hostile = structuredClone(a);
  hostile.id = 'x"><img src=x>';
  assert.match(planImport(JSON.stringify(makeBackup([hostile, null, { id: 1 }], template, {})), [], template).add[0].id, /^[\w-]+$/);
});

test("divisão de texto preserva cada caractere", () => {
  const source = "Primeira frase. Segunda frase com mais texto.\n\n1. Item um\n2. Item dois\n\nFim";
  for (let size = 9; size < source.length; size += 1) {
    let rest = source;
    let joined = "";
    for (;;) {
      const part = rest.length > size && splitToFit(rest, (value) => value.length <= size);
      if (!part) break;
      assert.ok(part.head.length <= size);
      joined += part.head + part.separator;
      rest = part.tail;
    }
    assert.equal(joined + rest, source);
  }
});
