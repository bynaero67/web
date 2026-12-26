import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


class TelegramDatabase:
    def __init__(self, db_path: Path, default_loader_url: str = "https://naero.cyou/api/loader"):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema(default_loader_url)

    def _init_schema(self, default_loader_url: str) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.executescript(
                """
                PRAGMA journal_mode = WAL;

                CREATE TABLE IF NOT EXISTS tg_users (
                    user_id TEXT PRIMARY KEY,
                    username TEXT,
                    display_name TEXT,
                    chat_id TEXT,
                    verified INTEGER NOT NULL DEFAULT 0,
                    verified_at INTEGER,
                    last_seen_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS verification_codes (
                    user_id TEXT PRIMARY KEY,
                    code TEXT NOT NULL,
                    expires_at INTEGER NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS access_keys (
                    key_value TEXT PRIMARY KEY,
                    tier TEXT NOT NULL DEFAULT 'Standard',
                    claimed_by TEXT,
                    claimed_tag TEXT,
                    claimed_at INTEGER,
                    revoked INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS loader_scripts (
                    platform TEXT PRIMARY KEY,
                    script TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS bot_settings (
                    k TEXT PRIMARY KEY,
                    v TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS known_chats (
                    chat_id TEXT PRIMARY KEY,
                    title TEXT,
                    chat_type TEXT,
                    last_seen_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS support_tickets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ticket_code TEXT NOT NULL,
                    category TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    username TEXT,
                    subject TEXT NOT NULL,
                    details TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                );
                """
            )

            default_loadstring = f'loadstring(game:HttpGet("{default_loader_url}"))()'
            now = int(time.time())
            cur.execute(
                "INSERT OR IGNORE INTO loader_scripts (platform, script, updated_at) VALUES (?, ?, ?)",
                ("pc", default_loadstring, now),
            )
            cur.execute(
                "INSERT OR IGNORE INTO loader_scripts (platform, script, updated_at) VALUES (?, ?, ?)",
                ("mobile", default_loadstring, now),
            )
            cur.execute(
                "INSERT OR IGNORE INTO bot_settings (k, v) VALUES (?, ?)",
                ("maintenance", json.dumps({"enabled": False, "reason": "Scheduled maintenance in progress."})),
            )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def touch_user(self, user_id: int | str, username: str | None, display_name: str | None, chat_id: int | str | None, chat_title: str | None = None, chat_type: str | None = None) -> None:
        now = int(time.time())
        uid = str(user_id)
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO tg_users (user_id, username, display_name, chat_id, verified, verified_at, last_seen_at)
                VALUES (?, ?, ?, ?, 0, NULL, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    username = COALESCE(excluded.username, tg_users.username),
                    display_name = COALESCE(excluded.display_name, tg_users.display_name),
                    chat_id = COALESCE(excluded.chat_id, tg_users.chat_id),
                    last_seen_at = excluded.last_seen_at
                """,
                (uid, username or "", display_name or "", str(chat_id) if chat_id is not None else None, now),
            )
            if chat_id is not None:
                self._conn.execute(
                    """
                    INSERT INTO known_chats (chat_id, title, chat_type, last_seen_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(chat_id) DO UPDATE SET
                        title = COALESCE(excluded.title, known_chats.title),
                        chat_type = COALESCE(excluded.chat_type, known_chats.chat_type),
                        last_seen_at = excluded.last_seen_at
                    """,
                    (str(chat_id), chat_title or display_name or f"Chat {chat_id}", chat_type or "private", now),
                )
            self._conn.commit()

    def list_known_chats(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT chat_id, title, chat_type, last_seen_at FROM known_chats ORDER BY last_seen_at DESC LIMIT 50"
            ).fetchall()
            return [dict(r) for r in rows]

    def get_user(self, user_id: int | str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM tg_users WHERE user_id = ?", (str(user_id),)).fetchone()
            return dict(row) if row else None

    def is_verified(self, user_id: int | str) -> bool:
        user = self.get_user(user_id)
        return bool(user and user.get("verified"))

    def set_verify_code(self, user_id: int | str, code: str, ttl_seconds: int = 300) -> int:
        now = int(time.time())
        expires_at = now + ttl_seconds
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO verification_codes (user_id, code, expires_at, attempts, created_at)
                VALUES (?, ?, ?, 0, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    code = excluded.code,
                    expires_at = excluded.expires_at,
                    attempts = 0,
                    created_at = excluded.created_at
                """,
                (str(user_id), code, expires_at, now),
            )
            self._conn.commit()
        return expires_at

    def check_verify_code(self, user_id: int | str, submitted: str, max_attempts: int = 5) -> Tuple[bool, str]:
        uid = str(user_id)
        clean = submitted.strip()
        now = int(time.time())
        with self._lock:
            row = self._conn.execute("SELECT * FROM verification_codes WHERE user_id = ?", (uid,)).fetchone()
            if not row:
                return False, "No active verification code found. Tap Verify Account first."
            if int(row["expires_at"]) < now:
                self._conn.execute("DELETE FROM verification_codes WHERE user_id = ?", (uid,))
                self._conn.commit()
                return False, "Your verification code has expired. Tap Verify Account for a new code."
            if int(row["attempts"]) >= max_attempts:
                return False, "Too many failed attempts. Please request a fresh verification code."
            if clean != str(row["code"]):
                self._conn.execute(
                    "UPDATE verification_codes SET attempts = attempts + 1 WHERE user_id = ?", (uid,)
                )
                self._conn.commit()
                remaining = max(0, max_attempts - (int(row["attempts"]) + 1))
                return False, f"Incorrect verification code. {remaining} attempt(s) remaining."
            self._conn.execute("DELETE FROM verification_codes WHERE user_id = ?", (uid,))
            self._conn.execute(
                "UPDATE tg_users SET verified = 1, verified_at = ? WHERE user_id = ?",
                (now, uid),
            )
            self._conn.commit()
            return True, "Verification complete! Full menu & key claiming are now unlocked."

    def create_keys(self, keys: List[str], tier: str = "Standard") -> int:
        now = int(time.time())
        added = 0
        with self._lock:
            for k in keys:
                cur = self._conn.execute(
                    "INSERT OR IGNORE INTO access_keys (key_value, tier, created_at) VALUES (?, ?, ?)",
                    (k, tier, now),
                )
                added += cur.rowcount
            self._conn.commit()
        return added

    def claim_key(self, user_id: int | str, user_tag: str) -> Tuple[Optional[str], str]:
        uid = str(user_id)
        now = int(time.time())
        with self._lock:
            existing = self._conn.execute(
                "SELECT key_value, revoked FROM access_keys WHERE claimed_by = ? LIMIT 1", (uid,)
            ).fetchone()
            if existing:
                if existing["revoked"]:
                    return None, "Your previous access key was revoked by staff."
                return str(existing["key_value"]), "already_claimed"

            available = self._conn.execute(
                "SELECT key_value FROM access_keys WHERE claimed_by IS NULL AND revoked = 0 ORDER BY created_at ASC LIMIT 1"
            ).fetchone()
            if not available:
                return None, "no_keys_remaining"

            key_val = str(available["key_value"])
            self._conn.execute(
                "UPDATE access_keys SET claimed_by = ?, claimed_tag = ?, claimed_at = ? WHERE key_value = ? AND claimed_by IS NULL",
                (uid, user_tag, now, key_val),
            )
            self._conn.commit()
            return key_val, "claimed"

    def get_user_key(self, user_id: int | str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM access_keys WHERE claimed_by = ? AND revoked = 0 LIMIT 1",
                (str(user_id),),
            ).fetchone()
            return dict(row) if row else None

    def get_key_info(self, key_value: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM access_keys WHERE key_value = ? LIMIT 1",
                (key_value.strip(),),
            ).fetchone()
            return dict(row) if row else None

    def delete_key(self, key_value: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM access_keys WHERE key_value = ?", (key_value.strip(),))
            self._conn.commit()
            return cur.rowcount > 0

    def revoke_user_key(self, user_id: int | str) -> int:
        with self._lock:
            cur = self._conn.execute(
                "UPDATE access_keys SET revoked = 1 WHERE claimed_by = ?",
                (str(user_id).strip(),),
            )
            self._conn.commit()
            return cur.rowcount

    def list_keys(self, filter_mode: str = "all", limit: int = 25) -> List[Dict[str, Any]]:
        with self._lock:
            if filter_mode == "available":
                sql = "SELECT * FROM access_keys WHERE claimed_by IS NULL AND revoked = 0 ORDER BY created_at DESC LIMIT ?"
            elif filter_mode == "claimed":
                sql = "SELECT * FROM access_keys WHERE claimed_by IS NOT NULL ORDER BY claimed_at DESC LIMIT ?"
            else:
                sql = "SELECT * FROM access_keys ORDER BY created_at DESC LIMIT ?"
            rows = self._conn.execute(sql, (limit,)).fetchall()
            return [dict(r) for r in rows]

    def get_key_counts(self) -> Dict[str, int]:
        with self._lock:
            total = self._conn.execute("SELECT COUNT(*) FROM access_keys").fetchone()[0]
            available = self._conn.execute(
                "SELECT COUNT(*) FROM access_keys WHERE claimed_by IS NULL AND revoked = 0"
            ).fetchone()[0]
            claimed = self._conn.execute(
                "SELECT COUNT(*) FROM access_keys WHERE claimed_by IS NOT NULL AND revoked = 0"
            ).fetchone()[0]
            revoked = self._conn.execute(
                "SELECT COUNT(*) FROM access_keys WHERE revoked = 1"
            ).fetchone()[0]
            users_count = self._conn.execute("SELECT COUNT(*) FROM tg_users").fetchone()[0]
            verified_count = self._conn.execute(
                "SELECT COUNT(*) FROM tg_users WHERE verified = 1"
            ).fetchone()[0]
            return {
                "total": int(total),
                "available": int(available),
                "claimed": int(claimed),
                "revoked": int(revoked),
                "users": int(users_count),
                "verified": int(verified_count),
            }

    def get_script(self, platform: str) -> str:
        plat = "mobile" if platform.lower() == "mobile" else "pc"
        with self._lock:
            row = self._conn.execute(
                "SELECT script FROM loader_scripts WHERE platform = ?", (plat,)
            ).fetchone()
            return str(row["script"]) if row else ""

    def set_script(self, platform: str, script: str) -> None:
        plat = "mobile" if platform.lower() == "mobile" else "pc"
        now = int(time.time())
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO loader_scripts (platform, script, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(platform) DO UPDATE SET script = excluded.script, updated_at = excluded.updated_at
                """,
                (plat, script, now),
            )
            self._conn.commit()

    def get_maintenance(self) -> Dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT v FROM bot_settings WHERE k = 'maintenance'").fetchone()
            if not row:
                return {"enabled": False, "reason": "Scheduled maintenance in progress."}
            try:
                return json.loads(str(row["v"]))
            except Exception:
                return {"enabled": False, "reason": "Scheduled maintenance in progress."}

    def set_maintenance(self, enabled: bool, reason: str | None = None) -> Dict[str, Any]:
        current = self.get_maintenance()
        next_val = {
            "enabled": bool(enabled),
            "reason": (reason or current.get("reason") or "Scheduled maintenance in progress.").strip(),
        }
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO bot_settings (k, v) VALUES ('maintenance', ?)
                ON CONFLICT(k) DO UPDATE SET v = excluded.v
                """,
                (json.dumps(next_val),),
            )
            self._conn.commit()
        return next_val

    def record_ticket(self, ticket_code: str, category: str, user_id: str, username: str, subject: str, details: str) -> None:
        now = int(time.time())
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO support_tickets (ticket_code, category, user_id, username, subject, details, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (ticket_code, category, str(user_id), username, subject, details, now),
            )
            self._conn.commit()
