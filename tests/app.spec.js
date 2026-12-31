import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const field = (page, key) => page.locator(`#app [data-edit="${key}"]`).first();
const card = (page) => page.locator(".proposal-card");
const saved = (page) => expect(page.locator(".save-state")).toHaveText("Salvo em IndexedDB");

async function fill(page, key, value) {
  await field(page, key).click();
  await page.keyboard.press("ControlOrMeta+A");
  if (value) await page.keyboard.insertText(value);
  else await page.keyboard.press("Backspace");
}
const rowKey = async (page, name, index = 0) => page.locator(`#app [data-edit^="row:"][data-edit$=":${name}"]`).nth(index).getAttribute("data-edit");
const taskKey = async (page, name, index = 0) => page.locator(`#app [data-edit^="schedule:"][data-edit$=":${name}"]`).nth(index).getAttribute("data-edit");

async function open(page, { create = true } = {}) {
  await page.addInitScript(() => {
    window.prints = 0;
    window.print = () => {
      window.dispatchEvent(new Event("beforeprint"));
      window.prints += 1;
      window.printTitle = document.title;
    };
  });
  await page.goto("/");
  await page.locator(".app-shell").waitFor();
  if (create) {
    await page.click('[data-action="new"]');
    await expect(card(page)).toHaveCount(1);
    await saved(page);
  }
}
const reload = async (page) => {
  await page.reload();
  await page.locator(".app-shell").waitFor();
};
/** Texto de um campo inteiro, mesmo que dividido em várias folhas. */
const fullText = (page, key) =>
  page.evaluate((name) => {
    const nodes = [...document.querySelectorAll("#app [data-edit]")].filter((node) => node.dataset.edit === name);
    return nodes.map((node) => node.textContent + (node.dataset.separator || "")).join("");
  }, key);
/** Folhas cujo conteúdo passa da área útil, com as regras de impressão. */
async function clippedPages(page) {
  await page.emulateMedia({ media: "print" });
  return page.evaluate(() =>
    [...document.querySelectorAll(".page")].flatMap((sheet, index) => {
      if (!sheet.offsetHeight) return [];
      const limit = sheet.getBoundingClientRect().bottom - (20 * 96) / 25.4 + 1;
      const bottom = Math.max(...[...sheet.children].filter((node) => !node.matches(".page-bg")).map((node) => node.getBoundingClientRect().bottom));
      return bottom > limit ? [{ index, over: Math.round(bottom - limit) }] : [];
    })
  );
}

test.beforeEach(async ({ page }) => {
  page.failures = [];
  page.on("pageerror", (error) => page.failures.push(error.message));
  // Os testes não dependem da rede.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
});
test.afterEach(async ({ page }) => expect(page.failures).toEqual([]));

test("cliente e número ficam iguais no documento inteiro", async ({ page }) => {
  await open(page);
  await fill(page, "meta:client", "ACME");
  await fill(page, "meta:number", "00099/2026");
  for (const [key, value] of [["meta:client", "ACME"], ["meta:number", "00099/2026"]]) {
    const texts = await page.locator(`#app [data-edit="${key}"]`).allInnerTexts();
    expect(texts).toEqual([value, value]);
  }
  await expect(card(page)).toContainText("ACME");
});

test("trocar de proposta logo após digitar não perde a edição", async ({ page }) => {
  await open(page);
  await page.click('[data-action="new"]');
  await expect(card(page)).toHaveCount(2);
  await fill(page, "meta:client", "RAPIDO");
  await page.locator(".proposal-card:not(.active)").click();
  await expect(field(page, "meta:client")).not.toHaveText("RAPIDO");
  await saved(page);
  await reload(page);
  await expect(card(page).filter({ hasText: "RAPIDO" })).toHaveCount(1);
});

test("recarregar logo após digitar não perde a edição", async ({ page }) => {
  await open(page);
  await fill(page, "meta:client", "RAPIDO");
  await reload(page);
  await expect(field(page, "meta:client")).toHaveText("RAPIDO");
  await expect(card(page)).toHaveCount(1);
});

test("rascunho recupera a edição se a gravação não chegou a acontecer", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("cheio", "QuotaExceededError");
    };
  });
  await fill(page, "meta:client", "RECUPERADO");
  await expect(page.locator(".save-state")).toHaveClass(/error/);
  await expect(page.locator(".save-state")).toContainText("Não foi possível salvar");
  page.on("dialog", (dialog) => dialog.accept());
  await reload(page);
  await expect(field(page, "meta:client")).toHaveText("RECUPERADO");
  // O erro simulado também aparece no console da página, como esperado.
  page.failures = page.failures.filter((message) => message !== "cheio");
});

