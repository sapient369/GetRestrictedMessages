# GetRestrictedMessages
Telegram bot to copy messages from chats (both private and public) with forward restrictions enabled.


## Environment Variables

To run this project, you will need to add the following environment variables to your .env file

- `API_ID` - Telegram API ID from [my.telegram.org](https://my.telegram.org)
- `API_HASH` - Telegram API HASH from [my.telegram.org](https://my.telegram.org)
- `SESSION` - Telethon session string. Get it by running `python sessiongen.py` locally.
- `AUTHS` - Whitespace-separated Telegram user IDs. Each listed user can request channel messages using the signed-in account's access.

A sample .env file would look like this:
```env
API_ID=123
API_HASH=abcdefd
SESSION=1Babcdefg
AUTHS=719195224 12345678
```



## Deployment
[![Video Tutorial](https://img.shields.io/youtube/views/uk6kd29C9E8?label=Deploying%20Tutorial)](https://www.youtube.com/watch?v=uk6kd29C9E8)

[![DigitalOcean Referral Badge](https://web-platforms.sfo2.digitaloceanspaces.com/WWW/Badge%203.svg)](https://www.digitalocean.com/?refcode=7b7d6a915392&utm_campaign=Referral_Invite&utm_medium=Referral_Program&utm_source=badge)


To deploy this bot, run:

```shell
git clone https://github.com/sapient369/GetRestrictedMessages
cd GetRestrictedMessages
pip install -r requirements.txt
cp .env.sample .env
# Fill in .env before starting the client.
python main.py
```

On Windows, use `Copy-Item .env.sample .env` in PowerShell for the copy step.

You can use other platforms that offer free deployments.
## Support

For support, use the GitHub discussions tab, or join the support chat on telegram by clicking [here](https://t.me/BotzHubChat).


## License

[GNU AFFERO GENERAL PUBLIC LICENSE](./LICENSE)


## Authors

- [@xditya](https://xditya.me)



## Replit deployment

GetRestrictedMessages and Khoji run as two processes on one Replit Reserved VM.
Import the `codex/replit-production` branch of this repo. The build script
fetches the pinned commit from [Khoji's separate GitHub repo](https://github.com/sapient369/unbox-bot/tree/736786a36628a1c75ae51142287b256a9e32ec37).

> [!IMPORTANT]
> **Keep the existing Cloudflare `khoji-database-gateway` Worker and its Durable
> Object.** The new Replit account connects to the same database, which already
> holds Khoji's stats and Telegram file IDs. Cache entries expire 90 days after
> they are saved, including across Replit redeploys. The move requires no export
> or import of the database.

### Prepare the new Replit account

1. Import `sapient369/GetRestrictedMessages` from GitHub. If the import opens on
   the default branch, switch to `codex/replit-production` in Replit's Git pane.
   In a fresh import, the Shell commands below also work.

   ```sh
   git fetch origin refs/heads/codex/replit-production:refs/remotes/origin/codex/replit-production
   git switch --track origin/codex/replit-production
   ```

2. Open **Tools → Publishing**. Choose **Reserved VM**, **Background worker**,
   and **0.5 vCPU / 2 GiB RAM**. At first publish, select **Europe (EU)**
   (`europe-west1`) to match the current app. Confirm the machine and region
   on the Publishing overview. [Replit deployment types](https://docs.replit.com/features/publishing/deployment-types) · [Publishing geography](https://docs.replit.com/features/security/geography)

   | Setting | Value |
   | --- | --- |
   | Build command | `bash replit-bots.sh build` |
   | Run command | `bash replit-bots.sh` |
   | Ports | Background worker with no exposed port |

   The repository's `.replit` supplies these commands. `replit.nix` supplies
   Python, uv, Git, FFmpeg, and Node.js.

3. Under **Production app secrets**, copy the values from the current setup.
   Keep credential values in the Replit secret fields or your password manager.

   | Publishing secret | Value to use |
   | --- | --- |
   | `API_ID`, `API_HASH` | Existing Telegram API credentials for GetRestrictedMessages |
   | `SESSION` | Existing Telethon session string |
   | `AUTHS` | Existing space-separated list of allowed Telegram user IDs |
   | `KHOJI_BOT_TOKEN` | Existing Khoji BotFather token |
   | `KHOJI_DURABLE_DATABASE_URL` | Same HTTPS base URL of the Cloudflare Worker |
   | `KHOJI_DURABLE_DATABASE_TOKEN` | Same Cloudflare gateway bearer token |
   | `KHOJI_YOINKU_API_KEY` | Existing Yoinku key for Instagram and YouTube fallback, if configured |
   | `REPLIT_START_BOTS` | `0` for preflight, then `1` at cutover |

   If the current app uses `KHOJI_ADMIN_ID`, `KHOJI_RAPIDAPI_KEY`, or
   `KHOJI_RAPIDAPI_FALLBACK_KEY`, copy those too.

4. Publish with `REPLIT_START_BOTS=0` while the old app still serves both bots.
   In **Publishing → Logs**, look for `Cloudflare database verified` and
   `Replit preflight complete. Telegram polling is paused.` Compare the reported
   totals with Khoji's current stats. The old app may still add downloads.

### Switch production and verify

1. In the old account, open **Publishing → Adjust settings → Pause**. Wait until
   the old app is paused. Each Telegram session or bot token should have only one
   active client, including any workspace runs.
2. In the new account, set `REPLIT_START_BOTS=1` in **Production app secrets**
   and click **Republish**.
3. In the new release's logs, confirm `Client started as`,
   `Khoji connected to Telegram`, and `Khoji durable stats at startup`. Check
   that the user and download totals match the existing database.
4. Send a fresh Telegram video link to Saved Messages and a public Instagram
   Reel to Khoji. Verify both return a video. Send the same Reel again in the
   same chat and check for `Khoji media sent from the Telegram file cache`.

### Roll back if needed

Pause the new app and confirm it has stopped before resuming the old app. Both
apps connect to the same Cloudflare state, so the old app will pick up any stats
and cache entries written by the new app. Replit continues billing a paused
deployment. Once the move is verified and the old deployment is no longer
needed for rollback, unpublish it from the old Replit account to end its VM billing.
