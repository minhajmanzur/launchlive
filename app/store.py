"""Tiny JSON-file store: one file per launched business."""
import json
import re
import secrets
import threading
import time
from pathlib import Path

from .config import ROOT

SITES_DIR = ROOT / "data" / "sites"
SITES_DIR.mkdir(parents=True, exist_ok=True)

_lock = threading.RLock()
_ID_RE = re.compile(r"^[a-z0-9-]{3,64}$")


def new_site_id(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "business"
    return f"{slug}-{secrets.token_hex(2)}"


def _path(site_id: str) -> Path:
    if not _ID_RE.match(site_id or ""):
        raise KeyError(site_id)
    return SITES_DIR / f"{site_id}.json"


def save_site(spec: dict) -> None:
    with _lock:
        spec.setdefault("created", time.time())
        _path(spec["id"]).write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding="utf-8")


def load_site(site_id: str) -> dict | None:
    try:
        p = _path(site_id)
    except KeyError:
        return None
    with _lock:
        if not p.exists():
            return None
        return json.loads(p.read_text(encoding="utf-8"))


def update_site(site_id: str, fn) -> dict | None:
    """Load, mutate with fn(spec), save. Returns the updated spec."""
    with _lock:
        spec = load_site(site_id)
        if spec is None:
            return None
        fn(spec)
        save_site(spec)
        return spec


def list_sites(limit: int = 20) -> list[dict]:
    with _lock:
        files = sorted(SITES_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        out = []
        for p in files[:limit]:
            try:
                s = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                continue
            out.append({
                "id": s["id"], "name": s.get("name"), "emoji": s.get("emoji"),
                "category": s.get("category"), "area": s.get("area"),
                "bookings": len(s.get("bookings", [])), "created": s.get("created"),
                "has_employee": bool(s.get("employee")),
            })
        return out