test("textos da RUCAD valem por proposta e só viram padrão quando pedido", async ({ page }) => {
  await open(page);
  await fill(page, "engineer:0", "Maria Teste");
  await fill(page, "standard:validity", "Validade de 30 dias.");
  await saved(page);
  await reload(page);
  await expect(field(page, "engineer:0")).toHaveText("Maria Teste");
  await page.click('[data-action="new"]');
  await expect(card(page)).toHaveCount(2);
  await expect(field(page, "engineer:0")).toHaveText("Jônatas de Almeida Carvalho");
  await fill(page, "engineer:0", "Novo Padrão");
  await page.locator(".topbar").click();
  await page.locator('[data-action="save-standard"]').click();
  await page.click('[data-action="new"]');
  await expect(card(page)).toHaveCount(3);
  await expect(field(page, "engineer:0")).toHaveText("Novo Padrão");
  await card(page).last().click();
  await expect(field(page, "engineer:0")).toHaveText("Maria Teste");
});

test("observação do cronograma apagada continua apagada", async ({ page }) => {
  await open(page);
  await fill(page, "notes", "");
  await saved(page);
  await reload(page);
  await expect(field(page, "notes")).toHaveText("");
});

test("valor não reconhecido fica marcado, fora do total e trava a exportação", async ({ page }) => {
  await open(page);
  const key = await rowKey(page, "value");
  await fill(page, key, "1.500,50");
  await expect(page.locator("[data-grand-total]")).toHaveText(/1\.500,50/);
  await fill(page, key, "2x 1.500,00");
  await expect(page.locator("[data-grand-total]")).toHaveText(/R\$\s0,00/);
  await page.locator(".topbar").click();
  await expect(field(page, key)).toHaveClass(/invalid/);
  await page.click('[data-action="print"]');
  await expect(page.locator("#dialog")).toContainText('não entendi o valor "2x 1.500,00"');
  expect(await page.evaluate(() => window.prints)).toBe(0);
  await page.locator("#dialog .issue", { hasText: "não entendi" }).click();
  await expect(field(page, key)).toBeFocused();
  await fill(page, key, "A combinar");
  await saved(page);
  await reload(page);
  await expect(field(page, key)).toHaveText("A combinar");
});

test("exportar mesmo assim imprime com o nome certo", async ({ page }) => {
  await open(page);
  await fill(page, "meta:client", "Água & Luz");
  await fill(page, "meta:number", "00099/2026");
  await page.click('[data-action="print"]');
  await page.click('[data-action="print-anyway"]');
  await expect.poll(() => page.evaluate(() => window.printTitle)).toBe("00099-2026_Agua_e_Luz_Proposta_Rucad");
});

test("textos e tabelas longos passam para a folha seguinte sem corte", async ({ page }) => {
  await open(page);
  const lines = (count, end) => [...Array.from({ length: count }, (_, i) => `${i + 1}. Item com descrição técnica de comprimento normal para uma obra.`), end].join("\n");
  const long = {
    "standard:presentation": `${"Texto corrido sem nenhuma quebra de linha, apenas frases. ".repeat(120)}FIM`,
    "block:opening": lines(40, "FIM"),
    "block:scope": lines(130, "FIM"),
    "block:compliance": lines(50, "FIM"),
    "block:notes": lines(90, "FIM"),
    "block:guarantees": lines(70, "FIM"),
    "block:payment": lines(60, "FIM"),
    notes: lines(60, "FIM"),
    [await rowKey(page, "description")]: lines(110, "FIM"),
    [await taskKey(page, "task")]: lines(60, "FIM")
  };
  for (const [key, value] of Object.entries(long)) await fill(page, key, value);
  await page.locator(".topbar").click();
  for (let i = 0; i < 25; i += 1) await page.locator('[data-action="add-schedule"]').click();
  // Datas em todas as tarefas, para o Gantt também passar de uma folha.
  const dates = page.locator('#app [data-edit$=":start"], #app [data-edit$=":end"]');
  await dates.evaluateAll((nodes) => nodes.forEach((node) => {
    node.textContent = "01/06/26";
    node.dispatchEvent(new Event("input", { bubbles: true }));
  }));
  await saved(page);
  await reload(page);
  for (const [key, value] of Object.entries(long)) expect(await fullText(page, key), key).toBe(value);
  expect(await page.locator(".gantt-row").count()).toBe(28);
  expect(await clippedPages(page)).toEqual([]);
  const sheets = await page.locator(".page:visible").count();
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(sheets);
});

