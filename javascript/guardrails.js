// Deterministic checks run on every AI draft BEFORE a tutor can approve it.
// The AI is treated as untrusted input. Plain rules give the same result every
// time and are unit-tested (tests/guardrails.test.js).
//
// Severity: "block" = cannot be approved until fixed; "warn" = tutor must look.

export const BANNED_WORDS = [
  "lazy", "stupid", "dumb", "hopeless", "careless child", "slow learner",
  "weak student", "disappointing", "useless", "never tries",
];

const NRIC_RE = /\b[STFGM]\d{7}[A-Z]\b/i;
const PHONE_RE = /(?<!\d)(?:\+65[\s-]?)?[689]\d{3}[\s-]?\d{4}(?!\d)/;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/;
const SCORE_RE = /\b(\d{1,3})\s*(?:\/|out of)\s*(\d{1,3})\b/gi;
const PERCENT_RE = /\b(\d{1,3}(?:\.\d+)?)\s*%/g;

export const MAX_SUMMARY_WORDS = 80;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const scores = (text) => [...text.matchAll(SCORE_RE)].map((m) => [m[1], m[2]]);
const percents = (text) => [...text.matchAll(PERCENT_RE)].map((m) => m[1]);

function reportText(draft) {
  const r = draft.report || {};
  return [r.summary || "", ...(r.strengths || []), ...(r.areas_to_improve || []), ...(r.next_steps || [])].join("\n");
}

function allText(draft) {
  let text = reportText(draft);
  for (const q of draft.practice_questions || []) {
    text += "\n" + [q.question, q.answer, q.worked_solution].map((x) => x || "").join(" ");
  }
  return text;
}

/** Returns a list of flags: { severity, rule, detail }. */
export function checkDraft(draft, student, notes, allStudents, expectedQuestions) {
  const flags = [];
  const flag = (severity, rule, detail) => flags.push({ severity, rule, detail });
  const report = reportText(draft);
  const everything = allText(draft);

  // 1. Personal data must never appear in AI output.
  for (const [name, rx] of [["NRIC number", NRIC_RE], ["phone number", PHONE_RE], ["email address", EMAIL_RE]]) {
    if (rx.test(everything)) flag("block", "Personal data", `Draft contains what looks like an ${name}.`);
  }

  // 2. Another student's name = possible mix-up between students.
  for (const other of allStudents) {
    if (other.id !== student.id && new RegExp(`\\b${escapeRe(other.first_name)}\\b`).test(everything)) {
      flag("block", "Wrong student", `Draft mentions another student (${other.first_name}).`);
    }
  }

  // 3. Judgemental language not allowed in parent reports.
  const lowered = report.toLowerCase();
  for (const word of BANNED_WORDS) {
    if (lowered.includes(word)) flag("block", "Tone", `Report uses unsuitable wording: "${word}".`);
  }

  // 4. Every score in the report must match the record or the tutor's notes.
  const known = new Set((student.recent_scores || []).map((s) => `${s.score}/${s.out_of}`));
  for (const [a, b] of scores(notes)) known.add(`${a}/${b}`);
  for (const [a, b] of scores(report)) {
    if (!known.has(`${a}/${b}`)) flag("block", "Unverified score", `Score ${a}/${b} is not in the student record or notes.`);
  }
  const knownPct = new Set((student.recent_scores || []).map((s) => String(Math.round((s.score * 100) / s.out_of))));
  for (const p of percents(notes)) knownPct.add(p);
  for (const p of percents(report)) {
    if (!knownPct.has(p) && !knownPct.has(String(Math.round(Number(p))))) {
      flag("warn", "Unverified percentage", `${p}% does not match a recorded score - please check.`);
    }
  }

  // 5. Practice questions: right number, right topics, answers present.
  const questions = draft.practice_questions || [];
  if (questions.length !== expectedQuestions) {
    flag("warn", "Question count", `Asked for ${expectedQuestions} questions, got ${questions.length}.`);
  }
  const weak = (student.weak_topics || []).map((t) => t.toLowerCase());
  questions.forEach((q, i) => {
    const topic = (q.topic || "").toLowerCase();
    if (!weak.some((w) => topic.includes(w) || w.includes(topic))) {
      flag("warn", "Off-target question", `Q${i + 1} topic '${q.topic}' is not a recorded weak topic.`);
    }
    if (!(q.answer || "").trim()) flag("block", "Missing answer", `Q${i + 1} has no answer for the tutor to check.`);
  });

  // 6. Length and completeness.
  const words = ((draft.report || {}).summary || "").split(/\s+/).filter(Boolean).length;
  if (words > MAX_SUMMARY_WORDS) flag("warn", "Too long", `Summary is ${words} words (limit ${MAX_SUMMARY_WORDS}).`);
  for (const item of draft.missing_information || []) flag("warn", "AI needs more information", item);

  return flags;
}

export const canApprove = (flags) => !flags.some((f) => f.severity === "block");
