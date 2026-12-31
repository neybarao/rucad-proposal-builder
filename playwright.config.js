import { defineConfig } from "@playwright/test";

const PORT = 4174;

export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.js",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1440, height: 900 },
    locale: "pt-BR",
    // Um endereço que não é local, para testar o aviso de conexão insegura.
    launchOptions: { args: ["--host-resolver-rules=MAP rucad.test 127.0.0.1"] }
  },
  // Os testes rodam sobre os mesmos arquivos que vão para o site.
  webServer: {
    command: `node scripts/build.mjs && python3 -m http.server ${PORT} --bind 127.0.0.1 -d _site 2>/dev/null`,
    url: `http://127.0.0.1:${PORT}`
  }
});
