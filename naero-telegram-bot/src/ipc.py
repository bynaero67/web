import asyncio
import json
import secrets
import sys
import threading
from typing import Any, Awaitable, Callable, Dict, Optional

IPC_PREFIX = "__NAERO_TG_IPC__:"

_pending_waiters: Dict[str, tuple[asyncio.AbstractEventLoop, asyncio.Future]] = {}
_lock = threading.Lock()


def emit_ipc(payload: Dict[str, Any]) -> None:
    try:
        line = IPC_PREFIX + json.dumps(payload, separators=(",", ":"))
        sys.stdout.write(line + "\n")
        sys.stdout.flush()
    except Exception:
        pass


async def send_dashboard_event(event: str, payload: Dict[str, Any], timeout_sec: float = 10.0) -> Dict[str, Any]:
    loop = asyncio.get_running_loop()
    req_id = f"tg_evt_{secrets.token_hex(4)}"
    fut: asyncio.Future = loop.create_future()

    with _lock:
        _pending_waiters[req_id] = (loop, fut)

    emit_ipc(
        {
            "type": "bot_event_rpc",
            "id": req_id,
            "event": event,
            "payload": payload,
        }
    )

    try:
        result = await asyncio.wait_for(fut, timeout=timeout_sec)
        return result if isinstance(result, dict) else {}
    finally:
        with _lock:
            _pending_waiters.pop(req_id, None)


def start_stdin_bridge(
    loop: asyncio.AbstractEventLoop,
    handler: Callable[[str, Dict[str, Any]], Awaitable[Dict[str, Any]]],
) -> None:
    def _reader() -> None:
        while True:
            try:
                raw_line = sys.stdin.readline()
                if not raw_line:
                    break
                text = raw_line.strip()
                if not text:
                    continue
                msg = json.loads(text)
                if not isinstance(msg, dict):
                    continue
            except Exception:
                continue

            msg_type = msg.get("type")
            if msg_type == "bot_event_reply":
                req_id = str(msg.get("id") or "")
                with _lock:
                    pair = _pending_waiters.pop(req_id, None)
                if pair:
                    target_loop, fut = pair
                    if not fut.done():
                        if msg.get("ok"):
                            target_loop.call_soon_threadsafe(fut.set_result, msg.get("data") or {})
                        else:
                            err = RuntimeError(str(msg.get("error") or "Dashboard event failed."))
                            target_loop.call_soon_threadsafe(fut.set_exception, err)
                continue

            if msg_type == "rpc_request":
                req_id = str(msg.get("id") or "")
                action = str(msg.get("action") or "")
                payload = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}

                async def _dispatch() -> None:
                    try:
                        data = await handler(action, payload)
                        emit_ipc({"type": "rpc_response", "id": req_id, "ok": True, "data": data})
                    except Exception as exc:
                        emit_ipc({"type": "rpc_response", "id": req_id, "ok": False, "error": str(exc)})

                asyncio.run_coroutine_threadsafe(_dispatch(), loop)

    t = threading.Thread(target=_reader, name="naero-tg-stdin-ipc", daemon=True)
    t.start()
