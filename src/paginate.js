// Distribui o conteúdo em folhas A4 medindo o tamanho real de cada trecho.
// Nada é cortado: o que não cabe continua na folha seguinte.
const PAGE_MM = 297 - 30 - 20; // altura da folha menos as margens de cima e de baixo
const NICE_BREAK = 0.6;

/**
 * Maior começo de `text` que cabe, preferindo quebrar em fim de linha e depois em
 * fim de frase. Devolve { head, separator, tail }, ou null se nem uma palavra cabe.
 */
export function splitToFit(text, fits) {
  const breaks = [...text.matchAll(/\s+/g)]
    .map((match) => ({ end: match.index, separator: match[0] }))
    .filter(({ end, separator }) => end > 0 && end + separator.length < text.length);
  const largest = (count, fitsAt) => {
    let low = 0;
    let high = count;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fitsAt(middle - 1)) low = middle;
      else high = middle - 1;
    }
    return low - 1;
  };
  const cut = ({ end, separator }) => ({ head: text.slice(0, end), separator, tail: text.slice(end + separator.length) });

  const last = largest(breaks.length, (index) => fits(text.slice(0, breaks[index].end)));
  if (last < 0) return null;
  const usable = breaks.slice(0, last + 1).filter(({ end }) => end >= breaks[last].end * NICE_BREAK);
  const best =
    usable.findLast(({ separator }) => separator.includes("\n")) ||
    usable.findLast(({ end }) => /[.!?;:]/.test(text[end - 1]) && !/(^|\s)\d+\.$/.test(text.slice(0, end))) ||
    breaks[last];
  return cut(best);
}

/** Último recurso para uma "palavra" maior que a folha inteira. */
function splitAnywhere(text, fits) {
  let size = text.length - 1;
  while (size > 1 && !fits(text.slice(0, size))) size = Math.floor(size / 2);
  return { head: text.slice(0, size), separator: "", tail: text.slice(size) };
}

export function createPaginator(measureEl) {
  const pages = [];
  let page = null;
  let overflowed = false;
  measureEl.innerHTML = `<div style="height:${PAGE_MM}mm"></div>`;
  const limit = measureEl.firstElementChild.getBoundingClientRect().height;

  const fits = (html) => {
    measureEl.innerHTML = page.parts.join("") + html;
    return measureEl.getBoundingClientRect().height <= limit + 0.5;
  };
  const isEmpty = () => page.parts.length === 0;
  const start = (options = {}) => {
    page = { ...options, parts: [] };
    pages.push(page);
  };
  const next = () => start({ className: page.className });

  const block = (html) => {
    if (!html) return;
    if (!isEmpty() && !fits(html)) next();
    if (isEmpty() && !fits(html)) overflowed = true;
    page.parts.push(html);
  };

  /** `wrap(text, { fragment, separator, continued })` monta o HTML de um trecho. */
  const textBlock = (value, wrap) => {
    let rest = value;
    let index = 0;
    for (;;) {
      const continued = index > 0;
      const whole = wrap(rest, { fragment: continued ? index : null, separator: "", continued });
      if (fits(whole)) {
        page.parts.push(whole);
        return;
      }
      const render = (text, separator = "") => wrap(text, { fragment: index, separator, continued });
      let part = splitToFit(rest, (text) => fits(render(text)));
      if (!part) {
        if (!isEmpty()) {
          next();
          continue;
        }
        if (rest.length < 2) {
          overflowed = true;
          page.parts.push(whole);
          return;
        }
        part = splitAnywhere(rest, (text) => fits(render(text)));
      }
      page.parts.push(render(part.head, part.separator));
      rest = part.tail;
      index += 1;
      next();
    }
  };

  /**
   * Tabela que continua na folha seguinte. `row(item, part)` monta uma linha,
   * `wrap(rowsHtml, { continued, last })` monta a tabela e `longText(item)` devolve o
   * texto que pode ser dividido quando uma única linha é maior que a folha.
   */
  const tableBlock = (items, { row, wrap, longText = () => "" }) => {
    let rows = [];
    let continued = false;
    const attempt = (html, last) => fits(wrap([...rows, html].join(""), { continued, last }));
    const close = (last) => {
      page.parts.push(wrap(rows.join(""), { continued, last }));
      rows = [];
    };
    if (!items.length) {
      block(wrap("", { continued: false, last: true }));
      return;
    }
    items.forEach((item, position) => {
      const last = position === items.length - 1;
      let rest = longText(item);
      let index = 0;
      for (;;) {
        const html = index ? row(item, { text: rest, fragment: index, separator: "" }) : row(item);
        if (attempt(html, last)) {
          rows.push(html);
          break;
        }
        if (rows.length) {
          close(false);
          continued = true;
          next();
          continue;
        }
        if (!isEmpty()) {
          next();
          continue;
        }
        if (rest.length < 2) {
          overflowed = true;
          rows.push(html);
          break;
        }
        const render = (text, separator = "") => row(item, { text, fragment: index, separator });
        const check = (text) => attempt(render(text), false);
        const part = splitToFit(rest, check) || splitAnywhere(rest, check);
        rows.push(render(part.head, part.separator));
        rest = part.tail;
        index += 1;
        close(false);
        continued = true;
        next();
      }
    });
    close(true);
  };

  return {
    start,
    block,
    textBlock,
    tableBlock,
    finish() {
      measureEl.innerHTML = "";
      return { pages, overflowed };
    }
  };
}
