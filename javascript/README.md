# TutorNote AI - JavaScript version

The same prototype as the Python version in the main folder, rebuilt in
**JavaScript (Node.js + Express)** with a plain HTML/JavaScript browser page.
It has the same features: AI drafting with Claude Sonnet 5.5, name removal,
automatic checks, tutor approval, and the parent and owner views.

```
browser (public/)  ──►  server.js  ──►  aiClient.js  ──►  Claude API
                              │
                              ├──►  guardrails.js  (automatic checks)
                              └──►  storage.js     (reports + audit log)
```

The browser never sees the API key. Only `server.js` talks to Claude, and it
re-checks every approval itself, so the rules cannot be skipped from the browser.

## Run it

Install **Node.js 20.12 or later** from <https://nodejs.org> (the LTS version), then
open a terminal in this `javascript` folder:

```bash
npm install
npm start          # opens on http://localhost:3000
```

**API key:** the server reads `ANTHROPIC_API_KEY` from `javascript/.env`. If that
file doesn't exist, it uses the Python version's `.env` one folder up, so one key
file works for both versions. With no key, the app runs in **DEMO MODE**.

## Tests

| Command | What it does | Needs key? |
|---|---|---|
| `npm test` | 13 unit tests: safety checks, name removal, and the retry logic (using a stand-in AI) | No |
| `npm run evaluate` | Sends the 7 cases in `../tests/eval_cases.json` to the live model | Yes |

## Files

| File | Purpose |
|---|---|
| `server.js` | Express web server and API routes |
| `aiClient.js` | Generative AI layer: prompt, JSON schema (tool), name removal, demo mode |
| `guardrails.js` | Deterministic checks (block / warn) |
| `storage.js` | JSON-file storage and audit log |
| `public/` | Browser page: `index.html`, `app.js`, `style.css` |
| `tests/guardrails.test.js` | Unit tests (Node's built-in test runner) |
| `evaluate.js` | Live-AI experiment runner |
