import { DurableObject } from "cloudflare:workers";

const RUNNER_NAME = "singleton";
const PREVIOUS_PLACEMENT_STOPPED = "previousPlacementStopped";

export class TelegramRunner extends DurableObject {
  async stopContainer() {
    const container = this.ctx.container;
    if (!container) throw new Error("Container binding missing");
    if (container.running) await container.destroy();
  }

  async ensureRunning() {
    const container = this.ctx.container;
    if (!container) throw new Error("Container binding missing");
    const image = container.images.base;
    if (!image) throw new Error("Telegram container image missing");

    await this.ctx.blockConcurrencyWhile(async () => {
      const runningImage = container.running ? (await container.inspect())?.image : undefined;
      const imageChanged = runningImage && runningImage !== image;
      if (container.running && !imageChanged) return;

      const settings = {};
      for (const key of ["API_ID", "API_HASH", "SESSION", "AUTHS"]) {
        const value = this.env[key];
        if (!value) throw new Error(`Missing Worker secret: ${key}`);
        settings[key] = value;
      }

      if (!await this.ctx.storage.get(PREVIOUS_PLACEMENT_STOPPED)) {
        // Stop the original placement before reusing its Telegram session.
        await this.env.TELEGRAM_RUNNER.getByName(RUNNER_NAME).stopContainer();
        await this.ctx.storage.put(PREVIOUS_PLACEMENT_STOPPED, true);
      }

      if (imageChanged && container.running) await container.destroy();
      container.start({
        image,
        instance: "basic",
        enableInternet: true,
        env: settings,
      });
      console.log("Requested Telegram container start with the configured image.");
    });

    await container.setInactivityTimeout(10 * 60 * 1000);
  }
}

export default {
  async scheduled(_controller, env) {
    const europe = env.TELEGRAM_RUNNER.jurisdiction("eu");
    await europe.getByName(RUNNER_NAME, { locationHint: "weur" }).ensureRunning();
  },
};
