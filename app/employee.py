"""Routes a customer message to the live ADK employee, or the offline one."""
import traceback

from . import config, demo


async def reply(site_id: str, session_id: str, message: str, dry_run: bool = False) -> dict:
    if config.live_enabled():
        try:
            from .agents import employee_reply
            res = await employee_reply(site_id, session_id, message, dry_run=dry_run)
            res["engine"] = "adk"
            return res
        except Exception:
            traceback.print_exc()
    res = demo.respond(site_id, session_id, message, dry_run=dry_run)
    res["engine"] = "offline"
    return res
