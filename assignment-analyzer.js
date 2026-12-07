const SYSTEM_PROMPT = `You analyze university assignment briefs for TaskSync.
Use only evidence in the supplied brief. Never invent requirements, rubric criteria, deadlines, or dependencies. If information is absent or unclear, use null/empty arrays and explain the uncertainty in notes. Break the work into useful parent tasks, each with one level of actionable subtasks. Estimate effort in person-hours; estimates are planning suggestions, not facts. Keep task and subtask IDs unique. Dependencies must refer to task or subtask IDs that exist in this response. Return only JSON matching the supplied schema.`;

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["assignment_title", "submission_deadline", "requirements", "grading_criteria", "tasks", "notes"],
  properties: {
    assignment_title: { type: ["string", "null"] },
    submission_deadline: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["date", "evidence"],
      properties: {
        date: { type: "string", description: "ISO date YYYY-MM-DD when identifiable" },
        evidence: { type: "string", description: "Brief wording supporting the date" }
      }
    },
    requirements: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["id", "description", "evidence"],
        properties: {
          id: { type: "string" }, description: { type: "string" }, evidence: { type: "string" }
        }
      }
    },
    grading_criteria: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["id", "description", "weight_percent", "evidence"],
        properties: {
          id: { type: "string" }, description: { type: "string" },
          weight_percent: { type: ["number", "null"] }, evidence: { type: "string" }
        }
      }
    },
    tasks: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["id", "title", "description", "subtasks"],
        properties: {
          id: { type: "string" }, title: { type: "string" }, description: { type: "string" },
          subtasks: {
            type: "array",
            items: {
              type: "object", additionalProperties: false,
              required: ["id", "title", "estimated_hours", "depends_on", "requirement_ids", "grading_criteria_ids"],
              properties: {
                id: { type: "string" }, title: { type: "string" },
                estimated_hours: { type: "number", description: "Positive person-hours" },
                depends_on: { type: "array", items: { type: "string" } },
                requirement_ids: { type: "array", items: { type: "string" } },
                grading_criteria_ids: { type: "array", items: { type: "string" } }
              }
            }
          }
        }
      }
    },
    notes: { type: "array", items: { type: "string" } }
  }
};

/**
 * Analyze extracted PDF text using Gemini's generateContent REST endpoint.
 * The backend should extract text from the PDF and call this function; never send
 * API keys to the browser. Configure model/endpoint/key in the backend environment.
 */
async function analyzeAssignment({ text, apiKey, model, endpoint }) {
  if (typeof text !== "string" || text.trim().length < 40) {
    throw new Error("Assignment text is empty or too short to analyze.");
  }
  if (!apiKey || !model) throw new Error("AI provider credentials and model are required.");

  const url = endpoint ?? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: `Analyze this assignment brief:\n\n${text}` }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseJsonSchema: PLAN_SCHEMA
      }
    })
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`AI provider returned HTTP ${response.status}: ${detail.slice(0, 500)}`);
  }

  const payload = await response.json();
  const content = payload.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("");
  if (!content) throw new Error("AI provider returned no plan content.");
  const plan = JSON.parse(content);
  validatePlan(plan);
  return plan;
}

function validatePlan(plan) {
  if (!plan || !Array.isArray(plan.tasks) || !Array.isArray(plan.requirements) || !Array.isArray(plan.grading_criteria)) {
    throw new Error("AI response is missing required plan sections.");
  }
  const ids = new Set();
  for (const task of plan.tasks) {
    if (!task.id || ids.has(task.id)) throw new Error("Task IDs must be present and unique.");
    ids.add(task.id);
    for (const subtask of task.subtasks ?? []) {
      if (!subtask.id || ids.has(subtask.id)) throw new Error("Subtask IDs must be present and unique.");
      if (!(subtask.estimated_hours > 0)) throw new Error(`Invalid hour estimate for ${subtask.id}.`);
      ids.add(subtask.id);
    }
  }
  for (const task of plan.tasks) for (const subtask of task.subtasks ?? []) {
    for (const dependency of subtask.depends_on ?? []) {
      if (!ids.has(dependency)) throw new Error(`Unknown dependency ID: ${dependency}.`);
    }
  }
}

module.exports = { analyzeAssignment, validatePlan, SYSTEM_PROMPT, PLAN_SCHEMA };
