"""TutorNote AI - prototype web app (Streamlit).

Run:  streamlit run app.py

Three views, one per stakeholder:
  * Tutor        - write notes -> AI draft -> automatic checks -> edit -> approve/reject
  * Parent       - sees ONLY reports a tutor has approved
  * Centre owner - quality dashboard and audit log
"""

from __future__ import annotations

import streamlit as st

import ai_client
import guardrails
import storage

st.set_page_config(page_title="TutorNote AI", page_icon="📝", layout="wide")

students = storage.load_students()
by_label = {f"{s['first_name']} - {s['level']} {s['subject']}": s for s in students}


def lines(items: list[str]) -> str:
    return "\n".join(items)


def unlines(text: str) -> list[str]:
    return [x.strip(" -•\t") for x in text.splitlines() if x.strip()]


# ---------------------------------------------------------------- sidebar
st.sidebar.title("📝 TutorNote AI")
role = st.sidebar.radio("View as", ["Tutor", "Parent", "Centre owner"])
if ai_client.is_live():
    st.sidebar.success(f"Live Generative AI\n\nModel: {ai_client.MODEL}")
else:
    st.sidebar.warning("DEMO MODE - no API key set.\n\nAI output is a stored sample, not a live call. "
                       "Add ANTHROPIC_API_KEY to use Claude.")
st.sidebar.caption("Prototype for BELLS Module 8 - Edward")


# ================================================================ TUTOR
if role == "Tutor":
    st.title("Tutor workspace")
    st.caption("Step 1 Notes  →  Step 2 AI draft  →  Step 3 Checks & edit  →  Step 4 Approve")

    label = st.selectbox("Student", list(by_label))
    student = by_label[label]
    if st.session_state.get("student_id") != student["id"]:
        st.session_state.update(student_id=student["id"], result=None, flags=None, saved=None)

    c1, c2 = st.columns([2, 1])
    with c2:
        st.markdown("**Student record**")
        st.write(f"Weak topics: {', '.join(student['weak_topics'])}")
        st.write(f"Strong topics: {', '.join(student['strong_topics'])}")
        for s in student["recent_scores"]:
            st.write(f"{s['assessment']}: {s['score']}/{s['out_of']}")
    with c1:
        st.subheader("Step 1 - Your lesson notes")
        notes = st.text_area("Rough notes are fine - the AI will turn them into a parent report.",
                             key=f"notes_{student['id']}", height=160,
                             placeholder="e.g. Did better on quiz 2. Still forgets ± in quadratic formula...")
        n_q = st.slider("Number of practice questions", 1, 5, 3)
        if st.button("Step 2 - Generate AI draft", type="primary", disabled=not notes.strip()):
            with st.spinner("Asking the AI for a draft..."):
                others = [s["first_name"] for s in students if s["id"] != student["id"]]
                result = ai_client.generate_draft(student, notes, n_q, others)
            st.session_state.result = result
            st.session_state.flags = guardrails.check_draft(result["draft"], student, notes, students, n_q)
            st.session_state.saved = None
            storage.log(student["tutor"], "AI draft generated",
                        f"{student['first_name']}, mode={result['mode']}")

    result = st.session_state.get("result")
    if result:
        st.divider()
        st.subheader("Step 2 - AI draft")
        if result["mode"] == "demo":
            st.warning("Demo mode: this draft is a stored sample, not a live AI response.")
        else:
            st.success(f"Generated live by {result['model']}.")
        with st.expander("Privacy check: exactly what was sent to the AI (name removed)"):
            st.code(result["sent_to_ai"], language="text")

        st.subheader("Step 3 - Automatic checks")
        flags = st.session_state.flags
        if not flags:
            st.success("No problems found by the automatic checks. Please still read everything.")
        for f in flags:
            (st.error if f["severity"] == "block" else st.warning)(
                f"**{f['severity'].upper()} - {f['rule']}:** {f['detail']}")

        draft = result["draft"]
        rep = draft["report"]
        st.markdown("**Edit the parent report** (one point per line)")
        k = st.session_state.student_id
        summary = st.text_area("Summary", rep["summary"], key=f"sum_{k}")
        strengths = st.text_area("Strengths", lines(rep["strengths"]), key=f"str_{k}")
        improve = st.text_area("Areas to improve", lines(rep["areas_to_improve"]), key=f"imp_{k}")
        nxt = st.text_area("Next steps", lines(rep["next_steps"]), key=f"nxt_{k}")

        st.markdown("**Practice questions - check every answer**")
        final_questions = []
        for i, q in enumerate(draft["practice_questions"], start=1):
            with st.expander(f"Q{i}. [{q['topic']} - {q['difficulty']}] {q['question'][:70]}", expanded=i == 1):
                qt = st.text_area("Question", q["question"], key=f"q{i}_{k}")
                ans = st.text_input("Answer", q["answer"], key=f"a{i}_{k}")
                sol = st.text_area("Worked solution", q["worked_solution"], key=f"s{i}_{k}")
                keep = st.checkbox("Include this question", True, key=f"keep{i}_{k}")
                if keep:
                    final_questions.append({**q, "question": qt, "answer": ans, "worked_solution": sol})

        final_report = {"summary": summary, "strengths": unlines(strengths),
                        "areas_to_improve": unlines(improve), "next_steps": unlines(nxt)}

        # Re-run the checks on the tutor's edited version.
        final_flags = guardrails.check_draft({"report": final_report, "practice_questions": final_questions},
                                             student, notes, students, len(final_questions))
        blocking = [f for f in final_flags if f["severity"] == "block"]

        st.subheader("Step 4 - Approve or reject")
        ok1 = st.checkbox("I have read the whole report and it is accurate and fair.", key=f"ok1_{k}")
        ok2 = st.checkbox("I have checked every practice-question answer.", key=f"ok2_{k}")
        if blocking:
            st.error(f"{len(blocking)} blocking issue(s) remain in your edited version - fix them to approve:\n\n"
                     + "\n".join(f"- **{f['rule']}:** {f['detail']}" for f in blocking))
        b1, b2 = st.columns(2)
        if b1.button("✅ Approve and release to parent", type="primary",
                     disabled=not (ok1 and ok2) or bool(blocking)):
            rid = storage.save_decision(student, student["tutor"], "approved", result, final_report,
                                        final_questions, st.session_state.flags, notes)
            st.session_state.saved = ("approved", rid)
        if b2.button("❌ Reject draft"):
            rid = storage.save_decision(student, student["tutor"], "rejected", result, final_report,
                                        final_questions, st.session_state.flags, notes)
            st.session_state.saved = ("rejected", rid)
        if st.session_state.get("saved"):
            status, rid = st.session_state.saved
            if status == "approved":
                st.success(f"Report {rid} approved. {student['parent_name']} can now see it in the Parent view.")
            else:
                st.info(f"Draft {rid} rejected and logged. Nothing was sent to the parent.")


