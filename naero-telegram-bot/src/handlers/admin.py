import io
import time
from telegram import Update
from telegram.constants import ParseMode
from telegram.ext import ContextTypes

from ..utils import esc, generate_access_key, is_owner


def _get_runtime(context: ContextTypes.DEFAULT_TYPE):
    return context.application.bot_data["cfg"], context.application.bot_data["db"]


async def _require_owner(update: Update, context: ContextTypes.DEFAULT_TYPE) -> bool:
    cfg, _ = _get_runtime(context)
    user = update.effective_user
    if not (cfg.owner_id or "").strip():
        if update.effective_message:
            await update.effective_message.reply_text(
                "<b>⛔ Owner Not Bound</b>\nAdd optional <code>OWNER_ID=your_numeric_telegram_id</code> in the Website Telegram Raw .env vault to enable owner commands.",
                parse_mode=ParseMode.HTML,
            )
        return False
    if not user or not is_owner(user.id, cfg.owner_id):
        if update.effective_message:
            await update.effective_message.reply_text(
                "<b>⛔ Owner Only</b>\nThis command is restricted to the configured <code>OWNER_ID</code>.",
                parse_mode=ParseMode.HTML,
            )
        return False
    return True


async def keygen_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    args = context.args or []
    try:
        amount = max(1, min(50, int(args[0]))) if args else 5
    except ValueError:
        amount = 5
    tier = args[1] if len(args) > 1 else "Standard"
    keys = [generate_access_key("NR") for _ in range(amount)]
    db.create_keys(keys, tier=tier)
    lines = "\n".join(f"<code>{esc(k)}</code>" for k in keys)
    await update.effective_message.reply_text(
        f"<b>🔑 Generated {len(keys)} {esc(tier)} Keys</b>\n\n{lines}",
        parse_mode=ParseMode.HTML,
    )


async def keylist_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    flt = (context.args[0].lower() if context.args else "all")
    rows = db.list_keys(flt, limit=25)
    if not rows:
        await update.effective_message.reply_text("No keys match that filter.")
        return
    lines = []
    for r in rows:
        state = "REVOKED" if r["revoked"] else (f"Claimed ({r['claimed_tag'] or r['claimed_by']})" if r["claimed_by"] else "Available")
        lines.append(f"• <code>{esc(r['key_value'])}</code> — {esc(state)}")
    await update.effective_message.reply_text(
        f"<b>📋 Key Inventory ({esc(flt)})</b>\n\n" + "\n".join(lines),
        parse_mode=ParseMode.HTML,
    )


async def keycount_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    c = db.get_key_counts()
    await update.effective_message.reply_text(
        f"<b>📊 Key Inventory</b>\nTotal: <b>{c['total']}</b>\nAvailable: <b>{c['available']}</b>\nClaimed: <b>{c['claimed']}</b>\nRevoked: <b>{c['revoked']}</b>",
        parse_mode=ParseMode.HTML,
    )


async def keyinfo_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    if not context.args:
        await update.effective_message.reply_text("Usage: <code>/keyinfo NR-XXXX-XXXX-XXXX</code>", parse_mode=ParseMode.HTML)
        return
    info = db.get_key_info(context.args[0])
    if not info:
        await update.effective_message.reply_text("Key not found.")
        return
    await update.effective_message.reply_text(
        f"<b>🔎 Key Info</b>\nKey: <code>{esc(info['key_value'])}</code>\nTier: {esc(info['tier'])}\nClaimed By: {esc(info['claimed_tag'] or info['claimed_by'] or 'Unclaimed')}\nRevoked: {'Yes' if info['revoked'] else 'No'}",
        parse_mode=ParseMode.HTML,
    )


async def keydelete_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    if not context.args:
        await update.effective_message.reply_text("Usage: <code>/keydelete NR-XXXX-XXXX-XXXX</code>", parse_mode=ParseMode.HTML)
        return
    ok = db.delete_key(context.args[0])
    await update.effective_message.reply_text("✅ Key deleted." if ok else "Key not found.")


async def keyrevoke_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    if not context.args:
        await update.effective_message.reply_text("Usage: <code>/keyrevoke &lt;telegram_user_id&gt;</code>", parse_mode=ParseMode.HTML)
        return
    count = db.revoke_user_key(context.args[0])
    await update.effective_message.reply_text(f"✅ Revoked <b>{count}</b> key(s) for user <code>{esc(context.args[0])}</code>.", parse_mode=ParseMode.HTML)


