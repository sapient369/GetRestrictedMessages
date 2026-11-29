import { DurableObject } from "cloudflare:workers";

const RUNNER_NAME = "singleton";
const PREVIOUS_PLACEMENT_STOPPED = "previousPlacementStopped";
const INSTANCE_RESOURCES = { vcpu: 0.25, memoryMib: 256, diskMb: 4000 };
const RESOURCE_LABEL = JSON.stringify(INSTANCE_RESOURCES);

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
      const running = container.running ? await container.inspect() : null;
      const needsRestart = running?.image && (
        running.image !== image || running.labels?.resources !== RESOURCE_LABEL
      );
      if (container.running && !needsRestart) return;

      const settings = {};
      for (const key of ["API_ID", "API_HASH", "SESSION", "AUTHS"]) {
        const value = this.env[key];
        if (!value) throw new Error(`Missing Worker secret: ${key}`);
        settings[key] = value;
      }
      for (const key of [
        "KHOJI_BOT_TOKEN", "KHOJI_ADMIN_ID", "KHOJI_RAPIDAPI_KEY", "KHOJI_RAPIDAPI_FALLBACK_KEY",
        "KHOJI_YOINKU_API_KEY", "KHOJI_SUPABASE_URL", "KHOJI_SUPABASE_KEY",
      ]) {
        if (this.env[key]) settings[key] = this.env[key];
      }

      if (!await this.ctx.storage.get(PREVIOUS_PLACEMENT_STOPPED)) {
        // Stop the original placement before reusing its Telegram session.
        await this.env.TELEGRAM_RUNNER.getByName(RUNNER_NAME).stopContainer();
        await this.ctx.storage.put(PREVIOUS_PLACEMENT_STOPPED, true);
      }

      if (needsRestart && container.running) await container.destroy();
      container.start({
        image,
        instance: INSTANCE_RESOURCES,
        labels: { resources: RESOURCE_LABEL },
        enableInternet: true,
        env: settings,
      });
      console.log("Requested Telegram container start with resources", RESOURCE_LABEL);
    });

    await container.setInactivityTimeout(10 * 60 * 1000);
    if (this.env.KHOJI_BOT_TOKEN) await this.logBotReadiness(container);
  }

  async logBotReadiness(container) {
    try {
      const command = "for name in restricted khoji; do " +
        "if test -f /tmp/telegram-bot-status/$name; then echo $name; fi; done";
      const process = await container.exec(["/bin/sh", "-c", command], { signal: AbortSignal.timeout(5000) });
      const { stdout, exitCode } = await process.output();
      if (exitCode !== 0) return;
      const names = new TextDecoder().decode(stdout).split(/\s+/);
      const status = `GetRestrictedMessages ready=${names.includes("restricted")}; Khoji ready=${names.includes("khoji")}`;
      if (status !== this.lastBotReadiness) console.log(status);
      this.lastBotReadiness = status;
    } catch {
      // A new instance may still be booting.
    }
  }
}

export default {
  async scheduled(_controller, env) {
    const europe = env.TELEGRAM_RUNNER.jurisdiction("eu");
    await europe.getByName(RUNNER_NAME, { locationHint: "weur" }).ensureRunning();
  },
};
