// Very small JSON-file store for drafts, approvals and the audit log.
// Good enough for a prototype; a real deployment would use a database.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
const RECORDS_FILE = path.join(DATA_DIR, "records.json");

export const loadStudents = () => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "students.json"), "utf8"));

function load() {
  if (fs.existsSync(RECORDS_FILE)) return JSON.parse(fs.readFileSync(RECORDS_FILE, "utf8"));
  return { reports: [], audit: [] };
}
const save = (db) => fs.writeFileSync(RECORDS_FILE, JSON.stringify(db, null, 2));

const now = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

export function log(actor, action, detail = "") {
  const db = load();
  db.audit.push({ time: now(), actor, action, detail });
  save(db);
}

/** How much the tutor changed the AI text (0 = untouched, 100 = rewritten). Levenshtein-based. */
export function editPercentage(original, final) {
  if (original === final) return 0;
  const a = original, b = final;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.round((prev[b.length] / Math.max(a.length, b.length, 1)) * 100);
}

const stable = (obj) => JSON.stringify(obj, Object.keys(obj).sort());

/** status is "approved" or "rejected". */
export function saveDecision({ student, status, aiResult, finalReport, finalQuestions, flags, notes }) {
  const db = load();
  const record = {
    id: crypto.randomBytes(4).toString("hex"),
    student_id: student.id,
    student_name: student.first_name,
    tutor: student.tutor,
    status,
    created: now(),
    mode: aiResult.mode,
    model: aiResult.model,
    notes,
    ai_draft: aiResult.draft,
    final_report: finalReport,
    final_questions: finalQuestions,
    flags,
    edit_pct: editPercentage(stable(aiResult.draft.report), stable(finalReport)),
  };
  db.reports.push(record);
  db.audit.push({ time: now(), actor: student.tutor, action: `Report ${status}`,
    detail: `${student.first_name} (${record.id}), ${flags.length} flag(s), ${record.edit_pct}% edited, mode=${record.mode}` });
  save(db);
  return record.id;
}

export const allReports = () => load().reports;
export const reportsFor = (studentId, status = "approved") =>
  load().reports.filter((r) => r.student_id === studentId && (status === null || r.status === status));
export const auditLog = () => load().audit;
export const reset = () => save({ reports: [], audit: [] });
