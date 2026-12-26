import json
import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

BOT_ROOT = Path(__file__).resolve().parent.parent


@dataclass
class TelegramConfig:
    token: str
    owner_id: str
    channel_id: str
    data_dir: Path
    db_path: Path
    config_json_path: Path
    brand_name: str
    footer_text: str
    welcome_text: str
    loader_url: str
    support_enabled: bool = True
    verify_enabled: bool = True
    key_claim_enabled: bool = True
    loader_menu_enabled: bool = True


DEFAULT_WELCOME = (
    "Welcome to Naero — complete 6-digit verification, claim your personal license key, "
    "copy your PC or Mobile loader, or open a support ticket synced straight with our web dashboard."
)


def read_tg_json(config_path: Path) -> dict:
    try:
        if config_path.exists():
            data = json.loads(config_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
    except Exception:
        pass
    return {}


def write_tg_json(config_path: Path, patch: dict) -> dict:
    current = read_tg_json(config_path)
    merged = {**current, **patch}
    config_path.parent.mkdir(parents=True, exist_ok=True)
    config_path.write_text(json.dumps(merged, indent=2), encoding="utf-8")
    return merged


def load_config(require_token: bool = True) -> TelegramConfig:
    env_file = BOT_ROOT / ".env"
    if env_file.exists():
        load_dotenv(env_file, override=False)

    data_dir_raw = os.getenv("DATA_DIR", "./data").strip() or "./data"
    data_dir = (BOT_ROOT / data_dir_raw).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)

    config_json_path = data_dir / "tg-config.json"
    saved = read_tg_json(config_json_path)

    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    owner_id = os.getenv("OWNER_ID", "").strip()
    channel_id = os.getenv("TELEGRAM_CHANNEL_ID", "").strip()

    if require_token and (not token or token.startswith("PASTE_YOUR_")):
        raise RuntimeError("TELEGRAM_BOT_TOKEN is missing or still uses the example placeholder.")
    if owner_id and not owner_id.lstrip("-").isdigit():
        raise RuntimeError("OWNER_ID must be a numeric Telegram user ID when provided.")

    brand_name = (
        str(saved.get("brandName") or "").strip()
        or os.getenv("NAERO_BRAND_NAME", "").strip()
        or "Naero"
    )[:48]
    footer_text = (
        str(saved.get("footerText") or "").strip()
        or os.getenv("NAERO_FOOTER_TEXT", "").strip()
        or "Naero · Telegram Access & Support Hub"
    )[:96]
    welcome_text = (
        str(saved.get("welcomeText") or "").strip()
        or os.getenv("NAERO_WELCOME_TEXT", "").strip()
        or DEFAULT_WELCOME
    )[:1000]
    loader_url = os.getenv("NAERO_LOADER_URL", "").strip() or "https://naero.cyou/api/loader"

    return TelegramConfig(
        token=token,
        owner_id=owner_id,
        channel_id=channel_id,
        data_dir=data_dir,
        db_path=data_dir / "naero_telegram.db",
        config_json_path=config_json_path,
        brand_name=brand_name,
        footer_text=footer_text,
        welcome_text=welcome_text,
        loader_url=loader_url,
        support_enabled=bool(saved.get("supportEnabled", True)),
        verify_enabled=bool(saved.get("verifyEnabled", True)),
        key_claim_enabled=bool(saved.get("keyClaimEnabled", True)),
        loader_menu_enabled=bool(saved.get("loaderMenuEnabled", True)),
    )
