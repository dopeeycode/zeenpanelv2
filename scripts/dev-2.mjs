// Sobe uma segunda cópia do painel, sem parar a de `npm run dev`.
// Usa 127.0.0.1 porque o navegador divide o login entre portas de localhost: entrar em uma cópia tiraria você da outra.
import { spawn } from "node:child_process";

const WEB_PORT = 3100;
const API_PORT = 4100;
console.log(`\nSegunda cópia do painel: http://127.0.0.1:${WEB_PORT}\n`);

const child = spawn(
  `npx concurrently -k -n api,web "npm run dev -w api" "npm run dev -w web -- -H 127.0.0.1 -p ${WEB_PORT}"`,
  {
    shell: true,
    stdio: "inherit",
    env: {
      ...process.env,
      API_PORT: String(API_PORT),
      API_URL: `http://127.0.0.1:${API_PORT}`,
      NEXT_DIST_DIR: ".next-2",
    },
  },
);
child.on("exit", (code) => process.exit(code ?? 0));
