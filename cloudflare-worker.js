import { DurableObject } from "cloudflare:workers";

export class TelegramRunner extends DurableObject {
  async ensureRunning() {
    const container = this.ctx.container;
    if (!container) throw new Error("Container binding missing");

    if (!container.running) {
      const settings = {};
      for (const key of ["API_ID", "API_HASH", "SESSION", "AUTHS"]) {
        const value = this.env[key];
        if (!value) throw new Error(`Missing Worker secret: ${key}`);
        settings[key] = value;
      }

      container.start({
        image: container.images.base,
        instance: "basic",
        enableInternet: true,
        env: settings,
      });
    }

    await container.setInactivityTimeout(10 * 60 * 1000);
  }
}

export default {
  async scheduled(_controller, env) {
    await env.TELEGRAM_RUNNER.getByName("singleton").ensureRunning();
  },
};
