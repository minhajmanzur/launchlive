"""Runtime configuration for LaunchLive.

Live mode runs the real Google ADK agents and needs a Gemini API key.
Demo mode runs a scripted crew offline, so the demo still works on bad venue Wi-Fi.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

# ADK reads GOOGLE_API_KEY; accept GEMINI_API_KEY as an alias.
if not os.getenv("GOOGLE_API_KEY") and os.getenv("GEMINI_API_KEY"):
    os.environ["GOOGLE_API_KEY"] = os.environ["GEMINI_API_KEY"]
os.environ.setdefault("GOOGLE_GENAI_USE_VERTEXAI", "FALSE")

MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
# Free hosts announce their public address: Render sets RENDER_EXTERNAL_URL,
# Hugging Face Spaces sets SPACE_HOST.
if not PUBLIC_BASE_URL:
    if os.getenv("RENDER_EXTERNAL_URL"):
        PUBLIC_BASE_URL = os.environ["RENDER_EXTERNAL_URL"].rstrip("/")
    elif os.getenv("SPACE_HOST"):
        PUBLIC_BASE_URL = "https://" + os.environ["SPACE_HOST"].split(",")[0].strip().rstrip("/")
FORCE_DEMO = os.getenv("LAUNCHLIVE_DEMO", "").strip().lower() in ("1", "true", "yes")


def live_enabled() -> bool:
    return bool(os.getenv("GOOGLE_API_KEY")) and not FORCE_DEMO
