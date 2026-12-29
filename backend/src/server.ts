import { app } from "./app";
import { env } from "./config/env";
import { db } from "./infrastructure/database";
import { seed } from "./modules/auth/routes";
import { poolBusy } from "./infrastructure/pool";
import { setTimeout as sleep } from "node:timers/promises";

async function initialize() {
  for (let attempt = 0; ; attempt++) {
    try {
      return await seed();
    } catch (error) {
      if (!poolBusy(error) || attempt >= 6) throw error;
      const delay = Math.min(1000 * 2 ** attempt, 8000);
      console.warn(`Database sessions busy, retrying demo setup in ${delay}ms`);
      await sleep(delay);
    }
  }
}
initialize().then(() => {
  const server = app.listen(env.PORT, process.env.API_HOST || "0.0.0.0", () =>
    console.log("Tomato API on " + env.PORT),
  );
  for (const sig of ["SIGTERM", "SIGINT"])
    process.once(sig, () => {
      server.close();
      server.closeAllConnections();
      db.$disconnect().finally(() => process.exit());
    });
});