# ================================================================ PARENT
elif role == "Parent":
    st.title("Parent portal")
    st.caption("Only reports approved by your child's tutor appear here.")
    label = st.selectbox("Your child", list(by_label))
    student = by_label[label]
    reports = storage.reports_for(student["id"], "approved")
    if not reports:
        st.info("No approved reports yet.")
    for r in reversed(reports):
        fr = r["final_report"]
        with st.container(border=True):
            st.subheader(f"Progress report - {r['created'][:10]}")
            st.caption(f"Approved by {r['tutor']} · {student['level']} {student['subject']}")
            st.write(fr["summary"])
            a, b, c = st.columns(3)
            a.markdown("**Strengths**\n\n" + "\n".join(f"- {x}" for x in fr["strengths"]))
            b.markdown("**Working on**\n\n" + "\n".join(f"- {x}" for x in fr["areas_to_improve"]))
            c.markdown("**Next steps**\n\n" + "\n".join(f"- {x}" for x in fr["next_steps"]))
            st.markdown("**Practice at home**")
            for i, q in enumerate(r["final_questions"], start=1):
                st.write(f"{i}. {q['question']}")
            if st.toggle("Show answers", key=f"ans_{r['id']}"):
                for i, q in enumerate(r["final_questions"], start=1):
                    st.write(f"{i}. **{q['answer']}** - {q['worked_solution']}")
            st.caption("Report drafted with AI assistance and reviewed by your child's tutor.")


# ================================================================ OWNER
else:
    st.title("Centre owner dashboard")
    reports = storage.all_reports()
    approved = [r for r in reports if r["status"] == "approved"]
    rejected = [r for r in reports if r["status"] == "rejected"]
    m1, m2, m3, m4 = st.columns(4)
    m1.metric("Drafts reviewed", len(reports))
    m2.metric("Approved", len(approved))
    m3.metric("Rejected", len(rejected))
    avg_edit = round(sum(r["edit_pct"] for r in reports) / len(reports)) if reports else 0
    m4.metric("Avg. tutor edit", f"{avg_edit}%", help="How much tutors changed the AI text before deciding.")

    st.subheader("Automatic-check flags raised on AI drafts")
    counts: dict[str, int] = {}
    for r in reports:
        for f in r["flags"]:
            counts[f["rule"]] = counts.get(f["rule"], 0) + 1
    if counts:
        st.table([{"Check": k, "Times raised": v} for k, v in sorted(counts.items(), key=lambda x: -x[1])])
    else:
        st.write("No flags yet.")

    st.subheader("Reports")
    st.dataframe([{"ID": r["id"], "Student": r["student_name"], "Tutor": r["tutor"], "Status": r["status"],
                   "Flags": len(r["flags"]), "Edited %": r["edit_pct"], "AI mode": r["mode"],
                   "Created": r["created"]} for r in reports], use_container_width=True)

    st.subheader("Audit log")
    st.dataframe(list(reversed(storage.audit_log())), use_container_width=True)

    if st.button("Reset demo data"):
        storage.reset()
        st.rerun()
