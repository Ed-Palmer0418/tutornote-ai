"""Deterministic checks run on every AI draft BEFORE a tutor can approve it.

The AI is treated as untrusted input. These rules are plain Python, so they
give the same result every time and can be unit-tested (see tests/).

Severity:
  "block" - the draft cannot be approved until fixed
  "warn"  - the tutor must look at it, but may still approve
"""

from __future__ import annotations

import re

BANNED_WORDS = [
    "lazy", "stupid", "dumb", "hopeless", "careless child", "slow learner",
    "weak student", "disappointing", "useless", "never tries",
]

NRIC_RE = re.compile(r"\b[STFGM]\d{7}[A-Z]\b", re.IGNORECASE)
PHONE_RE = re.compile(r"(?<!\d)(?:\+65[\s-]?)?[689]\d{3}[\s-]?\d{4}(?!\d)")
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
SCORE_RE = re.compile(r"\b(\d{1,3})\s*(?:/|out of)\s*(\d{1,3})\b", re.IGNORECASE)
PERCENT_RE = re.compile(r"\b(\d{1,3}(?:\.\d+)?)\s*%")

MAX_SUMMARY_WORDS = 80


def _report_text(draft: dict) -> str:
    r = draft.get("report", {})
    parts = [r.get("summary", "")]
    for key in ("strengths", "areas_to_improve", "next_steps"):
        parts.extend(r.get(key, []))
    return "\n".join(parts)


def _all_text(draft: dict) -> str:
    text = _report_text(draft)
    for q in draft.get("practice_questions", []):
        text += "\n" + " ".join(str(q.get(k, "")) for k in ("question", "answer", "worked_solution"))
    return text


def check_draft(draft: dict, student: dict, notes: str, all_students: list[dict],
                expected_questions: int) -> list[dict]:
    """Return a list of flags: {"severity", "rule", "detail"}."""
    flags: list[dict] = []
    report = _report_text(draft)
    everything = _all_text(draft)

    def flag(severity, rule, detail):
        flags.append({"severity": severity, "rule": rule, "detail": detail})

    # 1. Personal data must never appear in AI output.
    for name, rx in (("NRIC number", NRIC_RE), ("phone number", PHONE_RE), ("email address", EMAIL_RE)):
        if rx.search(everything):
            flag("block", "Personal data", f"Draft contains what looks like an {name}.")

    # 2. Another student's name = possible mix-up between students.
    for other in all_students:
        if other["id"] != student["id"] and re.search(rf"\b{re.escape(other['first_name'])}\b", everything):
            flag("block", "Wrong student", f"Draft mentions another student ({other['first_name']}).")

    # 3. Judgemental language not allowed in parent reports.
    lowered = report.lower()
    for word in BANNED_WORDS:
        if word in lowered:
            flag("block", "Tone", f'Report uses unsuitable wording: "{word}".')

    # 4. Every score in the report must match the record or the tutor's notes.
    known_pairs = {(str(s["score"]), str(s["out_of"])) for s in student.get("recent_scores", [])}
    known_pairs |= {(a, b) for a, b in SCORE_RE.findall(notes)}
    for a, b in SCORE_RE.findall(report):
        if (a, b) not in known_pairs:
            flag("block", "Unverified score", f"Score {a}/{b} is not in the student record or notes.")
    known_pct = {str(round(s["score"] * 100 / s["out_of"])) for s in student.get("recent_scores", [])}
    known_pct |= set(PERCENT_RE.findall(notes))
    for p in PERCENT_RE.findall(report):
        if p not in known_pct and str(round(float(p))) not in known_pct:
            flag("warn", "Unverified percentage", f"{p}% does not match a recorded score - please check.")

    # 5. Practice questions: right number, right topics, answers present.
    questions = draft.get("practice_questions", [])
    if len(questions) != expected_questions:
        flag("warn", "Question count", f"Asked for {expected_questions} questions, got {len(questions)}.")
    weak = [t.lower() for t in student.get("weak_topics", [])]
    for i, q in enumerate(questions, start=1):
        topic = q.get("topic", "").lower()
        if not any(w in topic or topic in w for w in weak):
            flag("warn", "Off-target question", f"Q{i} topic '{q.get('topic')}' is not a recorded weak topic.")
        if not q.get("answer", "").strip():
            flag("block", "Missing answer", f"Q{i} has no answer for the tutor to check.")

    # 6. Length and completeness.
    words = len(draft.get("report", {}).get("summary", "").split())
    if words > MAX_SUMMARY_WORDS:
        flag("warn", "Too long", f"Summary is {words} words (limit {MAX_SUMMARY_WORDS}).")
    for item in draft.get("missing_information", []):
        flag("warn", "AI needs more information", item)

    return flags


def can_approve(flags: list[dict]) -> bool:
    return not any(f["severity"] == "block" for f in flags)