async def setscript_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    if not context.args or len(context.args) < 2:
        await update.effective_message.reply_text("Usage: <code>/setscript pc|mobile &lt;script&gt;</code>", parse_mode=ParseMode.HTML)
        return
    plat = context.args[0].lower()
    if plat not in ("pc", "mobile"):
        await update.effective_message.reply_text("Platform must be <code>pc</code> or <code>mobile</code>.", parse_mode=ParseMode.HTML)
        return
    script = " ".join(context.args[1:]).strip()
    db.set_script(plat, script)
    await update.effective_message.reply_text(f"✅ Updated <b>{plat.upper()}</b> loader script.", parse_mode=ParseMode.HTML)


async def getscript_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    plat = context.args[0].lower() if context.args else "pc"
    script = db.get_script(plat)
    await update.effective_message.reply_text(
        f"<b>📦 {plat.upper()} Script</b>\n<pre><code>{esc(script)}</code></pre>",
        parse_mode=ParseMode.HTML,
    )


async def announce_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    cfg, db = _get_runtime(context)
    body = " ".join(context.args or []).strip()
    if not body:
        await update.effective_message.reply_text("Usage: <code>/announce &lt;message&gt;</code>", parse_mode=ParseMode.HTML)
        return

    text = f"<b>📢 {esc(cfg.brand_name)} Announcement</b>\n\n{esc(body)}"
    sent = 0
    if cfg.channel_id:
        try:
            await context.bot.send_message(chat_id=cfg.channel_id, text=text, parse_mode=ParseMode.HTML)
            sent += 1
        except Exception:
            pass
    else:
        for chat in db.list_known_chats():
            try:
                await context.bot.send_message(chat_id=chat["chat_id"], text=text, parse_mode=ParseMode.HTML)
                sent += 1
            except Exception:
                pass
    await update.effective_message.reply_text(f"✅ Delivered announcement to <b>{sent}</b> chat(s).", parse_mode=ParseMode.HTML)


async def maintenance_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    _, db = _get_runtime(context)
    args = context.args or []
    state = (args[0].lower() if args else "toggle")
    cur = db.get_maintenance()
    enabled = not bool(cur.get("enabled")) if state == "toggle" else state in ("on", "true", "1")
    reason = " ".join(args[1:]).strip() if len(args) > 1 else None
    res = db.set_maintenance(enabled, reason)
    await update.effective_message.reply_text(
        f"🔧 Maintenance Mode: <b>{'ENABLED' if res['enabled'] else 'DISABLED'}</b>\nReason: {esc(res['reason'])}",
        parse_mode=ParseMode.HTML,
    )


async def botinfo_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    cfg, db = _get_runtime(context)
    c = db.get_key_counts()
    started = context.application.bot_data.get("started_at", int(time.time()))
    uptime = max(0, int(time.time()) - int(started))
    await update.effective_message.reply_text(
        "\n".join(
            [
                f"<b>🤖 {esc(cfg.brand_name)} Telegram Bot Info</b>",
                f"Uptime: <code>{uptime}s</code>",
                f"Owner ID: <code>{esc(cfg.owner_id or 'Optional / Not bound')}</code>",
                f"Users: <b>{c['users']}</b> ({c['verified']} verified)",
                f"Keys: <b>{c['available']}</b> free / <b>{c['total']}</b> total",
            ]
        ),
        parse_mode=ParseMode.HTML,
    )


async def backup_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await _require_owner(update, context):
        return
    cfg, _ = _get_runtime(context)
    raw = cfg.db_path.read_bytes()
    buf = io.BytesIO(raw)
    buf.name = "naero_telegram_backup.db"
    await update.effective_message.reply_document(document=buf, caption="🛡️ Naero Telegram SQLite Database Backup")


async def help_naero_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    cfg, _ = _get_runtime(context)
    owner_flag = is_owner(update.effective_user.id if update.effective_user else None, cfg.owner_id)
    lines = [
        f"<b>⚡ {esc(cfg.brand_name)} Commands</b>",
        "• <code>/start</code> or <code>/menu</code> — Open interactive menu",
        "• <code>/verifycode &lt;code&gt;</code> — Submit 6-digit verification code",
    ]
    if owner_flag:
        lines.extend(
            [
                "",
                "<b>👑 Owner Commands</b>",
                "• <code>/keygen [amount] [tier]</code>",
                "• <code>/keylist [all|available|claimed]</code>",
                "• <code>/keycount</code> · <code>/keyinfo &lt;key&gt;</code>",
                "• <code>/keyrevoke &lt;user_id&gt;</code> · <code>/keydelete &lt;key&gt;</code>",
                "• <code>/setscript pc|mobile &lt;script&gt;</code> · <code>/getscript pc|mobile</code>",
                "• <code>/announce &lt;msg&gt;</code> · <code>/maintenance on|off [reason]</code>",
                "• <code>/botinfo</code> · <code>/backup</code>",
            ]
        )
    await update.effective_message.reply_text("\n".join(lines), parse_mode=ParseMode.HTML)
