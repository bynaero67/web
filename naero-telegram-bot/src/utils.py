import html
import secrets
import string
import time
from typing import Dict, List

_rate_buckets: Dict[str, List[float]] = {}


def is_owner(user_id: int | str | None, owner_id: str) -> bool:
    if user_id is None:
        return False
    owners = [s.strip() for s in str(owner_id or "").split(",") if s.strip() and s.strip().lstrip("-").isdigit()]
    if not owners:
        return False
    return str(user_id).strip() in owners


def esc(value: str | None) -> str:
    return html.escape(str(value or ""), quote=False)


def generate_six_digit_code() -> str:
    return f"{secrets.randbelow(900000) + 100000}"


def generate_access_key(prefix: str = "NR") -> str:
    alphabet = string.ascii_uppercase + string.digits
    groups = ["".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(3)]
    clean_prefix = "".join(c for c in prefix.upper() if c.isalnum()) or "NR"
    return f"{clean_prefix}-" + "-".join(groups)


def mask_key(key_value: str) -> str:
    parts = key_value.split("-")
    if len(parts) >= 3:
        return f"{parts[0]}-****-****-{parts[-1]}"
    if len(key_value) > 8:
        return f"{key_value[:4]}****{key_value[-4:]}"
    return "****"


def check_rate_limit(bucket_key: str, max_hits: int, window_sec: float) -> float:
    now = time.time()
    recent = [ts for ts in _rate_buckets.get(bucket_key, []) if now - ts < window_sec]
    if len(recent) >= max_hits:
        _rate_buckets[bucket_key] = recent
        return max(1.0, window_sec - (now - recent[0]))
    recent.append(now)
    _rate_buckets[bucket_key] = recent
    return 0.0
