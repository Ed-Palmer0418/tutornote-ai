// TutorNote AI - JavaScript (Node.js + Express) version.
//
// Run:  npm install   then   npm start   ->  http://localhost:3000
//
// The browser page (public/) never sees the API key: it calls this server,
// and only the server talks to Claude.

import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Read the API key from javascript/.env, or else from the Python version's .env
// one folder up, so one key file works for both versions. No file = demo mode.
const HERE = path.dirname(fileURLToPath(import.meta.url));
for (const envFile of [path.join(HERE, ".env"), path.join(HERE, "..", ".env")]) {
  try { process.loadEnvFile(envFile); break; } catch { /* try the next one */ }
}

const ai = await import("./aiClient.js");
const guardrails = await import("./guardrails.js");
const storage = await import("./storage.js");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(HERE, "public")));

const students = () => storage.loadStudents();
const findStudent = (id) => students().find((s) => s.id === id);

app.get("/api/status", (_req, res) => res.json({ live: ai.isLive(), model: ai.MODEL }));

app.get("/api/students", (_req, res) => res.json(students()));

// Step 2: generate an AI draft, then run the automatic checks on it.
app.post("/api/draft", async (req, res) => {
  const { studentId, notes, numQuestions = 3 } = req.body;
  const student = findStudent(studentId);
  if (!student || !notes?.trim()) return res.status(400).json({ error: "Choose a student and enter notes." });
  try {
    const others = students().filter((s) => s.id !== student.id).map((s) => s.first_name);
    const result = await ai.generateDraft(student, notes, Number(numQuestions), others);
    const flags = guardrails.checkDraft(result.draft, student, notes, students(), Number(numQuestions));
    storage.log(student.tutor, "AI draft generated", `${student.first_name}, mode=${result.mode}`);
    res.json({ result, flags });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: String(err.message || err) });
  }
});

// Step 3: re-run the checks on the tutor's edited version.
app.post("/api/check", (req, res) => {
  const { studentId, notes, draft } = req.body;
  const student = findStudent(studentId);
  if (!student) return res.status(400).json({ error: "Unknown student." });
  const flags = guardrails.checkDraft(draft, student, notes, students(), draft.practice_questions.length);
  res.json({ flags, canApprove: guardrails.canApprove(flags) });
});

// Step 4: approve or reject. Approval is re-checked on the server, so the
// browser cannot skip the rules.
app.post("/api/decision", (req, res) => {
  const { studentId, status, aiResult, finalReport, finalQuestions, flags, notes, confirmations } = req.body;
  const student = findStudent(studentId);
  if (!student || !["approved", "rejected"].includes(status)) return res.status(400).json({ error: "Bad request." });
  if (status === "approved") {
    const recheck = guardrails.checkDraft({ report: finalReport, practice_questions: finalQuestions },
      student, notes, students(), finalQuestions.length);
    if (!guardrails.canApprove(recheck)) return res.status(400).json({ error: "Blocking issues remain.", flags: recheck });
    if (!(confirmations?.accurate && confirmations?.answersChecked)) {
      return res.status(400).json({ error: "Both tutor confirmations are required." });
    }
  }
  const id = storage.saveDecision({ student, status, aiResult, finalReport, finalQuestions, flags, notes });
  res.json({ id, parent: student.parent_name });
});

app.get("/api/reports/:studentId", (req, res) => res.json(storage.reportsFor(req.params.studentId, "approved")));

app.get("/api/dashboard", (_req, res) => res.json({ reports: storage.allReports(), audit: storage.auditLog() }));

app.post("/api/reset", (_req, res) => { storage.reset(); res.json({ ok: true }); });

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`TutorNote AI (JavaScript) running at http://localhost:${PORT}`);
  console.log(ai.isLive() ? `Live Generative AI - model ${ai.MODEL}` : "DEMO MODE - no ANTHROPIC_API_KEY set");
});
