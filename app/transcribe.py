"""Speech to text with Gemini.

The browser records audio and converts it to 16 kHz mono WAV, so every browser
(Chrome, Edge, Safari, the in-app browser) sends the same format.
This replaces the browser's own speech recognition, which fails silently on many setups.
"""
from google import genai
from google.genai import types

from .config import MODEL

_client: genai.Client | None = None

PROMPT = (
    "Transcribe this audio exactly as spoken. The speaker may use English, Arabic (Gulf or "
    "Modern Standard) or a mix. Write Arabic in Arabic script and English in Latin script. "
    "Leave out filler sounds such as uh, um, er and hmm, and false starts. "
    "Output only the transcript, with no quotes, labels or commentary. "
    "If there is no clear speech, output nothing."
)


def _get_client() -> genai.Client:
    global _client
    if _client is None:
        _client = genai.Client()
    return _client


async def transcribe(audio: bytes, mime_type: str = "audio/wav") -> str:
    resp = await _get_client().aio.models.generate_content(
        model=MODEL,
        contents=[types.Part.from_bytes(data=audio, mime_type=mime_type), PROMPT],
        config=types.GenerateContentConfig(temperature=0),
    )
    text = (resp.text or "").strip().strip('"“”')
    # Models sometimes answer "(no speech)" instead of an empty string.
    if text.lower().strip("().[] ") in ("no speech", "silence", "no clear speech", "inaudible"):
        return ""
    return text
