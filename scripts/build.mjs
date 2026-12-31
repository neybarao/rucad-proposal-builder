// Monta em _site só o que o site precisa e carimba a versão nos endereços dos
// arquivos, para o navegador nunca misturar módulos de versões diferentes.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const version = (process.env.GITHUB_SHA || String(Date.now())).slice(0, 12);
const out = "_site";

rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/src`, { recursive: true });
cpSync("assets", `${out}/assets`, { recursive: true });

const stamp = (file, pattern) => {
  const source = readFileSync(file, "utf8");
  const result = source.replace(pattern, (_, before, path, after) => `${before}${path}?v=${version}${after}`);
  writeFileSync(`${out}/${file}`, result);
};

stamp("index.html", /((?:href|src)=")((?:app\.js|styles\.css))(")/g);
stamp("styles.css", /$^/g);
for (const file of ["app.js", ...readdirSync("src").map((name) => `src/${name}`)]) {
  stamp(file, /(from ")(\.{1,2}\/[^"]+\.js)(")/g);
}
