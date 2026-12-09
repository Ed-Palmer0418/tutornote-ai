// TutorNote AI - browser side. Talks only to our own server (/api/...),
// never directly to the AI, so the API key stays on the server.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lines = (arr) => (arr || []).join("\n");
const unlines = (text) => text.split("\n").map((x) => x.replace(/^[\s\-•]+/, "").trim()).filter(Boolean);

async function api(url, body) {
  const res = await fetch(url, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

let students = [];
let current = null; // { student, notes, result, flags }

// ---------------------------------------------------------------- setup
async function init() {
  const status = await api("/api/status");
  const mode = $("mode");
  if (status.live) {
    mode.className = "mode live";
    mode.innerHTML = `Live Generative AI<br><br>Model: ${esc(status.model)}`;
  } else {
    mode.className = "mode demo";
    mode.innerHTML = "DEMO MODE - no API key set.<br><br>AI output is a stored sample, not a live call. Add ANTHROPIC_API_KEY to use Claude.";
  }
  students = await api("/api/students");
  for (const sel of [$("t-student"), $("p-student")]) {
    sel.innerHTML = students.map((s) => `<option value="${s.id}">${esc(s.first_name)} - ${esc(s.level)} ${esc(s.subject)}</option>`).join("");
  }
  document.querySelectorAll("input[name=role]").forEach((r) => r.addEventListener("change", showView));
  $("t-student").addEventListener("change", resetTutor);
  $("t-notes").addEventListener("input", () => { $("t-generate").disabled = !$("t-notes").value.trim(); });
  $("t-nq").addEventListener("input", () => { $("t-nq-val").textContent = $("t-nq").value; });
  $("t-generate").addEventListener("click", generate);
  $("t-approve").addEventListener("click", () => decide("approved"));
  $("t-reject").addEventListener("click", () => decide("rejected"));
  ["t-ok1", "t-ok2"].forEach((id) => $(id).addEventListener("change", updateApprove));
  ["t-summary", "t-strengths", "t-improve", "t-next"].forEach((id) => $(id).addEventListener("input", debounceCheck));
  $("p-student").addEventListener("change", renderParent);
  $("o-reset").addEventListener("click", async () => { await api("/api/reset", {}); renderOwner(); });
  resetTutor();
}

function showView() {
  const role = document.querySelector("input[name=role]:checked").value;
  for (const v of ["tutor", "parent", "owner"]) $(`view-${v}`).classList.toggle("hidden", v !== role);
  if (role === "parent") renderParent();
  if (role === "owner") renderOwner();
}

// ---------------------------------------------------------------- tutor
function resetTutor() {
  const s = students.find((x) => x.id === $("t-student").value);
  $("t-record").innerHTML = `<b>Student record</b><p>Weak topics: ${esc(s.weak_topics.join(", "))}</p>
    <p>Strong topics: ${esc(s.strong_topics.join(", "))}</p>` +
    s.recent_scores.map((r) => `<p>${esc(r.assessment)}: ${r.score}/${r.out_of}</p>`).join("");
  current = null;
  $("t-draft").classList.add("hidden");
  $("t-result").innerHTML = "";
}

async function generate() {
  const student = students.find((x) => x.id === $("t-student").value);
  const notes = $("t-notes").value;
  $("t-generate").disabled = true;
  $("t-spinner").classList.remove("hidden");
  try {
    const { result, flags } = await api("/api/draft", { studentId: student.id, notes, numQuestions: Number($("t-nq").value) });
    current = { student, notes, result, flags };
    renderDraft();
  } catch (err) {
    alertBox("t-result", "block", `AI request failed: ${err.message}`);
  } finally {
    $("t-generate").disabled = false;
    $("t-spinner").classList.add("hidden");
  }
}

function alertBox(target, kind, html) { $(target).innerHTML = `<div class="box ${kind}">${html}</div>`; }

function renderDraft() {
  const { result, flags } = current;
  $("t-draft").classList.remove("hidden");
  $("t-result").innerHTML = "";
  $("t-modebox").innerHTML = result.mode === "demo"
    ? `<div class="box warn">Demo mode: this draft is a stored sample, not a live AI response.</div>`
    : `<div class="box ok">Generated live by ${esc(result.model)}.</div>`;
  $("t-sent").textContent = result.sent_to_ai;
  $("t-flags").innerHTML = flags.length
    ? flags.map((f) => `<div class="box ${f.severity === "block" ? "block" : "warn"}"><b>${f.severity.toUpperCase()} - ${esc(f.rule)}:</b> ${esc(f.detail)}</div>`).join("")
    : `<div class="box ok">No problems found by the automatic checks. Please still read everything.</div>`;

  const r = result.draft.report;
  $("t-summary").value = r.summary;
  $("t-strengths").value = lines(r.strengths);
  $("t-improve").value = lines(r.areas_to_improve);
  $("t-next").value = lines(r.next_steps);

  $("t-questions").innerHTML = result.draft.practice_questions.map((q, i) => `
    <details class="question" ${i === 0 ? "open" : ""}>
      <summary>Q${i + 1}. [${esc(q.topic)} - ${esc(q.difficulty)}] ${esc(q.question.slice(0, 70))}</summary>
      <label class="field">Question<textarea data-q="${i}" data-k="question" rows="3">${esc(q.question)}</textarea></label>
      <label class="field">Answer<input type="text" data-q="${i}" data-k="answer" value="${esc(q.answer)}"></label>
      <label class="field">Worked solution<textarea data-q="${i}" data-k="worked_solution" rows="3">${esc(q.worked_solution)}</textarea></label>
      <label><input type="checkbox" data-keep="${i}" checked> Include this question</label>
    </details>`).join("");
  $("t-questions").querySelectorAll("textarea, input").forEach((e) => e.addEventListener("input", debounceCheck));
  $("t-questions").querySelectorAll("input[type=checkbox]").forEach((e) => e.addEventListener("change", debounceCheck));
  $("t-ok1").checked = false;
  $("t-ok2").checked = false;
  recheck();
}

function finalVersion() {
  const report = { summary: $("t-summary").value, strengths: unlines($("t-strengths").value),
    areas_to_improve: unlines($("t-improve").value), next_steps: unlines($("t-next").value) };
  const questions = [];
  current.result.draft.practice_questions.forEach((q, i) => {
    if (!document.querySelector(`[data-keep="${i}"]`).checked) return;
    const get = (k) => document.querySelector(`[data-q="${i}"][data-k="${k}"]`).value;
    questions.push({ ...q, question: get("question"), answer: get("answer"), worked_solution: get("worked_solution") });
  });
  return { report, questions };
}

let timer = null;
function debounceCheck() { clearTimeout(timer); timer = setTimeout(recheck, 300); }

// Re-run the checks on the tutor's edited version (on the server).
async function recheck() {
  if (!current) return;
  const { report, questions } = finalVersion();
  const { flags } = await api("/api/check", { studentId: current.student.id, notes: current.notes,
    draft: { report, practice_questions: questions, missing_information: [] } });
  current.blocking = flags.filter((f) => f.severity === "block");
  $("t-blocking").innerHTML = current.blocking.length
    ? `<div class="box block">${current.blocking.length} blocking issue(s) remain in your edited version - fix them to approve:<ul>` +
      current.blocking.map((f) => `<li><b>${esc(f.rule)}:</b> ${esc(f.detail)}</li>`).join("") + "</ul></div>"
    : "";
  updateApprove();
}

function updateApprove() {
  $("t-approve").disabled = !($("t-ok1").checked && $("t-ok2").checked) || (current?.blocking?.length ?? 1) > 0;
}

async function decide(status) {
  const { report, questions } = finalVersion();
  try {
    const out = await api("/api/decision", {
      studentId: current.student.id, status, aiResult: current.result, finalReport: report,
      finalQuestions: questions, flags: current.flags, notes: current.notes,
      confirmations: { accurate: $("t-ok1").checked, answersChecked: $("t-ok2").checked },
    });
    alertBox("t-result", status === "approved" ? "ok" : "info", status === "approved"
      ? `Report ${out.id} approved. ${esc(out.parent)} can now see it in the Parent view.`
      : `Draft ${out.id} rejected and logged. Nothing was sent to the parent.`);
  } catch (err) {
    alertBox("t-result", "block", esc(err.message));
  }
}

// ---------------------------------------------------------------- parent
async function renderParent() {
  const student = students.find((x) => x.id === $("p-student").value);
  const reports = await api(`/api/reports/${student.id}`);
  if (!reports.length) { $("p-reports").innerHTML = `<div class="box info">No approved reports yet.</div>`; return; }
  const list = (arr) => `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  $("p-reports").innerHTML = reports.slice().reverse().map((r) => `
    <div class="card">
      <h3 style="margin-top:0">Progress report - ${esc(r.created.slice(0, 10))}</h3>
      <p class="caption">Approved by ${esc(r.tutor)} · ${esc(student.level)} ${esc(student.subject)}</p>
      <p>${esc(r.final_report.summary)}</p>
      <div class="cols3">
        <div><b>Strengths</b>${list(r.final_report.strengths)}</div>
        <div><b>Working on</b>${list(r.final_report.areas_to_improve)}</div>
        <div><b>Next steps</b>${list(r.final_report.next_steps)}</div>
      </div>
      <b>Practice at home</b>
      <ol>${r.final_questions.map((q) => `<li>${esc(q.question)}</li>`).join("")}</ol>
      <details><summary>Show answers</summary>
        <ol>${r.final_questions.map((q) => `<li><b>${esc(q.answer)}</b> - ${esc(q.worked_solution)}</li>`).join("")}</ol>
      </details>
      <p class="caption">Report drafted with AI assistance and reviewed by your child's tutor.</p>
    </div>`).join("");
}

// ---------------------------------------------------------------- owner
function table(headers, rows) {
  if (!rows.length) return "<p>None yet.</p>";
  return `<table><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>` +
    rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("") + "</table>";
}

async function renderOwner() {
  const { reports, audit } = await api("/api/dashboard");
  const approved = reports.filter((r) => r.status === "approved").length;
  const avg = reports.length ? Math.round(reports.reduce((a, r) => a + r.edit_pct, 0) / reports.length) : 0;
  $("o-metrics").innerHTML = [["Drafts reviewed", reports.length], ["Approved", approved],
    ["Rejected", reports.length - approved], ["Avg. tutor edit", `${avg}%`]]
    .map(([k, v]) => `<div class="metric"><span>${k}</span><b>${v}</b></div>`).join("");
  const counts = {};
  reports.forEach((r) => r.flags.forEach((f) => { counts[f.rule] = (counts[f.rule] || 0) + 1; }));
  $("o-flags").innerHTML = table(["Check", "Times raised"], Object.entries(counts).sort((a, b) => b[1] - a[1]));
  $("o-reports").innerHTML = table(["ID", "Student", "Tutor", "Status", "Flags", "Edited %", "AI mode", "Created"],
    reports.map((r) => [r.id, r.student_name, r.tutor, r.status, r.flags.length, r.edit_pct, r.mode, r.created]));
  $("o-audit").innerHTML = table(["Time", "Actor", "Action", "Detail"],
    audit.slice().reverse().map((a) => [a.time, a.actor, a.action, a.detail]));
}

init();