test("editar um trecho na segunda folha não altera o resto do texto", async ({ page }) => {
  await open(page);
  const source = Array.from({ length: 80 }, (_, i) => `${i + 1}. Linha do escopo.`).join("\n");
  await fill(page, "block:scope", source);
  await page.locator(".topbar").click();
  const parts = page.locator('#app [data-edit="block:scope"]');
  await expect.poll(() => parts.count()).toBeGreaterThan(1);
  await parts.last().click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Mais.");
  await page.locator(".topbar").click();
  await expect.poll(() => fullText(page, "block:scope")).toBe(`${source} Mais.`);
});

test("clicar de uma célula para outra mantém o foco e os botões respondem", async ({ page }) => {
  await open(page);
  const start = await taskKey(page, "start");
  const end = await taskKey(page, "end");
  await fill(page, start, "18/05/26");
  await fill(page, end, "28/05/26");
  await page.waitForTimeout(100);
  await expect(field(page, end)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.waitForTimeout(100);
  await expect(field(page, start)).toHaveText("18/05/26");
  await expect(field(page, end)).toHaveText("28/05/26");
  await expect(page.locator(".gantt-row")).toHaveCount(1);
  await fill(page, start, "19/05/26");
  await page.locator('[data-action="delete-schedule"]').first().click();
  await expect(page.locator('[data-drag^="schedule:"]')).toHaveCount(2);
});

test("digitação seguida é desfeita de uma vez, sem afetar outra proposta", async ({ page }) => {
  await open(page);
  await page.click('[data-action="new"]');
  await expect(card(page)).toHaveCount(2);
  const before = await field(page, "block:payment").innerText();
  await field(page, "block:payment").click();
  await page.keyboard.type("0123456789");
  await page.click('[data-action="undo"]');
  await expect(field(page, "block:payment")).toHaveText(before);
  await page.click('[data-action="redo"]');
  await expect(field(page, "block:payment")).toContainText("0123456789");
  page.on("dialog", (dialog) => dialog.accept());
  await page.click('[data-action="delete"]');
  await expect(card(page)).toHaveCount(1);
  await page.click('[data-action="undo"]');
  await expect(card(page)).toHaveCount(2);
  await expect(field(page, "block:payment")).toContainText("0123456789");
  await saved(page);
  await reload(page);
  await expect(card(page)).toHaveCount(2);
});

test("duas abas se atualizam e desfazer não apaga o trabalho da outra", async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await open(other, { create: false });
  await fill(page, "meta:client", "ABA UM");
  await expect(field(other, "meta:client")).toHaveText("ABA UM");
  await fill(other, "meta:contact", "ABA DOIS");
  await expect(field(page, "meta:contact")).toHaveText("ABA DOIS");
  await expect(field(page, "meta:client")).toHaveText("ABA UM");
  await fill(page, "meta:title", "Obra");
  await other.click('[data-action="new"]');
  await expect(card(page)).toHaveCount(2);
  await page.click('[data-action="undo"]');
  await saved(page);
  await reload(other);
  await expect(card(other)).toHaveCount(2);
});

test("edição simultânea em duas abas guarda as duas versões", async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await open(other, { create: false });
  const edit = (target, value) =>
    target.evaluate((text) => {
      const node = document.querySelector('#app [data-edit="meta:client"]');
      node.textContent = text;
      node.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  await Promise.all([edit(page, "VERSAO A"), edit(other, "VERSAO B")]);
  await expect(card(page)).toHaveCount(2);
  await expect(card(page).filter({ hasText: "VERSAO A" })).toHaveCount(1);
  await expect(card(page).filter({ hasText: "VERSAO B" })).toHaveCount(1);
});

test("duplicar e excluir não repetem número", async ({ page }) => {
  await open(page);
  const year = new Date().getFullYear();
  await page.click('[data-action="duplicate"]');
  await expect(field(page, "meta:number")).toHaveText(`00002/${year}`);
  page.on("dialog", (dialog) => dialog.accept());
  await page.click('[data-action="delete"]');
  await expect(card(page)).toHaveCount(1);
  await page.click('[data-action="new"]');
  await expect(field(page, "meta:number")).toHaveText(`00003/${year}`);
});

test("backup baixado restaura tudo em outro navegador", async ({ page, browser }) => {
  await open(page);
  await fill(page, "meta:client", "ACME");
  await saved(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.click('[data-action="backup"]')]);
  const path = await download.path();
  expect(JSON.parse(readFileSync(path, "utf8")).proposals).toHaveLength(1);
  const context = await browser.newContext();
  const fresh = await context.newPage();
  await open(fresh, { create: false });
  for (const expected of ["1 proposta(s) adicionada(s)", "1 já estava(m) aqui"]) {
    const [chooser] = await Promise.all([fresh.waitForEvent("filechooser"), fresh.click('[data-action="restore"]')]);
    await chooser.setFiles(path);
    await expect(fresh.locator(".notice")).toContainText(expected);
  }
  await reload(fresh);
  await expect(card(fresh)).toHaveCount(1);
  await expect(field(fresh, "meta:client")).toHaveText("ACME");
  await context.close();
});

