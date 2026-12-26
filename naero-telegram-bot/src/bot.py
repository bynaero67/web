import asyncio
import logging
import signal
import sys
import time
from pathlib import Path
from typing import Any, Dict

from telegram import BotCommand, Update
from telegram.constants import ParseMode
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    MessageHandler,
    filters,
)

# Ensure parent folder imports resolve when executed directly as python3 -u src/bot.py
ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.config import load_config, write_tg_json  # noqa: E402
from src.database import TelegramDatabase  # noqa: E402
from src.handlers.admin import (  # noqa: E402
    announce_command,
    backup_command,
    botinfo_command,
    getscript_command,
    help_naero_command,
    keycount_command,
    keydelete_command,
    keyinfo_command,
    keylist_command,
    keygen_command,
    keyrevoke_command,
    maintenance_command,
    setscript_command,
)
from src.handlers.menu import (  # noqa: E402
    handle_menu_callback,
    handle_text_conversation,
    start_or_menu_command,
    verifycode_command,
)
from src.ipc import emit_ipc, start_stdin_bridge  # noqa: E402
from src.utils import esc  # noqa: E402

logging.basicConfig(
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    level=logging.INFO,
)
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger("NaeroTelegram")


async def post_init(app: Application) -> None:
    cfg = app.bot_data["cfg"]
    db: TelegramDatabase = app.bot_data["db"]

    commands = [
        BotCommand("start", "Open Naero interactive menu"),
        BotCommand("menu", "Open Naero control menu"),
        BotCommand("verifycode", "Submit your 6-digit verification code"),
        BotCommand("help_naero", "Show available Naero bot commands"),
    ]
    await app.bot.set_my_commands(commands)

    me = await app.bot.get_me()
    app.bot_data["me"] = {
        "id": str(me.id),
        "username": me.username or "",
        "firstName": me.first_name or cfg.brand_name,
    }

    async def handle_ipc(action: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        if action == "ping":
            return {"ready": True, "bot": app.bot_data.get("me")}

        if action == "shutdown":
            asyncio.get_running_loop().call_later(0.15, lambda: sys.exit(0))
            return {"stopping": True}

        if action == "sync_config":
            write_tg_json(cfg.config_json_path, payload)
            app.bot_data["cfg"] = load_config(require_token=True)
            return {"synced": True}

        if action == "list_chats":
            chats = db.list_known_chats()
            if cfg.channel_id and not any(str(c["chat_id"]) == cfg.channel_id for c in chats):
                chats.insert(0, {"chat_id": cfg.channel_id, "title": "Configured Channel", "chat_type": "channel"})
            return {"chats": chats}

        if action == "send_message":
            target_chat = str(payload.get("chatId") or cfg.channel_id or "").strip()
            if not target_chat:
                raise RuntimeError("Target Telegram chat/channel ID is required (set chatId or TELEGRAM_CHANNEL_ID).")
            title = str(payload.get("title") or "").strip()
            content = str(payload.get("content") or "").strip()
            if not content and not title:
                raise RuntimeError("Message content cannot be empty.")
            html_body = f"<b>{esc(title)}</b>\n\n{esc(content)}" if title else esc(content)
            sent = await app.bot.send_message(
                chat_id=target_chat,
                text=html_body,
                parse_mode=ParseMode.HTML,
            )
            return {"messageId": sent.message_id, "chatId": str(sent.chat_id)}

        if action == "send_user_dm":
            chat_id = str(payload.get("chatId") or "").strip()
            if not chat_id:
                raise RuntimeError("Target Telegram chat_id is missing.")
            ticket_code = str(payload.get("ticketCode") or "NR-TICKET")
            subject = str(payload.get("subject") or "Support Request")
            status_label = str(payload.get("statusLabel") or "Updated")
            msg_text = str(payload.get("message") or "").strip()
            cur_cfg = app.bot_data["cfg"]
            html_body = "\n".join(
                [
                    f"<b>💬 {esc(cur_cfg.brand_name)} Staff Response · <code>{esc(ticket_code)}</code></b>",
                    "",
                    esc(msg_text),
                    "",
                    f"<b>Request:</b> {esc(subject)}",
                    f"<b>Status:</b> {esc(status_label)}",
                ]
            )
            sent = await app.bot.send_message(
                chat_id=chat_id,
                text=html_body,
                parse_mode=ParseMode.HTML,
            )
            return {"dmDelivered": True, "messageId": sent.message_id}

        raise RuntimeError(f"Unsupported Telegram IPC action: {action}")

    loop = asyncio.get_running_loop()
    start_stdin_bridge(loop, handle_ipc)

    emit_ipc(
        {
            "type": "ready",
            "user": {
                "id": str(me.id),
                "username": me.username or "",
                "tag": f"@{me.username}" if me.username else (me.first_name or cfg.brand_name),
            },
        }
    )
    logger.info("Telegram bot online as @%s (ID: %s, Owner: %s)", me.username, me.id, cfg.owner_id)


def main() -> None:
    cfg = load_config(require_token=True)
    db = TelegramDatabase(cfg.db_path, default_loader_url=cfg.loader_url)

    application = (
        Application.builder()
        .token(cfg.token)
        .post_init(post_init)
        .build()
    )
    application.bot_data["cfg"] = cfg
    application.bot_data["db"] = db
    application.bot_data["started_at"] = int(time.time())

    # Public interactive menu & verification
    application.add_handler(CommandHandler("start", start_or_menu_command))
    application.add_handler(CommandHandler("menu", start_or_menu_command))
    application.add_handler(CommandHandler("verifycode", verifycode_command))
    application.add_handler(CommandHandler("help_naero", help_naero_command))

    # Owner management commands
    application.add_handler(CommandHandler("keygen", keygen_command))
    application.add_handler(CommandHandler("keylist", keylist_command))
    application.add_handler(CommandHandler("keycount", keycount_command))
    application.add_handler(CommandHandler("keyinfo", keyinfo_command))
    application.add_handler(CommandHandler("keydelete", keydelete_command))
    application.add_handler(CommandHandler("keyrevoke", keyrevoke_command))
    application.add_handler(CommandHandler("setscript", setscript_command))
    application.add_handler(CommandHandler("getscript", getscript_command))
    application.add_handler(CommandHandler("announce", announce_command))
    application.add_handler(CommandHandler("maintenance", maintenance_command))
    application.add_handler(CommandHandler("botinfo", botinfo_command))
    application.add_handler(CommandHandler("backup", backup_command))

    # Interactive inline menu buttons & prompt inputs
    application.add_handler(CallbackQueryHandler(handle_menu_callback))
    application.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text_conversation))

    def _handle_signal(_sig, _frame):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)

    try:
        application.run_polling(allowed_updates=Update.ALL_TYPES, drop_pending_updates=False)
    finally:
        db.close()


if __name__ == "__main__":
    main()
