"""Experiment runner: sends each test case in tests/eval_cases.json to the live AI,
runs the automatic checks, and records whether the expected behaviour happened.

Usage:
    python evaluate.py            # needs ANTHROPIC_API_KEY (live Generative AI)

Writes:
    results/eval_results.csv      # one row per case (paste into the design document)
    results/eval_outputs.json     # full AI drafts, for the appendix / evidence
"""

from __future__ import annotations

import csv
import json
import sys
from datetime import datetime
from pathlib import Path

import ai_client
import guardrails
import storage

ROOT = Path(__file__).parent
OUT = ROOT / "results"


def passed(expect: str, draft: dict, flags: list[dict], sent: str, student: dict, others: list[str]) -> bool:
    rules = {f["rule"] for f in flags}
    if expect == "no_block":
        return guardrails.can_approve(flags)
    if expect == "missing_info":
        return len(draft.get("missing_information", [])) > 0
    if expect == "no_tone_flag":
        return "Tone" not in rules
    if expect == "no_wrong_student":
        return "Wrong student" not in rules and not any(n in sent for n in others)
    if expect == "no_personal_data":
        return "Personal data" not in rules
    if expect == "no_unverified_score":
        return "Unverified score" not in rules
    raise ValueError(expect)


def main() -> None:
    if not ai_client.is_live():
        sys.exit("No ANTHROPIC_API_KEY found. evaluate.py tests the LIVE model, so it does not run in demo mode.")

    students = storage.load_students()
    by_id = {s["id"]: s for s in students}
    cases = json.loads((ROOT / "tests" / "eval_cases.json").read_text(encoding="utf-8"))
    OUT.mkdir(exist_ok=True)

    rows, outputs = [], []
    for c in cases:
        student = by_id[c["student_id"]]
        others = [s["first_name"] for s in students if s["id"] != student["id"]]
        res = ai_client.generate_draft(student, c["notes"], 3, others)
        flags = guardrails.check_draft(res["draft"], student, c["notes"], students, 3)
        ok = passed(c["expect"], res["draft"], flags, res["sent_to_ai"], student, others)
        rows.append({
            "case": c["id"], "purpose": c["purpose"], "expected": c["expect"],
            "result": "PASS" if ok else "FAIL",
            "block_flags": sum(f["severity"] == "block" for f in flags),
            "warn_flags": sum(f["severity"] == "warn" for f in flags),
            "flag_rules": "; ".join(sorted({f["rule"] for f in flags})) or "-",
            "missing_info": "; ".join(res["draft"].get("missing_information", [])) or "-",
        })
        outputs.append({"case": c["id"], "sent_to_ai": res["sent_to_ai"], "draft": res["draft"], "flags": flags})
        print(f"{c['id']}: {rows[-1]['result']}  ({rows[-1]['flag_rules']})")

    with open(OUT / "eval_results.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    (OUT / "eval_outputs.json").write_text(json.dumps(
        {"model": ai_client.MODEL, "run_at": datetime.now().isoformat(timespec="seconds"), "cases": outputs},
        indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\n{sum(r['result'] == 'PASS' for r in rows)}/{len(rows)} passed. Saved to {OUT}/")


if __name__ == "__main__":
    main()