test("reordenar linhas arrastando renumera os itens", async ({ page }) => {
  await open(page);
  await fill(page, await rowKey(page, "description"), "Primeira");
  await page.locator('[data-action="add-row"]').first().click();
  // Arrasta logo após digitar, ainda com o cursor no campo.
  await page.keyboard.type("Segunda");
  const rows = page.locator(".doc-table").first().locator("tbody tr");
  const handle = await rows.nth(1).locator(".drag-handle").boundingBox();
  const target = await rows.nth(0).boundingBox();
  await page.mouse.move(handle.x + 8, handle.y + 8);
  await page.mouse.down();
  await page.mouse.move(handle.x + 4, handle.y + 2, { steps: 3 });
  await page.waitForTimeout(100);
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(rows.nth(0)).toContainText("Segunda");
  await expect(rows.nth(0).locator("td").first()).toHaveText("1");
  await expect(rows.nth(1).locator("td").first()).toHaveText("2");
});

test("colar texto formatado mantém só o texto", async ({ page }) => {
  await open(page);
  await field(page, "block:scope").click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/html", "<b>Um</b><img src=x>");
    data.setData("text/plain", "Um\r\nDois");
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await page.locator(".topbar").click();
  await expect.poll(() => fullText(page, "block:scope")).toBe("Um\nDois");
});

test("endereço sem HTTPS com propostas avisa em vez de escondê-las", async ({ page, baseURL }) => {
  const url = baseURL.replace("127.0.0.1", "rucad.test");
  // Abre um arquivo qualquer do mesmo endereço para plantar uma proposta antiga.
  await page.goto(`${url}/styles.css`);
  await seedOldData(page);
  await page.goto(url);
  await expect(page.locator(".notice-warn")).toContainText("sem conexão segura");
  await expect(page.locator(".notice-warn a")).toHaveAttribute("href", /^https:/);
  await expect(card(page)).toHaveCount(2);
});

test("endereço sem HTTPS e sem propostas vai para o seguro", async ({ page, baseURL }) => {
  const request = page.waitForRequest((item) => item.url().startsWith("https://rucad.test"));
  await page.goto(baseURL.replace("127.0.0.1", "rucad.test")).catch(() => {});
  await request;
});

/** Dados no formato que a versão publicada em 10/10/2026 grava. */
async function seedOldData(page) {
  const old = JSON.parse(readFileSync(new URL("./fixtures/dados-antigos.json", import.meta.url), "utf8"));
  await page.evaluate(
    ({ proposals, template }) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("rucad-propostas-db", 2);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("proposals", { keyPath: "id" });
          request.result.createObjectStore("settings", { keyPath: "id" });
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const transaction = request.result.transaction(["proposals", "settings"], "readwrite");
          proposals.forEach((proposal) => transaction.objectStore("proposals").put(proposal));
          transaction.objectStore("settings").put(template);
          transaction.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
      }),
    old
  );
  return old;
}

test("propostas da versão anterior abrem sem nenhuma perda", async ({ page }) => {
  await page.goto("/styles.css");
  const old = await seedOldData(page);
  await open(page, { create: false });
  await expect(card(page)).toHaveCount(2);
  const readAll = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const request = indexedDB.open("rucad-propostas-db");
          request.onsuccess = () => {
            const transaction = request.result.transaction(["proposals", "settings"]);
            const proposals = transaction.objectStore("proposals").getAll();
            const backup = transaction.objectStore("settings").get("before-v3");
            transaction.oncomplete = () => resolve({ proposals: proposals.result, backup: backup.result });
          };
        })
    );
  const { proposals, backup } = await readAll();
  expect(backup.proposals).toEqual(old.proposals);
  for (const source of old.proposals) {
    const now = proposals.find((proposal) => proposal.id === source.id);
    expect(now).toMatchObject(source);
    const { id, ...standard } = old.template;
    expect(now.standard).toEqual(standard);
  }
  await expect(page.locator("[data-grand-total]")).toHaveText(/410\.500,00/);
  expect(await clippedPages(page)).toEqual([]);
});
