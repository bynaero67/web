# NAERO Discord Bot

Official Discord bot for the **NAERO** platform (`discord.js` v14, persistent SQLite with automatic JSON fallback).

## Features
- **Verification**: Unique expiring 6-digit challenge codes, automatic cooldown after 3 failed attempts, role assignment (`Verified` / `Unverified`), and `#verification-logs` auditing.
- **Key Access Panel**: `Get Key`, `Check Key`, `My Key`, and `Key Help` buttons with optional live bridge to the Naero website API (`NAERO_API_URL` + `NAERO_API_SECRET`).
- **Loader Panel**: `Copy Loader Link`, `Installation Guide`, and `Get Support` buttons powered by `LOADER_URL`.
- **Support & Tickets**: Private ticket channels with `Claim Ticket`, `Close Ticket`, `Reopen Ticket`, `Add Member`, `Remove Member`, and `Create Transcript` (saved persistently and archived to `#ticket-transcripts`).
- **Moderation Commands**: `/ban`, `/kick`, `/timeout`, `/untimeout`, `/warn`, `/warnings`, `/clear`, `/lock`, `/unlock`, `/slowmode` with role hierarchy guards and `#mod-logs` auditing.
- **Admin & Utility Commands**: `/setup`, `/status`, `/panel`, `/panel-update`, `/roles`, `/server-info`, `/reload`, `/config`, `/sync`, `/announce`, `/backup`, `/restore`, `/maintenance`, `/publish`, `/restart`, and key/script management commands.

## Environment Variables
Copy `.env.example` to `.env` and fill in your values (never commit `.env`):
- `DISCORD_TOKEN` — Discord bot token
- `CLIENT_ID` — Discord application client ID
- `GUILD_ID` — Target Discord server ID
- `OWNER_ID` — Your Discord user ID (owner-only commands)
- `LOADER_URL` — Optional loader URL override
- `NAERO_API_URL` — Optional Naero web app base URL
- `NAERO_API_SECRET` — Optional shared secret for bot-to-website key bridge
- `DATA_DIR` / `BACKUP_DIR` — Persistent storage folders (default `./data`, `./backups`)

## Local Run
```bash
npm install
npm start
```

## Railway Deployment
1. Push the `naero-bot/` directory to a private Git repository.
2. Create a new Railway service pointing to `naero-bot/`.
3. Add all variables from `.env.example` in **Railway → Variables**.
4. Attach a persistent volume mounted at `/app/data` (and set `DATA_DIR=/app/data`).
5. Start command: `npm start`.
6. Once online, run `/setup` (and `/sync` if needed) in your Discord server.
