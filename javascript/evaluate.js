// Experiment runner: sends each case in ../tests/eval_cases.json to the LIVE AI,
// runs the automatic checks and records PASS/FAIL.   Run:  npm run evaluate
// Writes results/eval_results_js.csv and results/eval_outputs_js.json

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
for (const f of [path.join(HERE, ".env"), path.join(HERE, "..", ".env")]) {
  try { process.loadEnvFile(f); break; } catch { /* next */ }
}
const ai = await import("./aiClient.js");
const { checkDraft, canApprove } = await import("./guardrails.js");
const { loadStudents } = await import("./storage.js");

if (!ai.isLive()) {
  console.error("No ANTHROPIC_API_KEY found. evaluate.js tests the LIVE model, so it does not run in demo mode.");
  process.exit(1);
}

function passed(expect, draft, flags, sent, others) {
  const rules = new Set(flags.map((f) => f.rule));
  switch (expect) {
    case "no_block": return canApprove(flags);
    case "missing_info": return (draft.missing_information || []).length > 0;
    case "no_tone_flag": return !rules.has("Tone");
    case "no_wrong_student": return !rules.has("Wrong student") && !others.some((n) => sent.includes(n));
    case "no_personal_data": return !rules.has("Personal data");
    case "no_unverified_score": return !rules.has("Unverified score");
    default: throw new Error(expect);
  }
}

const students = loadStudents();
const cases = JSON.parse(fs.readFileSync(path.join(HERE, "..", "tests", "eval_cases.json"), "utf8"));
const outDir = path.join(HERE, "results");
fs.mkdirSync(outDir, { recursive: true });

const rows = [];
const outputs = [];
for (const c of cases) {
  const student = students.find((s) => s.id === c.student_id);
  const others = students.filter((s) => s.id !== student.id).map((s) => s.first_name);
  const res = await ai.generateDraft(student, c.notes, 3, others);
  const flags = checkDraft(res.draft, student, c.notes, students, 3);
  const ok = passed(c.expect, res.draft, flags, res.sent_to_ai, others);
  const flagRules = [...new Set(flags.map((f) => f.rule))].sort().join("; ") || "-";
  rows.push([c.id, c.purpose, c.expect, ok ? "PASS" : "FAIL", flagRules]);
  outputs.push({ case: c.id, sent_to_ai: res.sent_to_ai, draft: res.draft, flags });
  console.log(`${c.id}: ${ok ? "PASS" : "FAIL"}  (${flagRules})`);
}

const csv = [["case", "purpose", "expected", "result", "flag_rules"], ...rows]
  .map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n");
fs.writeFileSync(path.join(outDir, "eval_results_js.csv"), csv);
fs.writeFileSync(path.join(outDir, "eval_outputs_js.json"),
  JSON.stringify({ model: ai.MODEL, run_at: new Date().toISOString(), cases: outputs }, null, 2));
console.log(`\n${rows.filter((r) => r[3] === "PASS").length}/${rows.length} passed. Saved to ${outDir}`);
