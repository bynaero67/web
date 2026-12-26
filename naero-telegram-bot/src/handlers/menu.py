import secrets
import time
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.constants import ParseMode
from telegram.ext import ContextTypes

from ..ipc import send_dashboard_event
from ..utils import (
    check_rate_limit,
    esc,
    generate_access_key,
    generate_six_digit_code,
    is_owner,
    mask_key,
)

SUPPORT_CATEGORIES = {
    "game-request": ("🎮 Game Request", "What Roblox game or features would you like added?"),
    "script-support": ("🛠️ Script Support", "Which executor & script module are you using?"),
    "support": ("🎧 General Support", "What is your question or request subject?"),
    "key-help": ("❓ Key & Verification Help", "Which key plan or checkpoint issue are you facing?"),
}


def _get_runtime(context: ContextTypes.DEFAULT_TYPE):
    return context.application.bot_data["cfg"], context.application.bot_data["db"]


def _build_main_menu_markup(user_id: int | str, cfg, db) -> tuple[str, InlineKeyboardMarkup]:
    counts = db.get_key_counts()
    verified = db.is_verified(user_id)
    user_key = db.get_user_key(user_id)
    owner_flag = is_owner(user_id, cfg.owner_id)
    maint = db.get_maintenance()

    status_badge = "✅ Verified" if verified else "⏳ Unverified"
    key_badge = f"<code>{esc(mask_key(user_key['key_value']))}</code>" if user_key else "None claimed"

    lines = [
        f"<b>⚡ {esc(cfg.brand_name)} · Control Menu</b>",
        "",
        esc(cfg.welcome_text),
        "",
        f"<b>Account Status:</b> {status_badge}",
        f"<b>Your Key:</b> {key_badge}",
        f"<b>Key System:</b> <code>Online</code> · Pick duration for a fresh link",
    ]
    if maint.get("enabled"):
        lines.append(f"\n<b>⚠️ Maintenance Mode:</b> {esc(maint.get('reason'))}")
    lines.append(f"\n<i>{esc(cfg.footer_text)}</i>")

    rows = []
    if cfg.verify_enabled and not verified:
        rows.append([InlineKeyboardButton("🛡️ Verify Account (6-Digit Code)", callback_data="menu:verify")])
    elif cfg.verify_enabled:
        rows.append([InlineKeyboardButton("✅ Verified Member", callback_data="menu:verified_info")])

    key_row = []
    if cfg.key_claim_enabled:
        key_row.append(InlineKeyboardButton("🔑 Claim Key", callback_data="menu:claim_key"))
        key_row.append(InlineKeyboardButton("📋 My Key", callback_data="menu:my_key"))
    if key_row:
        rows.append(key_row)

    if cfg.loader_menu_enabled:
        rows.append(
            [
                InlineKeyboardButton("💻 PC Loader", callback_data="menu:loader_pc"),
                InlineKeyboardButton("📱 Mobile Loader", callback_data="menu:loader_mobile"),
            ]
        )

    if cfg.support_enabled:
        rows.append(
            [
                InlineKeyboardButton("🎮 Request Game", callback_data="support:game-request"),
                InlineKeyboardButton("🎧 Support & Tickets", callback_data="menu:support"),
            ]
        )

    rows.append(
        [
            InlineKeyboardButton("ℹ️ Bot Status & Info", callback_data="menu:info"),
            InlineKeyboardButton("🔄 Refresh Menu", callback_data="menu:home"),
        ]
    )

    if owner_flag:
        rows.append([InlineKeyboardButton("👑 Owner Admin Panel", callback_data="admin:panel")])

    return "\n".join(lines), InlineKeyboardMarkup(rows)


async def send_or_edit_menu(update: Update, context: ContextTypes.DEFAULT_TYPE, text: str, markup: InlineKeyboardMarkup) -> None:
    if update.callback_query:
        await update.callback_query.answer()
        try:
            await update.callback_query.edit_message_text(
                text=text,
                parse_mode=ParseMode.HTML,
                reply_markup=markup,
                disable_web_page_preview=True,
            )
            return
        except Exception:
            pass
    if update.effective_message:
        await update.effective_message.reply_text(
            text=text,
            parse_mode=ParseMode.HTML,
            reply_markup=markup,
            disable_web_page_preview=True,
        )


