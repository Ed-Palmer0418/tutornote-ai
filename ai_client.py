"""Generative AI layer for TutorNote AI.

Sends a tutor's rough lesson notes to Claude and gets back a structured draft:
a parent progress report plus targeted practice questions.

Design rules (see design document, sections A3 and A5):
* The AI only DRAFTS. Nothing is sent to a parent until a tutor approves it.
* Student names are replaced with the placeholder [STUDENT] before anything
  leaves the centre (data minimisation for PDPA). The real name is put back
  locally after the reply arrives.
* The model is told to answer through a fixed JSON schema (a "tool"). The app
  checks the reply has the required fields, asks once more if it does not,
  and otherwise shows an error - so it always works with the same fields.
* If no ANTHROPIC_API_KEY is set, the app runs in DEMO MODE and returns a
  clearly labelled sample response instead of calling the API.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

try:  # optional: read ANTHROPIC_API_KEY from a local .env file
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

MODEL = os.getenv("TUTORNOTE_MODEL", "claude-sonnet-5-5")
PLACEHOLDER = "[STUDENT]"
DATA_DIR = Path(__file__).parent / "data"

SYSTEM_PROMPT = """You are an assistant for tutors at a small Singapore tuition centre.
You turn a tutor's rough lesson notes into (1) a short progress report for a parent
and (2) practice questions for the student.

Rules:
- Refer to the student only as [STUDENT]. Never invent a name.
- Use ONLY facts found in the tutor notes or the student record. Do not invent
  scores, dates, behaviours or achievements.
- Tone: warm, honest, specific and professional. No labels such as "lazy" or "weak student".
- Practice questions must target the student's weak topics and suit their level
  (Singapore MOE syllabus). Give the correct final answer and a short worked solution.
- If the notes are too vague to write a fair report, say so in `missing_information`
  instead of guessing.
Always reply by calling the `submit_draft` tool - never reply with plain text."""

DRAFT_TOOL = {
    "name": "submit_draft",
    "description": "Submit the draft parent report and practice questions.",
    "input_schema": {
        "type": "object",
        "properties": {
            "report": {
                "type": "object",
                "properties": {
                    "summary": {"type": "string", "description": "2-3 sentence overview for the parent."},
                    "strengths": {"type": "array", "items": {"type": "string"}},
                    "areas_to_improve": {"type": "array", "items": {"type": "string"}},
                    "next_steps": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["summary", "strengths", "areas_to_improve", "next_steps"],
            },
            "practice_questions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "topic": {"type": "string"},
                        "difficulty": {"type": "string", "enum": ["easy", "medium", "hard"]},
                        "question": {"type": "string"},
                        "answer": {"type": "string"},
                        "worked_solution": {"type": "string"},
                    },
                    "required": ["topic", "difficulty", "question", "answer", "worked_solution"],
                },
            },
            "missing_information": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Anything the tutor should add before the report is fair. Empty if none.",
            },
        },
        "required": ["report", "practice_questions", "missing_information"],
    },
}


def is_live() -> bool:
    """True when an API key is configured (live Generative AI), False for demo mode."""
    return bool(os.getenv("ANTHROPIC_API_KEY"))


def pseudonymise(text: str, first_name: str) -> str:
    """Replace the student's first name (any case) with the placeholder."""
    if not first_name:
        return text
    return re.sub(re.escape(first_name), PLACEHOLDER, text, flags=re.IGNORECASE)


def restore_name(obj, first_name: str):
    """Recursively put the student's name back into every string."""
    if isinstance(obj, str):
        return obj.replace(PLACEHOLDER, first_name)
    if isinstance(obj, list):
        return [restore_name(x, first_name) for x in obj]
    if isinstance(obj, dict):
        return {k: restore_name(v, first_name) for k, v in obj.items()}
    return obj


def remove_other_names(text: str, other_names: list[str]) -> str:
    """Replace names of OTHER students mentioned in the notes with a neutral phrase."""
    for name in other_names:
        text = re.sub(rf"\b{re.escape(name)}\b", "another student", text, flags=re.IGNORECASE)
    return text


def build_user_message(student: dict, notes: str, num_questions: int,
                       other_names: list[str] | None = None) -> str:
    """What is actually sent to the model: no names, no parent details."""
    notes = remove_other_names(notes, other_names or [])
    safe_record = {
        "level": student["level"],
        "subject": student["subject"],
        "weak_topics": student["weak_topics"],
        "strong_topics": student["strong_topics"],
        "recent_scores": student["recent_scores"],
    }
    return (
        f"Student record (anonymised):\n{json.dumps(safe_record, indent=2)}\n\n"
        f"Tutor's lesson notes:\n{pseudonymise(notes, student['first_name'])}\n\n"
        f"Write the parent report and exactly {num_questions} practice questions."
    )


REQUIRED_KEYS = {"report", "practice_questions", "missing_information"}


def _extract_draft(response) -> dict | None:
    """Return the draft from a submit_draft tool call (or, as a fallback, from JSON
    in a text reply). Returns None if the reply does not have the required fields."""
    for block in response.content:
        if getattr(block, "type", None) == "tool_use" and block.name == "submit_draft":
            data = block.input
            if isinstance(data, dict) and REQUIRED_KEYS <= data.keys():
                return data
    for block in response.content:
        if getattr(block, "type", None) == "text":
            text = block.text
            start, end = text.find("{"), text.rfind("}")
            if start != -1 and end > start:
                try:
                    data = json.loads(text[start:end + 1])
                except json.JSONDecodeError:
                    continue
                if isinstance(data, dict) and REQUIRED_KEYS <= data.keys():
                    return data
    return None


def _demo_response(student: dict) -> dict:
    demo = json.loads((DATA_DIR / "demo_responses.json").read_text(encoding="utf-8"))
    return demo.get(student["id"], demo["S001"])


def generate_draft(student: dict, notes: str, num_questions: int = 3,
                   other_names: list[str] | None = None) -> dict:
    """Return {"draft": {...}, "sent_to_ai": str, "mode": "live"|"demo", "model": str}."""
    user_message = build_user_message(student, notes, num_questions, other_names)

    if not is_live():
        draft = _demo_response(student)
        mode = "demo"
    else:
        import anthropic  # imported here so demo mode works without the package

        client = anthropic.Anthropic()
        messages = [{"role": "user", "content": user_message}]
        draft = None
        for _attempt in range(2):  # ask once, and once more if the tool was not used
            # Some newer models do not accept a forced tool_choice, so the tool is
            # offered and the system prompt tells the model to use it.
            response = client.messages.create(
                model=MODEL,
                max_tokens=4000,
                system=SYSTEM_PROMPT,
                tools=[DRAFT_TOOL],
                messages=messages,
            )
            draft = _extract_draft(response)
            if draft is not None:
                break
            messages = messages + [
                {"role": "assistant", "content": response.content},
                {"role": "user", "content": "Please reply only by calling the submit_draft tool."},
            ]
        if draft is None:
            raise RuntimeError("The AI did not return a draft in the expected format. Please try again.")
        mode = "live"

    return {
        "draft": restore_name(draft, student["first_name"]),
        "sent_to_ai": user_message,
        "mode": mode,
        "model": MODEL if mode == "live" else "demo (no API call)",
    }
