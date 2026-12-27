import { app } from "./app";
import { env } from "./config/env";
import { db } from "./infrastructure/database";
import { seed } from "./modules/auth/routes";
seed().then(() => {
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
