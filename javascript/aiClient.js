// Generative AI layer for TutorNote AI (JavaScript version).
//
// Sends a tutor's rough lesson notes to Claude and gets back a structured draft:
// a parent progress report plus targeted practice questions.
//
// Design rules (same as the Python version):
// * The AI only DRAFTS. Nothing reaches a parent until a tutor approves it.
// * Student names are replaced with [STUDENT] (and other students' names with
//   "another student") before anything is sent. The name is restored locally.
// * The model is told to answer through a fixed JSON schema (a "tool"). The app
//   checks the reply has the required fields and asks once more if it does not.
// * With no ANTHROPIC_API_KEY the app runs in DEMO MODE using stored sample output.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(DIR, "data");

export const MODEL = process.env.TUTORNOTE_MODEL || "claude-sonnet-5-5";
export const PLACEHOLDER = "[STUDENT]";

export const SYSTEM_PROMPT = `You are an assistant for tutors at a small Singapore tuition centre.
You turn a tutor's rough lesson notes into (1) a short progress report for a parent
and (2) practice questions for the student.

Rules:
- Refer to the student only as [STUDENT]. Never invent a name.
- Use ONLY facts found in the tutor notes or the student record. Do not invent
  scores, dates, behaviours or achievements.
- Tone: warm, honest, specific and professional. No labels such as "lazy" or "weak student".
- Practice questions must target the student's weak topics and suit their level
  (Singapore MOE syllabus). Give the correct final answer and a short worked solution.
- If the notes are too vague to write a fair report, say so in \`missing_information\`
  instead of guessing.
Always reply by calling the \`submit_draft\` tool - never reply with plain text.`;

export const DRAFT_TOOL = {
  name: "submit_draft",
  description: "Submit the draft parent report and practice questions.",
  input_schema: {
    type: "object",
    properties: {
      report: {
        type: "object",
        properties: {
          summary: { type: "string", description: "2-3 sentence overview for the parent." },
          strengths: { type: "array", items: { type: "string" } },
          areas_to_improve: { type: "array", items: { type: "string" } },
          next_steps: { type: "array", items: { type: "string" } },
        },
        required: ["summary", "strengths", "areas_to_improve", "next_steps"],
      },
      practice_questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            topic: { type: "string" },
            difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
            question: { type: "string" },
            answer: { type: "string" },
            worked_solution: { type: "string" },
          },
          required: ["topic", "difficulty", "question", "answer", "worked_solution"],
        },
      },
      missing_information: {
        type: "array",
        items: { type: "string" },
        description: "Anything the tutor should add before the report is fair. Empty if none.",
      },
    },
    required: ["report", "practice_questions", "missing_information"],
  },
};

const REQUIRED_KEYS = ["report", "practice_questions", "missing_information"];

export function isLive() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function pseudonymise(text, firstName) {
  if (!firstName) return text;
  return text.replace(new RegExp(escapeRe(firstName), "gi"), PLACEHOLDER);
}

export function removeOtherNames(text, otherNames = []) {
  for (const name of otherNames) {
    text = text.replace(new RegExp(`\\b${escapeRe(name)}\\b`, "gi"), "another student");
  }
  return text;
}

export function restoreName(obj, firstName) {
  if (typeof obj === "string") return obj.split(PLACEHOLDER).join(firstName);
  if (Array.isArray(obj)) return obj.map((x) => restoreName(x, firstName));
  if (obj && typeof obj === "object") {
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, restoreName(v, firstName)]));
  }
  return obj;
}

/** What is actually sent to the model: no names, no parent details. */
export function buildUserMessage(student, notes, numQuestions, otherNames = []) {
  const safeRecord = {
    level: student.level,
    subject: student.subject,
    weak_topics: student.weak_topics,
    strong_topics: student.strong_topics,
    recent_scores: student.recent_scores,
  };
  const cleanNotes = pseudonymise(removeOtherNames(notes, otherNames), student.first_name);
  return (
    `Student record (anonymised):\n${JSON.stringify(safeRecord, null, 2)}\n\n` +
    `Tutor's lesson notes:\n${cleanNotes}\n\n` +
    `Write the parent report and exactly ${numQuestions} practice questions.`
  );
}

const hasRequired = (d) => d && typeof d === "object" && REQUIRED_KEYS.every((k) => k in d);

/** Draft from a submit_draft tool call, or JSON in a text reply. null if not valid. */
export function extractDraft(content) {
  for (const block of content) {
    if (block.type === "tool_use" && block.name === "submit_draft" && hasRequired(block.input)) return block.input;
  }
  for (const block of content) {
    if (block.type !== "text") continue;
    const start = block.text.indexOf("{");
    const end = block.text.lastIndexOf("}");
    if (start === -1 || end <= start) continue;
    try {
      const data = JSON.parse(block.text.slice(start, end + 1));
      if (hasRequired(data)) return data;
    } catch { /* not JSON */ }
  }
  return null;
}

function demoResponse(student) {
  const demo = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "demo_responses.json"), "utf8"));
  return demo[student.id] || demo.S001;
}

/** Returns { draft, sent_to_ai, mode: "live" | "demo", model }. */
export async function generateDraft(student, notes, numQuestions = 3, otherNames = [], client = null) {
  const userMessage = buildUserMessage(student, notes, numQuestions, otherNames);
  let draft;
  let mode;

  if (!isLive() && !client) {
    draft = demoResponse(student);
    mode = "demo";
  } else {
    if (!client) {
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      client = new Anthropic();
    }
    let messages = [{ role: "user", content: userMessage }];
    draft = null;
    for (let attempt = 0; attempt < 2 && !draft; attempt++) {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 4000,
        system: SYSTEM_PROMPT,
        tools: [DRAFT_TOOL],
        messages,
      });
      draft = extractDraft(response.content);
      if (!draft) {
        messages = [...messages,
          { role: "assistant", content: response.content },
          { role: "user", content: "Please reply only by calling the submit_draft tool." }];
      }
    }
    if (!draft) throw new Error("The AI did not return a draft in the expected format. Please try again.");
    mode = "live";
  }

  return {
    draft: restoreName(draft, student.first_name),
    sent_to_ai: userMessage,
    mode,
    model: mode === "live" ? MODEL : "demo (no API call)",
  };
}
