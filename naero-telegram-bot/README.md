# Naero Telegram Bot

Production Python Telegram bot using `python-telegram-bot` v21+ with SQLite persistence, interactive inline-button menu, 6-digit verification, key claiming, PC & Mobile loader scripts, owner-only management commands, and live Website Dashboard ticket sync.

## Local / Railway Setup

1. Install Python 3.11+ dependencies:
   ```bash
   python3 -m pip install -r requirements.txt
   ```
2. Configure `.env` (or paste into Fortress Admin -> Telegram Bot -> Raw .env Vault):
   ```env
   TELEGRAM_BOT_TOKEN=123456:ABC...
   OWNER_ID=123456789
   ```
3. Run:
   ```bash
   python3 -u src/bot.py
   ```
