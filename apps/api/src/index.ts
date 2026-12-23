import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { demoSeed } from "./demo.js";
import { createMemoryStore } from "./store.js";

// Produção é o padrão: só o script "dev" passa --dev, então esquecer uma variável não afrouxa nada.
const production = !process.argv.includes("--dev");
const config = await loadConfig(process.env, { production });
const seed = config.demoFor ? demoSeed(config.demoFor) : undefined;
const store = createMemoryStore(config.admins, config.invitationCodes, seed);
const app = await createApp({ store, production, demo: Boolean(seed) });

serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  console.log(`API do ZeenPanel em http://localhost:${port}`);
});
