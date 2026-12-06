import type { Env } from "./env";
import { runTick } from "./scheduler";

export default {
  async scheduled(controller, env) {
    await runTick(env, controller.scheduledTime);
  },

  // The bot is cron-driven; this only confirms the Worker is deployed.
  async fetch() {
    return new Response("fplbot is running\n");
  },
} satisfies ExportedHandler<Env>;
