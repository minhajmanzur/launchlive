"""LaunchLive server.

  /                 studio (big screen): speak an idea, watch the agents build
  /s/{id}           the generated business website, with its AI employee
  /api/...          launch, live event stream, employee chat, bookings, QR codes
"""
import asyncio
import io
import json
import os
import re
import socket
import time

import qrcode
import qrcode.image.svg
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import config, demo, employee, pipeline, store

STATIC = config.ROOT / "static"
app = FastAPI(title="LaunchLive")
app.mount("/static", StaticFiles(directory=STATIC), name="static")

_PUBLIC_FIELDS = ("id", "name", "category", "area", "emoji", "colors", "tagline", "tagline_ar", "headline",
                  "subheadline", "cta", "booking_noun", "services", "days", "slots", "hours_text", "location_text",
                  "faq", "employee", "exam", "mode", "build_seconds", "style")


def _lan_ip() -> str | None:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return None


def _base_url(request: Request) -> tuple[str, str | None]:
    """URL phones should open. Returns (base_url, warning)."""
    if config.PUBLIC_BASE_URL:
        return config.PUBLIC_BASE_URL, None
    base = str(request.base_url).rstrip("/")
    host = request.url.hostname or ""
    if host in ("localhost", "127.0.0.1", "::1"):
        ip = _lan_ip()
        if ip:
            port = f":{request.url.port}" if request.url.port else ""
            scheme = request.url.scheme
            warning = "Phones must be on the same Wi-Fi as this laptop."
            if scheme != "https":
                warning += " For voice on phones, start with .\\start.ps1 -Https."
            return f"{scheme}://{ip}{port}", warning
        return base, "This link only works on this laptop. Set PUBLIC_BASE_URL for a public link."
    return base, None


# ------------------------------------------------------------------ pages

@app.get("/")
def studio():
    return FileResponse(STATIC / "studio.html")


@app.get("/s/{site_id}")
def site_page(site_id: str):
    if not store.load_site(site_id):
        raise HTTPException(404, "Business not found")
    return FileResponse(STATIC / "site.html")


# ------------------------------------------------------------------ studio API

@app.get("/api/config")
def get_config(request: Request):
    base, warning = _base_url(request)
    return {"mode": "live" if config.live_enabled() else "demo", "model": config.MODEL,
            "public_base_url": base, "warning": warning,
            "examples": [{"name": n, "label": l, "text": t} for n, l, t in demo.EXAMPLE_LABELS]}


class LaunchIn(BaseModel):
    transcript: str = Field(min_length=8, max_length=2000)
    website_url: str = Field(default="", max_length=300)


# A public link means strangers can press Launch: cap launches per visitor so the
# Gemini quota survives. LAUNCH_LIMIT launches per hour per IP (default 15).
LAUNCH_LIMIT = int(os.getenv("LAUNCH_LIMIT", "15"))
_launches: dict[str, list[float]] = {}


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "?")


@app.post("/api/launch")
async def launch(body: LaunchIn, request: Request):
    ip = _client_ip(request)
    now = time.time()
    recent = [t for t in _launches.get(ip, []) if now - t < 3600]
    if len(recent) >= LAUNCH_LIMIT:
        raise HTTPException(429, "Launch limit reached for this hour. Try again later.")
    _launches[ip] = recent + [now]
    base, _ = _base_url(request)
    job = await pipeline.start(body.transcript.strip(), body.website_url.strip(), base)
    return {"job_id": job.id}


@app.get("/api/jobs/{job_id}/events")
async def job_events(job_id: str):
    job = pipeline.JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "Unknown job")

    async def stream():
        i = 0
        while True:
            async with job.cond:
                while i >= len(job.events) and not job.done:
                    try:
                        await asyncio.wait_for(job.cond.wait(), timeout=15)
                    except asyncio.TimeoutError:
                        break
                batch = job.events[i:]
            if not batch:
                if job.done:
                    return
                yield ": keep-alive\n\n"
                continue
            for ev in batch:
                yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"
            i += len(batch)
            if job.done and i >= len(job.events):
                return

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/sites")
def sites():
    return store.list_sites()


@app.get("/api/sites/{site_id}")
def site_spec(site_id: str):
    spec = store.load_site(site_id)
    if not spec:
        raise HTTPException(404, "Business not found")
    out = {k: spec.get(k) for k in _PUBLIC_FIELDS}
    out["booking_count"] = len(spec.get("bookings", []))
    out["next_free"] = _next_free(spec)
    return out


def _next_free(spec: dict) -> dict | None:
    """First day in the coming week with free slots, for the site's availability strip."""
    import datetime as dt
    from . import booking
    day = dt.date.today()
    for _ in range(8):
        if day.weekday() in booking._open_days(spec):
            free = booking.free_slots(spec, day)
            if free:
                return {"day": booking.pretty_day(day).split(" (")[0].capitalize() if day <= dt.date.today() + dt.timedelta(days=1) else day.strftime("%A"),
                        "date": day.strftime("%a %d %b"), "times": [booking.pretty_time(t) for t in free[:4]],
                        "day_text": day.isoformat()}
        day += dt.timedelta(days=1)
    return None


@app.get("/api/sites/{site_id}/activity")
def site_activity(site_id: str):
    """Bookings and messages, for the studio's live feed (first names only)."""
    spec = store.load_site(site_id)
    if not spec:
        raise HTTPException(404, "Business not found")
    return {"bookings": spec.get("bookings", [])[-20:], "messages": spec.get("messages", [])[-20:]}


# ------------------------------------------------------------------ employee API

class ChatIn(BaseModel):
    session_id: str = Field(min_length=4, max_length=64)
    message: str = Field(min_length=1, max_length=600)


@app.post("/api/sites/{site_id}/chat")
async def chat(site_id: str, body: ChatIn):
    spec = store.load_site(site_id)
    if not spec or not spec.get("employee"):
        raise HTTPException(404, "No assistant here yet")
    sid = re.sub(r"[^a-zA-Z0-9-]", "", body.session_id)[:64] or "anon"
    return await employee.reply(site_id, sid, body.message.strip())


# ------------------------------------------------------------------ speech to text

_AUDIO_TYPES = {"audio/wav", "audio/x-wav", "audio/wave", "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac"}


@app.post("/api/transcribe")
async def transcribe_audio(request: Request):
    """Raw audio body in, {'text': ...} out. 503 means: use the browser's own speech recognition."""
    if not config.live_enabled():
        raise HTTPException(503, "Server transcription needs a Gemini key")
    mime = (request.headers.get("content-type") or "audio/wav").split(";")[0].strip().lower()
    if mime not in _AUDIO_TYPES:
        raise HTTPException(415, "Unsupported audio type")
    audio = await request.body()
    if len(audio) < 2000:
        return {"text": ""}
    if len(audio) > 8 * 1024 * 1024:
        raise HTTPException(413, "Recording too long")
    from .transcribe import transcribe
    try:
        return {"text": await transcribe(audio, "audio/wav" if mime in ("audio/x-wav", "audio/wave") else mime)}
    except Exception as e:
        raise HTTPException(502, f"Transcription failed: {e.__class__.__name__}")


# ------------------------------------------------------------------ QR

@app.get("/api/qr.svg")
def qr_svg(data: str):
    if len(data) > 500:
        raise HTTPException(400, "Too long")
    img = qrcode.make(data, image_factory=qrcode.image.svg.SvgPathImage, box_size=12, border=2)
    buf = io.BytesIO()
    img.save(buf)
    return Response(buf.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})
