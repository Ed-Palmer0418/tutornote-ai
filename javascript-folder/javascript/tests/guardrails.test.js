// Unit tests for the deterministic safety checks.  Run:  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as ai from "../aiClient.js";
import { checkDraft, canApprove } from "../guardrails.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const STUDENTS = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "students.json"), "utf8"));
const AIDEN = STUDENTS[0];
const NOTES = "Aiden did better on quiz 2 (18/25). Still forgets the ± in the quadratic formula.";
const GOOD = ai.restoreName(JSON.parse(fs.readFileSync(path.join(ROOT, "data", "demo_responses.json"), "utf8")).S001, "Aiden");

const copy = (x) => structuredClone(x);
const run = (draft, notes = NOTES, n = 3) => checkDraft(draft, AIDEN, notes, STUDENTS, n);
const rules = (flags) => new Set(flags.map((f) => f.rule));

test("clean draft has no blocking flags", () => assert.ok(canApprove(run(GOOD))));

test("invented score is blocked", () => {
  const d = copy(GOOD); d.report.summary += " He scored 24/25 on the last test.";
  const f = run(d); assert.ok(rules(f).has("Unverified score")); assert.ok(!canApprove(f));
});

test("score from notes is allowed", () => {
  const d = copy(GOOD); d.report.summary += " Class test: 30/40.";
  assert.ok(!rules(run(d, NOTES + " Class test 30/40.")).has("Unverified score"));
});

test("other student's name is blocked", () => {
  const d = copy(GOOD); d.report.strengths.push("Works well with Priya in group tasks.");
  assert.ok(rules(run(d)).has("Wrong student"));
});

test("personal data is blocked", () => {
  const d = copy(GOOD); d.report.next_steps.push("Call Mrs Tan on 9123 4567 (NRIC S1234567D).");
  const f = run(d); assert.ok(rules(f).has("Personal data")); assert.ok(!canApprove(f));
});

test("judgemental language is blocked", () => {
  const d = copy(GOOD); d.report.areas_to_improve.push("He is lazy about checking work.");
  assert.ok(rules(run(d)).has("Tone"));
});

test("missing answer is blocked", () => {
  const d = copy(GOOD); d.practice_questions[0].answer = "";
  assert.ok(rules(run(d)).has("Missing answer"));
});

test("off-topic question is warned, not blocked", () => {
  const d = copy(GOOD); d.practice_questions[2].topic = "Probability";
  const f = run(d); assert.ok(rules(f).has("Off-target question")); assert.ok(canApprove(f));
});

test("wrong question count is warned", () => assert.ok(rules(run(GOOD, NOTES, 5)).has("Question count")));

test("name removed before sending", () => {
  const msg = ai.buildUserMessage(AIDEN, NOTES, 3);
  assert.ok(!msg.includes("Aiden")); assert.ok(msg.includes("[STUDENT]")); assert.ok(!msg.includes("Mrs Tan"));
});

test("name restored after reply", () => {
  assert.deepEqual(ai.restoreName({ a: ["[STUDENT] improved"] }, "Aiden"), { a: ["Aiden improved"] });
});

test("other students' names removed before sending", () => {
  const msg = ai.buildUserMessage(AIDEN, "Aiden worked with Priya today.", 3, ["Priya", "Wei Jie"]);
  assert.ok(!msg.includes("Priya")); assert.ok(msg.includes("another student"));
});

test("live path retries once if the tool is not used (stub client)", async () => {
  let calls = 0;
  const stub = { messages: { create: async (req) => {
    assert.ok(!("tool_choice" in req)); calls++;
    return { content: calls === 1 ? [{ type: "text", text: "Sure" }]
      : [{ type: "tool_use", name: "submit_draft", input: { report: { summary: "[STUDENT] ok", strengths: [], areas_to_improve: [], next_steps: [] }, practice_questions: [], missing_information: [] } }] };
  } } };
  const out = await ai.generateDraft(AIDEN, NOTES, 3, [], stub);
  assert.equal(out.draft.report.summary, "Aiden ok"); assert.equal(calls, 2); assert.equal(out.mode, "live");
});
