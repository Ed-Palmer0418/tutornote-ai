"""Unit tests for the deterministic safety checks.  Run:  python -m pytest -q"""

import copy
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import ai_client  # noqa: E402
import guardrails  # noqa: E402

STUDENTS = json.loads((ROOT / "data" / "students.json").read_text(encoding="utf-8"))
AIDEN = STUDENTS[0]
NOTES = "Aiden did better on quiz 2 (18/25). Still forgets the ± in the quadratic formula."
GOOD = ai_client.restore_name(
    json.loads((ROOT / "data" / "demo_responses.json").read_text(encoding="utf-8"))["S001"], "Aiden")


def run(draft, notes=NOTES, n=3):
    return guardrails.check_draft(draft, AIDEN, notes, STUDENTS, n)


def rules(flags):
    return {f["rule"] for f in flags}


def test_clean_draft_has_no_blocking_flags():
    assert guardrails.can_approve(run(GOOD))


def test_invented_score_is_blocked():
    d = copy.deepcopy(GOOD)
    d["report"]["summary"] += " He scored 24/25 on the last test."
    f = run(d)
    assert "Unverified score" in rules(f) and not guardrails.can_approve(f)


def test_score_from_notes_is_allowed():
    d = copy.deepcopy(GOOD)
    d["report"]["summary"] += " Class test: 30/40."
    assert "Unverified score" not in rules(run(d, NOTES + " Class test 30/40."))


def test_other_students_name_is_blocked():
    d = copy.deepcopy(GOOD)
    d["report"]["strengths"].append("Works well with Priya in group tasks.")
    assert "Wrong student" in rules(run(d))


def test_personal_data_is_blocked():
    d = copy.deepcopy(GOOD)
    d["report"]["next_steps"].append("Call Mrs Tan on 9123 4567 (NRIC S1234567D).")
    f = run(d)
    assert "Personal data" in rules(f) and not guardrails.can_approve(f)


def test_judgemental_language_is_blocked():
    d = copy.deepcopy(GOOD)
    d["report"]["areas_to_improve"].append("He is lazy about checking work.")
    assert "Tone" in rules(run(d))


def test_missing_answer_is_blocked():
    d = copy.deepcopy(GOOD)
    d["practice_questions"][0]["answer"] = ""
    assert "Missing answer" in rules(run(d))


def test_off_topic_question_is_warned_not_blocked():
    d = copy.deepcopy(GOOD)
    d["practice_questions"][2]["topic"] = "Probability"
    f = run(d)
    assert "Off-target question" in rules(f) and guardrails.can_approve(f)


def test_wrong_question_count_is_warned():
    assert "Question count" in rules(run(GOOD, n=5))


def test_name_removed_before_sending():
    msg = ai_client.build_user_message(AIDEN, NOTES, 3)
    assert "Aiden" not in msg and "[STUDENT]" in msg
    assert "Mrs Tan" not in msg  # parent details never sent


def test_name_restored_after_reply():
    out = ai_client.restore_name({"a": ["[STUDENT] improved"]}, "Aiden")
    assert out == {"a": ["Aiden improved"]}


def test_other_students_names_removed_before_sending():
    msg = ai_client.build_user_message(AIDEN, "Aiden worked with Priya today.", 3, ["Priya", "Wei Jie"])
    assert "Priya" not in msg and "another student" in msg
