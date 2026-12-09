"""Very small JSON-file store for drafts, approvals and the audit log.

Good enough for a prototype; a real deployment would use a database.
"""

from __future__ import annotations

import difflib
import json
import uuid
from datetime import datetime
from pathlib import Path

DATA_DIR = Path(__file__).parent / "data"
RECORDS_FILE = DATA_DIR / "records.json"


def load_students() -> list[dict]:
    return json.loads((DATA_DIR / "students.json").read_text(encoding="utf-8"))


def _load() -> dict:
    if RECORDS_FILE.exists():
        return json.loads(RECORDS_FILE.read_text(encoding="utf-8"))
    return {"reports": [], "audit": []}


def _save(db: dict) -> None:
    RECORDS_FILE.write_text(json.dumps(db, indent=2, ensure_ascii=False), encoding="utf-8")


def _now() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def log(actor: str, action: str, detail: str = "") -> None:
    db = _load()
    db["audit"].append({"time": _now(), "actor": actor, "action": action, "detail": detail})
    _save(db)


def edit_percentage(original: str, final: str) -> int:
    """How much the tutor changed the AI text (0 = untouched, 100 = rewritten)."""
    ratio = difflib.SequenceMatcher(None, original, final).ratio()
    return round((1 - ratio) * 100)


def save_decision(student: dict, tutor: str, status: str, ai_result: dict,
                  final_report: dict, final_questions: list, flags: list, notes: str) -> str:
    """status is 'approved' or 'rejected'."""
    db = _load()
    original = json.dumps(ai_result["draft"]["report"], sort_keys=True)
    final = json.dumps(final_report, sort_keys=True)
    record = {
        "id": uuid.uuid4().hex[:8],
        "student_id": student["id"],
        "student_name": student["first_name"],
        "tutor": tutor,
        "status": status,
        "created": _now(),
        "mode": ai_result["mode"],
        "model": ai_result["model"],
        "notes": notes,
        "ai_draft": ai_result["draft"],
        "final_report": final_report,
        "final_questions": final_questions,
        "flags": flags,
        "edit_pct": edit_percentage(original, final),
    }
    db["reports"].append(record)
    db["audit"].append({"time": _now(), "actor": tutor, "action": f"Report {status}",
                        "detail": f"{student['first_name']} ({record['id']}), {len(flags)} flag(s), "
                                  f"{record['edit_pct']}% edited, mode={record['mode']}"})
    _save(db)
    return record["id"]


def reports_for(student_id: str, status: str | None = "approved") -> list[dict]:
    return [r for r in _load()["reports"]
            if r["student_id"] == student_id and (status is None or r["status"] == status)]


def all_reports() -> list[dict]:
    return _load()["reports"]


def audit_log() -> list[dict]:
    return _load()["audit"]


def reset() -> None:
    _save({"reports": [], "audit": []})
