# RUCAD Proposal Builder

Aplicação web para criar, guardar no navegador e exportar em PDF as propostas comerciais da RUCAD.

## Rodar localmente

```bash
npm run dev
```

Abra `http://127.0.0.1:4173`. Abrir o `index.html` direto do disco não funciona, porque o navegador bloqueia os módulos.

## Testes

```bash
npm ci
npm test
```

`npm run test:unit` cobre as regras (valores, numeração, backup) e `npm run test:e2e` usa o app em um Chromium real. Na primeira vez, rode `npx playwright install chromium`.

## Publicação

Todo push em `main` roda os testes e, se passarem, publica no GitHub Pages. `scripts/build.mjs` copia para `_site` só os arquivos do site.

## Organização

| Arquivo | Papel |
|---|---|
| `app.js` | Estado, edição, desfazer e eventos |
| `src/core.js` | Regras sem navegador: valores, datas, numeração, pendências, backup |
| `src/defaults.js` | Textos padrão da RUCAD |
| `src/storage.js` | Gravação, conflito entre abas e rascunho |
| `src/paginate.js` | Divisão do conteúdo em folhas A4 |
| `src/view.js` | HTML do editor e do documento |

## Dados

As propostas ficam só no navegador, em IndexedDB, com `localStorage` como alternativa. Não há servidor nem login. Use "Baixar backup" para guardar uma cópia e "Restaurar backup" para abri-la em outro computador. Restaurar nunca substitui uma proposta existente.

Cada endereço tem sua própria lista: `http://` e `https://` não enxergam as propostas um do outro.

Ao abrir pela primeira vez propostas da versão anterior, o app guarda uma cópia intacta delas no registro `before-v3` do IndexedDB.
