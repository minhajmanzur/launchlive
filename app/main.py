"""LaunchLive server.

  /                 studio (big screen): speak an idea, watch the agents build
  /s/{id}           the generated business website, with its AI employee
  /api/...          launch, live event stream, employee chat, bookings, QR codes
"""
import asyncio
import io
import json
import re
import socket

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
                  "faq", "employee", "exam", "mode", "build_seconds")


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
            return f"http://{ip}{port}", "Phones must be on the same Wi-Fi as this laptop. Set PUBLIC_BASE_URL for a public link."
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
            "public_base_url": base, "warning": warning, "examples": demo.EXAMPLE_IDEAS}


class LaunchIn(BaseModel):
    transcript: str = Field(min_length=8, max_length=2000)
    website_url: str = Field(default="", max_length=300)


@app.post("/api/launch")
async def launch(body: LaunchIn, request: Request):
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
    return out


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


# ------------------------------------------------------------------ QR

@app.get("/api/qr.svg")
def qr_svg(data: str):
    if len(data) > 500:
        raise HTTPException(400, "Too long")
    img = qrcode.make(data, image_factory=qrcode.image.svg.SvgPathImage, box_size=12, border=2)
    buf = io.BytesIO()
    img.save(buf)
    return Response(buf.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})
