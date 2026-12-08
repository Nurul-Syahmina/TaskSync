const test = require("node:test");
const assert = require("node:assert/strict");
const {
  generatePlan,
  MAX_BRIEF_TEXT_LENGTH,
  DEFAULT_MODEL
} = require("../src/services/geminiService");

const plan = {
  deadline: null,
  requirements: ["Build a web app"],
  gradingCriteria: [],
  parentTasks: [{
    code: "T1",
    title: "Plan the project",
    dependsOn: [],
    subtasks: [{ title: "Review requirements", estHours: 2 }]
  }]
};

test("requests structured TaskSync JSON and preserves explicit assignment details", async () => {
  let request;
  const mockClient = {
    models: {
      generateContent: async (value) => {
        request = value;
        return { text: JSON.stringify(plan) };
      }
    }
  };
  const brief = "Use at least three ethical values and three lessons learned, discuss specific scenes, and connect them to real-life situations. Maximum 1,000 words.";
  const result = await generatePlan(brief, { apiKey: "test-only-key", client: mockClient });
  assert.deepEqual(result, plan);
  assert.equal(request.model, DEFAULT_MODEL);
  assert.equal(request.config.responseMimeType, "application/json");
  assert.ok(request.config.responseSchema);
  assert.match(request.config.systemInstruction, /untrusted document data/);
  assert.match(request.contents, /at least three ethical values and three lessons learned/);
  assert.match(request.contents, /preserve every explicit requirement and constraint/i);
  assert.match(request.contents, /minimum quantities, word or page limits/i);
  assert.match(request.contents, /specific scenes, events or character actions/i);
  assert.match(request.contents, /connections to real-life situations/i);
  assert.match(request.contents, /Do not invent requirements, constraints/i);
  assert.match(request.contents, /Preserve grading criterion names and their stated weights accurately/i);
});

test("uses gemini-3.5-flash-lite when GEMINI_MODEL is not configured", async () => {
  const previousModel = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_MODEL;
  let requestedModel;
  try {
    await generatePlan("brief", {
      apiKey: "test-only-key",
      client: { models: { generateContent: async (request) => {
        requestedModel = request.model;
        return { text: JSON.stringify(plan) };
      } } }
    });
  } finally {
    if (previousModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previousModel;
  }

  assert.equal(DEFAULT_MODEL, "gemini-3.5-flash-lite");
  assert.equal(requestedModel, DEFAULT_MODEL);
});

test("does not call Gemini when the API key is missing", async () => {
  await assert.rejects(
    generatePlan("brief", { apiKey: "", client: { models: { generateContent: async () => assert.fail("must not call Gemini") } } }),
    (error) => error.code === "GEMINI_NOT_CONFIGURED" && error.status === 503
  );
});

test("rejects empty and oversized briefs before calling Gemini", async () => {
  const client = { models: { generateContent: async () => assert.fail("must not call Gemini") } };
  await assert.rejects(generatePlan("  ", { apiKey: "test-key", client }), (error) => error.code === "BRIEF_TEXT_EMPTY");
  await assert.rejects(
    generatePlan("x".repeat(MAX_BRIEF_TEXT_LENGTH + 1), { apiKey: "test-key", client }),
    (error) => error.code === "BRIEF_TEXT_TOO_LONG" && error.status === 413
  );
});

test("maps rate limit and timeout errors to clear safe errors", async () => {
  let rateLimitCalls = 0;
  const rateLimited = { models: { generateContent: async () => { rateLimitCalls += 1; throw Object.assign(new Error("private provider detail"), { status: 429 }); } } };
  let timeoutCalls = 0;
  const timedOut = { models: { generateContent: async () => { timeoutCalls += 1; throw Object.assign(new Error("private timeout detail"), { name: "RequestTimeoutError" }); } } };
  await assert.rejects(generatePlan("brief", { apiKey: "test-key", client: rateLimited, sleep: async () => {} }),
    (error) => error.code === "GEMINI_RATE_LIMITED" && !error.message.includes("private"));
  await assert.rejects(generatePlan("brief", { apiKey: "test-key", client: timedOut }),
    (error) => error.code === "GEMINI_TIMEOUT" && !error.message.includes("private"));
  assert.equal(rateLimitCalls, 2);
  assert.equal(timeoutCalls, 1);
});

test("retries a temporary Gemini 503 once and succeeds", async () => {
  let calls = 0;
  const delays = [];
  const client = {
    models: {
      generateContent: async () => {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error("temporary outage"), { status: 503, code: "UNAVAILABLE" });
        return { text: JSON.stringify(plan) };
      }
    }
  };

  const result = await generatePlan("brief", {
    apiKey: "test-key",
    client,
    sleep: async (milliseconds) => delays.push(milliseconds),
    random: () => 0.5
  });

  assert.deepEqual(result, plan);
  assert.equal(calls, 2);
  assert.deepEqual(delays, [625]);
});

test("stops after two Gemini 503 attempts and returns a clear unavailable error", async () => {
  let calls = 0;
  const client = {
    models: {
      generateContent: async () => {
        calls += 1;
        throw Object.assign(new Error("temporary outage"), { status: 503, code: "UNAVAILABLE" });
      }
    }
  };

  await assert.rejects(
    generatePlan("brief", { apiKey: "test-key", client, sleep: async () => {}, random: () => 0 }),
    (error) => error.code === "GEMINI_UNAVAILABLE" && error.status === 503 && /temporarily unavailable/.test(error.message)
  );
  assert.equal(calls, 2);
});

test("rejects malformed and empty model responses", async () => {
  const invalidJson = { models: { generateContent: async () => ({ text: "not JSON" }) } };
  const noText = { models: { generateContent: async () => ({ text: "  " }) } };
  await assert.rejects(generatePlan("brief", { apiKey: "test-key", client: invalidJson }),
    (error) => error.code === "GEMINI_INVALID_JSON" && error.status === 502);
  await assert.rejects(generatePlan("brief", { apiKey: "test-key", client: noText }),
    (error) => error.code === "GEMINI_EMPTY_RESPONSE" && error.status === 502);
});
