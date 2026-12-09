"""Walk through every stage of the app in a headless browser and save screenshots.

1. Start the app:   streamlit run app.py
2. In another terminal:   python tools/capture_screenshots.py
Screenshots are saved to results/evidence/.  Needs:  pip install playwright && playwright install chromium
"""

from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://localhost:8501"
OUT = Path(__file__).resolve().parents[1] / "results" / "evidence"
NOTES = ("Aiden did much better on quiz 2 (18/25). Factorising quadratics is now confident but he still "
         "forgets the ± when using the quadratic formula. Trig: mixes up sin and cos when finding the "
         "opposite side. Homework handed in on time all month.")


def shot(page, name, anchor=None):
    """Scroll so `anchor` text is at the top of the main panel, then capture the window."""
    page.wait_for_timeout(1200)
    if anchor:
        page.get_by_text(anchor).first.evaluate("e => e.scrollIntoView({block: 'start'})")
        page.wait_for_timeout(600)
    page.screenshot(path=str(OUT / f"{name}.png"))
    print("saved", name)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        page = p.chromium.launch().new_page(viewport={"width": 1400, "height": 1000})
        page.goto(URL)
        page.wait_for_selector("text=Tutor workspace")

        # Reset data via owner view
        page.get_by_text("Centre owner", exact=True).click()
        page.get_by_role("button", name="Reset demo data").click()
        page.wait_for_timeout(1500)
        page.get_by_text("Tutor", exact=True).click()
        page.wait_for_selector("text=Tutor workspace")

        # Stage 1: notes
        box = page.get_by_label("Rough notes are fine")
        box.fill(NOTES)
        box.press("Control+Enter")
        shot(page, "01_tutor_notes")

        # Stage 2: AI draft + privacy view
        page.get_by_role("button", name="Step 2 - Generate AI draft").click()
        page.wait_for_selector("text=Step 3 - Automatic checks", timeout=60000)
        page.get_by_text("Privacy check").click()
        shot(page, "02_ai_draft_privacy", "Step 2 - AI draft")

        # Stage 3: automatic checks, editable report and questions
        shot(page, "03_checks_and_editing", "Step 3 - Automatic checks")

        # Stage 3b: guardrail catches an invented score added to the summary
        summary = page.get_by_label("Summary")
        original = summary.input_value()
        summary.fill(original + " He scored 24/25 on his last test.")
        summary.press("Control+Enter")
        page.wait_for_selector("text=blocking issue")
        shot(page, "03b_guardrail_blocks_invented_score", "Step 4 - Approve or reject")
        summary.fill(original)
        summary.press("Control+Enter")
        page.wait_for_timeout(1000)

        # Stage 4: approve
        page.get_by_text("I have read the whole report").click()
        page.get_by_text("I have checked every practice-question answer").click()
        page.get_by_role("button", name="Approve and release to parent").click()
        page.wait_for_selector("text=can now see it in the Parent view")
        shot(page, "04_tutor_approved", "Step 4 - Approve or reject")

        # Stage 5: parent view
        page.get_by_text("Parent", exact=True).click()
        page.wait_for_selector("text=Parent portal")
        page.get_by_text("Show answers").click()
        shot(page, "05_parent_portal")

        # Stage 6: owner dashboard
        page.get_by_text("Centre owner", exact=True).click()
        page.wait_for_selector("text=Centre owner dashboard")
        shot(page, "06_owner_dashboard")


if __name__ == "__main__":
    main()
