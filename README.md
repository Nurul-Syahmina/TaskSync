# Member D: Feature 1 AI integration

This is a backend-side starter module for Gemini. It accepts text extracted from a PDF and returns structured assignment requirements, rubric criteria, a deadline when stated, and a task/subtask plan. It uses Gemini's `generateContent` REST endpoint with JSON output constrained by a schema. The browser should never receive the Gemini API key.

## Handoff assumptions to confirm with Member B

- Their PDF upload route extracts readable text before calling this module.
- The backend runs Node.js 18 or newer (for built-in `fetch`).
- The backend has a Gemini API key and chooses a model available to the team's Google AI Studio project.
- The backend stores the returned JSON plan; Member C can map its fields to the final tables.

## Integration sketch

```js
const { analyzeAssignment } = require("./member-d/assignment-analyzer");

const plan = await analyzeAssignment({
  text: extractedPdfText,
  apiKey: process.env.GEMINI_API_KEY,
  model: process.env.GEMINI_MODEL,
  endpoint: process.env.GEMINI_API_URL // optional; defaults to Gemini generateContent
});
```

Set `GEMINI_API_KEY`, `GEMINI_MODEL`, and optionally `GEMINI_API_URL` in the backend's local environment file. Keep that file out of Git and never paste keys into source code or commit history. Gemini uses the `x-goog-api-key` header and supports JSON output with a response schema.

## Step-by-step for your branch

1. Open the actual TaskSync project folder in VS Code. Confirm the branch your team wants you to use (the screenshot currently shows `feature/backend`).
2. Check `git status` before editing.
3. Copy this `member-d` folder into the project root (or place the JS module under the backend folder if Member B agrees on the path).
4. Send Member B the JSON fields and integration sketch above. Agree on the endpoint, extracted-text shape, module path, and Gemini model.
5. Ask Member C to confirm how they want task IDs, estimated hours, dependencies, requirements, and rubric criteria represented in MySQL.
6. Run a few assignment briefs through the backend after the provider is configured. Check that missing deadlines stay null, rubric weights are retained when present, estimates are positive, and dependencies point to existing IDs.
7. Commit only the Member D files after reviewing the staged file list. Push to the existing feature branch and open a PR if your team uses PRs.

