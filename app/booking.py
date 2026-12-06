"""Booking engine shared by the live (ADK) employee and the demo employee."""
import datetime as dt
import re
import secrets

from . import store

WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
_WEEKDAY_WORDS = {
    "monday": 0, "mon": 0, "الاثنين": 0, "tuesday": 1, "tue": 1, "الثلاثاء": 1,
    "wednesday": 2, "wed": 2, "الأربعاء": 2, "الاربعاء": 2, "thursday": 3, "thu": 3, "الخميس": 3,
    "friday": 4, "fri": 4, "الجمعة": 4, "saturday": 5, "sat": 5, "السبت": 5,
    "sunday": 6, "sun": 6, "الأحد": 6, "الاحد": 6,
}


def _open_days(spec: dict) -> set[int]:
    days = spec.get("days") or WEEKDAYS
    idx = {d[:3].lower() for d in days}
    return {i for i, d in enumerate(WEEKDAYS) if d in idx} or set(range(7))


def resolve_day(spec: dict, text: str | None) -> dt.date:
    """Turn 'today' / 'tomorrow' / 'saturday' / '2026-12-08' into the next open date."""
    t = (text or "").strip().lower()
    today = dt.date.today()
    day = None
    m = re.search(r"\d{4}-\d{2}-\d{2}", t)
    if m:
        try:
            day = dt.date.fromisoformat(m.group(0))
        except ValueError:
            day = None
    if day is None:
        if "today" in t or "اليوم" in t or "tonight" in t:
            day = today
        elif "tomorrow" in t or "بكرة" in t or "بكره" in t or "غدا" in t or "غداً" in t:
            day = today + dt.timedelta(days=1)
        else:
            for word, wd in _WEEKDAY_WORDS.items():
                if re.search(rf"(?<![a-z]){re.escape(word)}(?![a-z])", t):
                    ahead = (wd - today.weekday()) % 7 or 7
                    day = today + dt.timedelta(days=ahead)
                    break
    if day is None or day < today:
        day = today + dt.timedelta(days=1)
    open_days = _open_days(spec)
    for _ in range(7):
        if day.weekday() in open_days:
            break
        day += dt.timedelta(days=1)
    return day


_TIME_RE = re.compile(
    r"(?<![\d-])(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|صباحا|صباحاً|مساء|مساءً|الصبح|العصر)?(?![\d-])")
_NOT_TIME_AFTER = re.compile(r"\s*(?:people|persons|person|guests|pax|kids|adults|aed|dhs|dirham|درهم|%|kg|days|day|hours|hrs|mins|minutes|cars|weeks|months|years|أشخاص|اشخاص)")


def normalize_time(text: str | None, allow_plain: bool = False) -> str | None:
    """Extract a clock time such as '4pm', '16:00', 'at 10.30' -> 'HH:MM'.

    Bare numbers ('table for 2') are ignored unless allow_plain is set,
    which callers use when they have just asked "which time suits you?".
    """
    if not text:
        return None
    t = text.lower()
    best, best_score = None, -1
    for m in _TIME_RE.finditer(t):
        if _NOT_TIME_AFTER.match(t, m.end()):
            continue
        if re.search(r"(?:for|of|x)\s*$", t[:m.start()]) and not m.group(3) and not m.group(2):
            continue
        score = 0
        if m.group(3):
            score += 3
        if m.group(2):
            score += 2
        if re.search(r"(?:\bat|@|around|الساعة|الساعه)\s*$", t[:m.start()]):
            score += 2
        if score > best_score:
            best, best_score = m, score
    if best is None or (best_score == 0 and not allow_plain):
        return None
    m = best
    hour = int(m.group(1))
    minute = int(m.group(2) or 0)
    suffix = m.group(3) or ""
    if hour > 23 or minute > 59:
        return None
    if suffix.startswith("p") or suffix.startswith("مساء") or suffix == "العصر":
        if hour < 12:
            hour += 12
    elif suffix.startswith("a") or suffix.startswith("صباح") or suffix == "الصبح":
        if hour == 12:
            hour = 0
    elif hour <= 7:  # "at 4" in a shop context almost always means 4pm
        hour += 12
    return f"{hour:02d}:{minute:02d}"


def pretty_day(day: dt.date) -> str:
    today = dt.date.today()
    if day == today:
        return f"today ({day.strftime('%a %d %b')})"
    if day == today + dt.timedelta(days=1):
        return f"tomorrow ({day.strftime('%a %d %b')})"
    return day.strftime("%A %d %b")


def pretty_time(hhmm: str) -> str:
    h, m = map(int, hhmm.split(":"))
    suffix = "am" if h < 12 else "pm"
    h12 = h % 12 or 12
    return f"{h12}:{m:02d}{suffix}" if m else f"{h12}{suffix}"


def free_slots(spec: dict, day: dt.date) -> list[str]:
    taken = {b["time"] for b in spec.get("bookings", []) if b.get("date") == day.isoformat()}
    slots = [s for s in spec.get("slots", []) if s not in taken]
    if day == dt.date.today():
        now = dt.datetime.now().strftime("%H:%M")
        slots = [s for s in slots if s > now]
    return slots


def match_service(spec: dict, text: str | None) -> dict | None:
    t = (text or "").lower()
    best, best_score = None, 0
    for svc in spec.get("services", []):
        words = [w for w in re.findall(r"[a-z؀-ۿ]{3,}", svc["name"].lower())]
        score = sum(1 for w in words if w in t)
        if svc["name"].lower() in t:
            score += 5
        if score > best_score:
            best, best_score = svc, score
    return best


def book(site_id: str, service: str, day_text: str, time_text: str, customer_name: str,
         dry_run: bool = False) -> dict:
    """Create a booking. Returns {'ok': True, ...} or {'ok': False, 'alternatives': [...]}."""
    spec = store.load_site(site_id)
    if spec is None:
        return {"ok": False, "error": "unknown business"}
    day = resolve_day(spec, day_text)
    hhmm = normalize_time(time_text, allow_plain=True) or normalize_time(day_text)
    free = free_slots(spec, day)
    if not hhmm:
        return {"ok": False, "error": "no time given", "day": pretty_day(day),
                "alternatives": [pretty_time(s) for s in free[:4]]}
    if hhmm not in free:
        return {"ok": False, "error": f"{pretty_time(hhmm)} is not available", "day": pretty_day(day),
                "alternatives": [pretty_time(s) for s in free[:4]]}
    svc = match_service(spec, service) or (spec.get("services") or [{"name": service or "Appointment"}])[0]
    booking = {
        "ref": "LL-" + secrets.token_hex(2).upper(),
        "service": svc["name"],
        "price_aed": svc.get("price_aed"),
        "date": day.isoformat(),
        "day_label": pretty_day(day),
        "time": hhmm,
        "time_label": pretty_time(hhmm),
        "customer": (customer_name or "Guest").strip()[:40] or "Guest",
        "created": dt.datetime.now().isoformat(timespec="seconds"),
    }
    if not dry_run:
        store.update_site(site_id, lambda s: s.setdefault("bookings", []).append(booking))
    return {"ok": True, "booking": booking}


def save_message(site_id: str, customer_name: str, contact: str, message: str, kind: str = "message") -> dict:
    entry = {
        "kind": kind, "customer": (customer_name or "Guest")[:40], "contact": (contact or "")[:60],
        "message": (message or "")[:500], "created": dt.datetime.now().isoformat(timespec="seconds"),
    }
    store.update_site(site_id, lambda s: s.setdefault("messages", []).append(entry))
    return {"ok": True, "saved": entry}
