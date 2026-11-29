import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import {
  KHOJI_DATABASE_HOST, handleKhojiDatabase, initializeKhojiStorage, khojiStats, khojiStorageStage,
  migrateKhojiStorage, setKhojiStorageStage,
} from "./khoji-storage.js";

const RUNNER_NAME = "singleton";
const PREVIOUS_PLACEMENT_STOPPED = "previousPlacementStopped";
const INSTANCE_RESOURCES = { vcpu: 0.25, memoryMib: 256, diskMb: 4000 };
const RESOURCE_LABEL = JSON.stringify(INSTANCE_RESOURCES);

export class KhojiDatabaseGateway extends WorkerEntrypoint {
  async fetch(request) {
    const url = new URL(request.url);
    const { id, token } = this.ctx.props;
    if (url.hostname !== KHOJI_DATABASE_HOST || request.method !== "POST" ||
      request.headers.get("Authorization") !== `Bearer ${token}`) {
      return new Response(null, { status: 404 });
    }
    const args = await request.json();
    if (!args || typeof args !== "object" || Array.isArray(args)) return new Response(null, { status: 400 });
    const europe = this.env.TELEGRAM_RUNNER.jurisdiction("eu");
    const { status, result } = await europe.get(europe.idFromString(id)).khojiDatabase(url.pathname, args);
    return Response.json(result ?? {}, { status });
  }
}

export class TelegramRunner extends DurableObject {
  khojiDatabase(operation, args) {
    return handleKhojiDatabase(this.ctx.storage.sql, operation, args);
  }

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

      const previousPlacementStopped = await this.ctx.storage.get(PREVIOUS_PLACEMENT_STOPPED);
      const needsKhojiDatabase = settings.KHOJI_BOT_TOKEN && !(settings.KHOJI_SUPABASE_URL && settings.KHOJI_SUPABASE_KEY);
      let replacedForMigration = false;
      if (needsKhojiDatabase) {
        const sql = this.ctx.storage.sql;
        initializeKhojiStorage(sql);
        const stage = khojiStorageStage(sql);
        if (stage !== "ready") {
          if (needsRestart && container.running) {
            await migrateKhojiStorage(container, this.ctx.storage);
            replacedForMigration = true;
          } else if (!stage && previousPlacementStopped) {
            throw new Error("Khoji migration paused: live SQLite source is unavailable");
          }
          setKhojiStorageStage(sql, "ready");
        }
        const token = crypto.randomUUID();
        settings.KHOJI_DURABLE_DATABASE_URL = `http://${KHOJI_DATABASE_HOST}`;
        settings.KHOJI_DURABLE_DATABASE_TOKEN = token;
        const stats = khojiStats(sql);
        console.log(`Khoji durable stats at container start: ${stats.total_users} users, ${stats.total_downloads} downloads`);
      }

      if (!previousPlacementStopped) {
        // Stop the original placement before reusing its Telegram session.
        await this.env.TELEGRAM_RUNNER.getByName(RUNNER_NAME).stopContainer();
        await this.ctx.storage.put(PREVIOUS_PLACEMENT_STOPPED, true);
      }

      if (needsRestart && !replacedForMigration && container.running) await container.destroy();
      if (needsKhojiDatabase) {
        await container.interceptOutboundHttp(KHOJI_DATABASE_HOST, this.ctx.exports.KhojiDatabaseGateway({
          props: { id: this.ctx.id.toString(), token: settings.KHOJI_DURABLE_DATABASE_TOKEN },
        }));
      }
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
        "if test -f /tmp/telegram-bot-status/$name; then echo $name; fi; done; " +
        "if test -s /tmp/telegram-bot-status/khoji-api; then cat /tmp/telegram-bot-status/khoji-api; fi";
      const process = await container.exec(["/bin/sh", "-c", command], { signal: AbortSignal.timeout(5000) });
      const { stdout, exitCode } = await process.output();
      if (exitCode !== 0) return;
      const output = new TextDecoder().decode(stdout).trim();
      const names = output.split("\n");
      const status = `GetRestrictedMessages ready=${names.includes("restricted")}; Khoji ready=${names.includes("khoji")}`;
      if (status !== this.lastBotReadiness) console.log(status);
      this.lastBotReadiness = status;
      const api = names.find(line => /^(GetChatMember|SendMessage|SendChatAction|SendVideo|SendPhoto) (pending|[A-Za-z]+ \d+\.\d{2}s)$/.test(line));
      if (api && api !== this.lastKhojiApi) console.log(`Khoji Telegram API: ${api}`);
      this.lastKhojiApi = api;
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