async def start_or_menu_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    cfg, db = _get_runtime(context)
    user = update.effective_user
    chat = update.effective_chat
    if not user or not chat:
        return

    db.touch_user(user.id, user.username, user.full_name, chat.id, chat.title, chat.type)
    context.user_data.pop("awaiting", None)
    context.user_data.pop("ticket_draft", None)

    text, markup = _build_main_menu_markup(user.id, cfg, db)
    await send_or_edit_menu(update, context, text, markup)


async def handle_menu_callback(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query or not query.data:
        return

    cfg, db = _get_runtime(context)
    user = query.from_user
    chat = query.message.chat if query.message else None
    db.touch_user(user.id, user.username, user.full_name, chat.id if chat else user.id, getattr(chat, "title", None), getattr(chat, "type", "private"))

    maint = db.get_maintenance()
    if maint.get("enabled") and not is_owner(user.id, cfg.owner_id):
        await query.answer(f"Maintenance active: {maint.get('reason')}", show_alert=True)
        return

    data = query.data
    back_markup = InlineKeyboardMarkup([[InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")]])

    if data == "menu:home":
        context.user_data.pop("awaiting", None)
        context.user_data.pop("ticket_draft", None)
        text, markup = _build_main_menu_markup(user.id, cfg, db)
        await send_or_edit_menu(update, context, text, markup)
        return

    if data == "menu:verified_info":
        await query.answer("Your Telegram account is already verified!", show_alert=True)
        return

    if data == "menu:verify":
        wait = check_rate_limit(f"tg_verify:{user.id}", 3, 60.0)
        if wait > 0:
            await query.answer(f"Please wait {int(wait)}s before requesting another code.", show_alert=True)
            return
        code = generate_six_digit_code()
        db.set_verify_code(user.id, code, ttl_seconds=300)
        context.user_data["awaiting"] = "verify_code"
        msg = "\n".join(
            [
                f"<b>🛡️ {esc(cfg.brand_name)} · 6-Digit Verification</b>",
                "",
                f"Your one-time verification code is: <code>{code}</code>",
                "This code expires in <b>5 minutes</b>.",
                "",
                "Reply right here with your <b>6-digit code</b> (or send <code>/verifycode " + code + "</code>) to complete verification.",
            ]
        )
        await send_or_edit_menu(update, context, msg, back_markup)
        return

    if data == "menu:claim_key":
        if not db.is_verified(user.id) and not is_owner(user.id, cfg.owner_id):
            await query.answer("Complete verification first before claiming a key.", show_alert=True)
            return
        try:
            status_res = await send_dashboard_event("key_link_status", {"telegramUserId": str(user.id)}, timeout_sec=12.0)
        except Exception:
            status_res = None

        if status_res:
            outcome = status_res.get("outcome")
            if outcome in ("already_active", "next_checkpoint"):
                rows = []
                url = status_res.get("url")
                if isinstance(url, str) and url.startswith(("http://", "https://")):
                    label = "🔗 Open Next Checkpoint" if outcome == "next_checkpoint" else "🔗 Open Your Active Link"
                    rows.append([InlineKeyboardButton(label, url=url)])
                rows.append([InlineKeyboardButton("✅ I Finished — Claim Key", callback_data="menu:claim_check")])
                rows.append([InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")])
                title = "Next Checkpoint Ready" if outcome == "next_checkpoint" else "Finish Your Link First"
                body_msg = esc(status_res.get("message") or "your link is still sitting bro complete it then you can request another one")
                msg = "\n".join(
                    [
                        f"<b>⏳ {esc(cfg.brand_name)} · {title}</b>",
                        "",
                        f"<b>{body_msg}</b>",
                        "",
                        f"<b>Plan:</b> {esc(status_res.get('planName') or 'Naero Access')}",
                        f"<b>Progress:</b> <code>{status_res.get('completedCheckpoints', 0)}/{status_res.get('requiredCheckpoints', 1)}</code> checkpoints",
                    ]
                )
                await send_or_edit_menu(update, context, msg, InlineKeyboardMarkup(rows))
                return

            if outcome == "claimed" and status_res.get("key"):
                msg = "\n".join(
                    [
                        f"<b>🔑 {esc(cfg.brand_name)} · Personal Access Key</b>",
                        "",
                        esc(status_res.get("message") or "Here is your unique key:"),
                        f"<code>{esc(status_res['key'])}</code>",
                        f"<b>Plan:</b> {esc(status_res.get('planName') or 'Naero')}",
                    ]
                )
                await send_or_edit_menu(update, context, msg, back_markup)
                return

            try:
                plans_res = await send_dashboard_event("key_plans_list", {}, timeout_sec=10.0)
                plans = plans_res.get("plans") or []
            except Exception:
                plans = []

            if plans:
                rows = [
                    [
                        InlineKeyboardButton(
                            f"⏱ {p.get('name', 'Plan')} · {p.get('checkpointCount', 1)} link{'s' if p.get('checkpointCount', 1) != 1 else ''}",
                            callback_data=f"claim_plan:{p.get('id')}",
                        )
                    ]
                    for p in plans
                ]
                rows.append([InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")])
                msg = "\n".join(
                    [
                        f"<b>🔑 {esc(cfg.brand_name)} · Choose Key Duration</b>",
                        "",
                        "Pick a duration below to generate a <b>fresh unique link</b> just for your account:",
                        "",
                        "<i>Complete your link first before requesting another one.</i>",
                    ]
                )
                await send_or_edit_menu(update, context, msg, InlineKeyboardMarkup(rows))
                return

        tag = f"@{user.username}" if user.username else user.full_name
        key_val, status = db.claim_key(user.id, tag)
        if not key_val:
            msg = (
                f"<b>🔑 {esc(cfg.brand_name)} Key Claim</b>\n\n"
                "Website key API is not connected right now. Host this bot in the Naero dashboard to generate live duration-based key links."
            )
            await send_or_edit_menu(update, context, msg, back_markup)
            return

        note = "You already claimed this personal key:" if status == "already_claimed" else "Here is your unique claimed key:"
        msg = "\n".join(
            [
                f"<b>🔑 {esc(cfg.brand_name)} · Personal Access Key</b>",
                "",
                note,
                f"<code>{esc(key_val)}</code>",
            ]
        )
        await send_or_edit_menu(update, context, msg, back_markup)
        return

    if data.startswith("claim_plan:"):
        if not db.is_verified(user.id) and not is_owner(user.id, cfg.owner_id):
            await query.answer("Complete verification first before requesting a link.", show_alert=True)
            return
        plan_id = data.split("claim_plan:", 1)[1].strip()
        tag = f"@{user.username}" if user.username else user.full_name
        try:
            res = await send_dashboard_event(
                "key_link_request",
                {"telegramUserId": str(user.id), "userTag": tag, "planId": plan_id},
                timeout_sec=15.0,
            )
        except Exception as exc:
            await send_or_edit_menu(update, context, f"<b>⚠️ Link Error</b>\n\n{esc(str(exc))}", back_markup)
            return

        outcome = res.get("outcome")
        if outcome == "claimed" and res.get("key"):
            msg = "\n".join(
                [
                    f"<b>🔑 {esc(cfg.brand_name)} · Key Claimed</b>",
                    "",
                    esc(res.get("message") or "Your key is ready:"),
                    f"<code>{esc(res['key'])}</code>",
                    f"<b>Plan:</b> {esc(res.get('planName') or 'Naero')}",
                ]
            )
            await send_or_edit_menu(update, context, msg, back_markup)
            return

        rows = []
        url = res.get("url")
        if isinstance(url, str) and url.startswith(("http://", "https://")):
            btn_label = "🔗 Open Your Active Link" if outcome == "already_active" else "🔗 Open Verification Link"
            rows.append([InlineKeyboardButton(btn_label, url=url)])
        if outcome in ("already_active", "created", "next_checkpoint"):
            rows.append([InlineKeyboardButton("✅ I Finished — Claim Key", callback_data="menu:claim_check")])
        rows.append([InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")])

        title = (
            "Finish Your Link First"
            if outcome == "already_active"
            else f"Fresh {esc(res.get('planName') or 'Access')} Link"
        )
        msg_lines = [
            f"<b>🔗 {esc(cfg.brand_name)} · {title}</b>",
            "",
            f"<b>{esc(res.get('message') or 'your link is still sitting bro complete it then you can request another one')}</b>",
        ]
        if res.get("planName"):
            msg_lines.extend(["", f"<b>Plan:</b> {esc(res['planName'])}"])
        if res.get("requiredCheckpoints"):
            msg_lines.append(
                f"<b>Progress:</b> <code>{res.get('completedCheckpoints', 0)}/{res.get('requiredCheckpoints', 1)}</code> checkpoints"
            )
        await send_or_edit_menu(update, context, "\n".join(msg_lines), InlineKeyboardMarkup(rows))
        return

    if data == "menu:claim_check":
        try:
            res = await send_dashboard_event(
                "key_link_claim",
                {"telegramUserId": str(user.id)},
                timeout_sec=15.0,
            )
        except Exception as exc:
            await send_or_edit_menu(update, context, f"<b>⚠️ Claim Check Error</b>\n\n{esc(str(exc))}", back_markup)
            return

        outcome = res.get("outcome")
        if outcome == "claimed" and res.get("key"):
            msg = "\n".join(
                [
                    f"<b>✅ {esc(cfg.brand_name)} · Key Unlocked!</b>",
                    "",
                    esc(res.get("message") or "Here is your unique key:"),
                    f"<code>{esc(res['key'])}</code>",
                    f"<b>Plan:</b> {esc(res.get('planName') or 'Naero')}",
                ]
            )
            await send_or_edit_menu(update, context, msg, back_markup)
            return

        if outcome == "no_active_link":
            kb = InlineKeyboardMarkup(
                [
                    [InlineKeyboardButton("🔑 Choose Duration", callback_data="menu:claim_key")],
                    [InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")],
                ]
            )
            await send_or_edit_menu(update, context, f"<b>🔑 {esc(cfg.brand_name)}</b>\n\n{esc(res.get('message') or 'No active link found.')}", kb)
            return

        rows = []
        url = res.get("url")
        if isinstance(url, str) and url.startswith(("http://", "https://")):
            rows.append([InlineKeyboardButton("🔗 Open Active Link", url=url)])
        rows.append([InlineKeyboardButton("🔄 Check Again", callback_data="menu:claim_check")])
        rows.append([InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")])
        msg = "\n".join(
            [
                f"<b>⏳ {esc(cfg.brand_name)} · Link Not Finished Yet</b>",
                "",
                f"<b>{esc(res.get('message') or 'your link is still sitting bro complete it then you can request another one')}</b>",
                "",
                f"<b>Plan:</b> {esc(res.get('planName') or 'Naero Access')}",
                f"<b>Progress:</b> <code>{res.get('completedCheckpoints', 0)}/{res.get('requiredCheckpoints', 1)}</code> checkpoints",
            ]
        )
        await send_or_edit_menu(update, context, msg, InlineKeyboardMarkup(rows))
        return

    if data == "menu:my_key":
        try:
            web_res = await send_dashboard_event("key_link_my_key", {"telegramUserId": str(user.id)}, timeout_sec=10.0)
            wk = web_res.get("key") if isinstance(web_res, dict) else None
        except Exception:
            wk = None
        if wk and wk.get("key"):
            msg = "\n".join(
                [
                    f"<b>📋 {esc(cfg.brand_name)} · Your Active Key</b>",
                    "",
                    f"<b>Key:</b> <code>{esc(wk['key'])}</code>",
                    f"<b>Plan:</b> {esc(wk.get('tier') or 'Naero')}",
                    "<i>Tap the code block above to copy immediately.</i>",
                ]
            )
            await send_or_edit_menu(update, context, msg, back_markup)
            return
        rec = db.get_user_key(user.id)
        if not rec:
            msg = f"<b>📋 My License Key</b>\n\nYou have not claimed a key yet. Use <b>🔑 Claim Key</b> from the menu and pick a duration."
        else:
            msg = "\n".join(
                [
                    f"<b>📋 {esc(cfg.brand_name)} · Your Active Key</b>",
                    "",
                    f"<b>Key:</b> <code>{esc(rec['key_value'])}</code>",
                    f"<b>Tier:</b> {esc(rec['tier'])}",
                    "<i>Tap the code block above to copy immediately.</i>",
                ]
            )
        await send_or_edit_menu(update, context, msg, back_markup)
        return

    if data == "menu:loader_pc":
        if not db.is_verified(user.id) and not is_owner(user.id, cfg.owner_id):
            await query.answer("Please complete verification first to view loader scripts.", show_alert=True)
            return
        script = db.get_script("pc")
        msg = "\n".join(
            [
                f"<b>💻 {esc(cfg.brand_name)} · PC COPY</b>",
                "",
                f"<pre><code class=\"language-lua\">{esc(script)}</code></pre>",
                "",
                "<i>Paste directly into your PC Roblox executor.</i>",
            ]
        )
        markup = InlineKeyboardMarkup(
            [
                [InlineKeyboardButton("📱 Switch to Mobile Loader", callback_data="menu:loader_mobile")],
                [InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")],
            ]
        )
        await send_or_edit_menu(update, context, msg, markup)
        return

    if data == "menu:loader_mobile":
        if not db.is_verified(user.id) and not is_owner(user.id, cfg.owner_id):
            await query.answer("Please complete verification first to view loader scripts.", show_alert=True)
            return
        script = db.get_script("mobile")
        msg = "\n".join(
            [
                f"<b>📱 {esc(cfg.brand_name)} · MOBILE COPY</b>",
                "",
                f"<code>{esc(script)}</code>",
                "",
                "<i>Tap once to copy on Android / iOS and paste into your mobile executor.</i>",
            ]
        )
        markup = InlineKeyboardMarkup(
            [
                [InlineKeyboardButton("💻 Switch to PC Loader", callback_data="menu:loader_pc")],
                [InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")],
            ]
        )
        await send_or_edit_menu(update, context, msg, markup)
        return

    if data == "menu:support":
        msg = "\n".join(
            [
                f"<b>🎧 {esc(cfg.brand_name)} · Support &amp; Requests</b>",
                "",
                "Select a ticket category below. Every submission goes directly to our <b>Web Admin Dashboard</b>, and staff replies will message you right back here in Telegram.",
            ]
        )
        markup = InlineKeyboardMarkup(
            [
                [
                    InlineKeyboardButton("🎮 Request a Game", callback_data="support:game-request"),
                    InlineKeyboardButton("🛠️ Script Support", callback_data="support:script-support"),
                ],
                [
                    InlineKeyboardButton("🎧 General Support", callback_data="support:support"),
                    InlineKeyboardButton("❓ Key Help", callback_data="support:key-help"),
                ],
                [InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")],
            ]
        )
        await send_or_edit_menu(update, context, msg, markup)
        return

    if data.startswith("support:"):
        cat = data.split(":", 1)[1]
        if cat not in SUPPORT_CATEGORIES:
            await query.answer("Unknown ticket category.", show_alert=True)
            return
        label, prompt_text = SUPPORT_CATEGORIES[cat]
        context.user_data["awaiting"] = "ticket_subject"
        context.user_data["ticket_draft"] = {"category": cat, "label": label}
        cancel_markup = InlineKeyboardMarkup([[InlineKeyboardButton("✖️ Cancel", callback_data="menu:home")]])
        msg = "\n".join(
            [
                f"<b>{esc(label)}</b>",
                "",
                f"Step 1/2: <b>{esc(prompt_text)}</b>",
                "Reply with a short subject title (e.g. game name or executor issue).",
            ]
        )
        await send_or_edit_menu(update, context, msg, cancel_markup)
        return

    if data == "menu:info":
        counts = db.get_key_counts()
        msg = "\n".join(
            [
                f"<b>ℹ️ {esc(cfg.brand_name)} · Live System Info</b>",
                "",
                f"<b>Status:</b> 🟢 Always Online",
                f"<b>Registered Users:</b> <code>{counts['users']}</code> ({counts['verified']} verified)",
                f"<b>Keys:</b> <code>{counts['available']}</code> available / <code>{counts['total']}</code> total",
                f"<b>Loader Endpoint:</b> <code>{esc(cfg.loader_url)}</code>",
            ]
        )
        await send_or_edit_menu(update, context, msg, back_markup)
        return

    if data.startswith("admin:"):
        if not is_owner(user.id, cfg.owner_id):
            await query.answer("Owner-only panel.", show_alert=True)
            return

        if data == "admin:panel":
            counts = db.get_key_counts()
            maint = db.get_maintenance()
            msg = "\n".join(
                [
                    f"<b>👑 {esc(cfg.brand_name)} · Owner Admin Panel</b>",
                    "",
                    f"<b>Keys:</b> <code>{counts['available']}</code> available · <code>{counts['claimed']}</code> claimed · <code>{counts['revoked']}</code> revoked",
                    f"<b>Maintenance:</b> {'🔴 ENABLED' if maint.get('enabled') else '🟢 OFF'}",
                    "",
                    "Use the quick actions below or slash commands (<code>/keygen</code>, <code>/setscript</code>, <code>/announce</code>, <code>/backup</code>):",
                ]
            )
            markup = InlineKeyboardMarkup(
                [
                    [
                        InlineKeyboardButton("⚡ Generate 5 Keys", callback_data="admin:gen5"),
                        InlineKeyboardButton("📊 Key Stats", callback_data="admin:stats"),
                    ],
                    [
                        InlineKeyboardButton(
                            "🔧 Maintenance: " + ("Turn OFF" if maint.get("enabled") else "Turn ON"),
                            callback_data="admin:toggle_maint",
                        )
                    ],
                    [InlineKeyboardButton("⬅️ Back to Menu", callback_data="menu:home")],
                ]
            )
            await send_or_edit_menu(update, context, msg, markup)
            return

        if data == "admin:gen5":
            generated = [generate_access_key("NR") for _ in range(5)]
            db.create_keys(generated, tier="Standard")
            key_lines = "\n".join(f"<code>{esc(k)}</code>" for k in generated)
            msg = f"<b>⚡ Generated 5 New Access Keys</b>\n\n{key_lines}"
            markup = InlineKeyboardMarkup([[InlineKeyboardButton("⬅️ Owner Panel", callback_data="admin:panel")]])
            await send_or_edit_menu(update, context, msg, markup)
            return

        if data == "admin:stats":
            counts = db.get_key_counts()
            msg = (
                f"<b>📊 Inventory Summary</b>\n\n"
                f"Total: <b>{counts['total']}</b>\n"
                f"Available: <b>{counts['available']}</b>\n"
                f"Claimed: <b>{counts['claimed']}</b>\n"
                f"Revoked: <b>{counts['revoked']}</b>\n"
                f"Telegram Users: <b>{counts['users']}</b> ({counts['verified']} verified)"
            )
            markup = InlineKeyboardMarkup([[InlineKeyboardButton("⬅️ Owner Panel", callback_data="admin:panel")]])
            await send_or_edit_menu(update, context, msg, markup)
            return

        if data == "admin:toggle_maint":
            maint = db.get_maintenance()
            db.set_maintenance(not bool(maint.get("enabled")))
            await query.answer("Maintenance mode updated.")
            query.data = "admin:panel"
            await handle_menu_callback(update, context)
            return


async def handle_text_conversation(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    user = update.effective_user
    chat = update.effective_chat
    if not message or not user or not chat or not message.text:
        return

    cfg, db = _get_runtime(context)
    db.touch_user(user.id, user.username, user.full_name, chat.id, chat.title, chat.type)

    awaiting = context.user_data.get("awaiting")
    if not awaiting:
        return

    text_val = message.text.strip()
    back_markup = InlineKeyboardMarkup([[InlineKeyboardButton("⬅️ Open Menu", callback_data="menu:home")]])

    if awaiting == "verify_code":
        ok, feedback = db.check_verify_code(user.id, text_val)
        if ok:
            context.user_data.pop("awaiting", None)
            await message.reply_text(
                f"<b>✅ {esc(feedback)}</b>",
                parse_mode=ParseMode.HTML,
                reply_markup=back_markup,
            )
        else:
            await message.reply_text(
                f"<b>❌ {esc(feedback)}</b>",
                parse_mode=ParseMode.HTML,
                reply_markup=back_markup,
            )
        return

    if awaiting == "ticket_subject":
        if len(text_val) < 3:
            await message.reply_text("Please enter a subject with at least 3 characters.")
            return
        draft = context.user_data.get("ticket_draft") or {"category": "support", "label": "General Support"}
        draft["subject"] = text_val[:140]
        context.user_data["ticket_draft"] = draft
        context.user_data["awaiting"] = "ticket_details"
        await message.reply_text(
            f"<b>{esc(draft['label'])}</b>\n\nStep 2/2: Please describe the full details for <b>{esc(draft['subject'])}</b>.",
            parse_mode=ParseMode.HTML,
        )
        return

    if awaiting == "ticket_details":
        if len(text_val) < 6:
            await message.reply_text("Please provide a bit more detail (at least 6 characters).")
            return
        draft = context.user_data.pop("ticket_draft", {"category": "support", "label": "General Support", "subject": "Telegram Ticket"})
        context.user_data.pop("awaiting", None)

        tg_tag = f"@{user.username}" if user.username else user.full_name
        fallback_code = f"NR-{secrets.token_hex(2).upper()}"
        ticket_code = fallback_code
        try:
            res = await send_dashboard_event(
                "discord_request_submit",
                {
                    "category": draft.get("category", "support"),
                    "discordUserId": str(chat.id),
                    "discordUsername": user.full_name or user.username or f"tg_{user.id}",
                    "discordTag": f"{tg_tag} (TG)",
                    "discordAvatarUrl": None,
                    "guildId": "telegram",
                    "channelId": str(chat.id),
                    "channelName": "Telegram Bot",
                    "subject": draft.get("subject", "Telegram Request"),
                    "details": text_val[:1800],
                    "extraMeta": {
                        "platform": "telegram",
                        "telegramUserId": str(user.id),
                        "telegramChatId": str(chat.id),
                    },
                },
            )
            if res.get("ticketCode"):
                ticket_code = str(res["ticketCode"])
        except Exception:
            pass

        db.record_ticket(
            ticket_code,
            draft.get("category", "support"),
            str(user.id),
            tg_tag,
            draft.get("subject", "Telegram Request"),
            text_val[:1800],
        )

        await message.reply_text(
            "\n".join(
                [
                    f"<b>✅ Ticket Submitted · <code>{esc(ticket_code)}</code></b>",
                    "",
                    f"<b>Category:</b> {esc(draft.get('label', 'Support'))}",
                    f"<b>Subject:</b> {esc(draft.get('subject', ''))}",
                    "",
                    "Your request is now live inside the <b>Naero Web Admin Dashboard</b>. When staff reply, their response will arrive directly here.",
                ]
            ),
            parse_mode=ParseMode.HTML,
            reply_markup=back_markup,
        )


async def verifycode_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    cfg, db = _get_runtime(context)
    user = update.effective_user
    message = update.effective_message
    if not user or not message:
        return
    code = " ".join(context.args).strip() if context.args else ""
    if not code:
        await message.reply_text("Usage: <code>/verifycode 123456</code>", parse_mode=ParseMode.HTML)
        return
    ok, feedback = db.check_verify_code(user.id, code)
    context.user_data.pop("awaiting", None)
    await message.reply_text(f"<b>{'✅' if ok else '❌'} {esc(feedback)}</b>", parse_mode=ParseMode.HTML)
