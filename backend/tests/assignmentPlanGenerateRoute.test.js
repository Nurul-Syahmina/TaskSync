const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const db = require("../src/config/db");
const authenticate = require("../src/middleware/auth");
const errorHandler = require("../src/middleware/errorHandler");
const assignmentRoutes = require("../src/routes/assignments");
const planService = require("../src/services/planService");
const { GeminiServiceError } = require("../src/services/geminiService");
const { PlanValidationError } = require("../src/services/planService");

const JWT_TEST_SECRET = "route-test-secret-that-is-at-least-32-characters";
const validPlan = {
  deadline: null,
  requirements: ["Build a small website"],
  gradingCriteria: [],
  parentTasks: [{
    code: "T1",
    title: "Plan the website",
    dependsOn: [],
    subtasks: [{ title: "Review the brief", estHours: 2 }]
  }]
};

async function requestPlan({
  token = true,
  role = "leader",
  stage = "created",
  briefText = "Synthetic assignment brief",
  generateAndSavePlan = async () => ({ plan: validPlan, stage: "plan_generated", parentTasks: 1 })
} = {}) {
  const originalExecute = db.execute;
  const originalGenerateAndSavePlan = planService.generateAndSavePlan;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalConsoleError = console.error;
  const reads = [];
  process.env.JWT_SECRET = JWT_TEST_SECRET;
  console.error = () => {};

  db.execute = async (sql) => {
    reads.push(sql);
    if (sql.includes("FROM users WHERE id = ?")) {
      return [[{ id: 12, name: "Test Leader", email: "leader@example.test" }], []];
    }
    if (sql.includes("FROM assignments a JOIN team_members tm")) {
      return [[{ id: 1, team_id: 2, role, stage, deadline: null, start_date: null }], []];
    }
    if (sql.includes("SELECT brief_text FROM assignments")) {
      return [[{ brief_text: briefText }], []];
    }
    throw new Error(`Unexpected database query: ${sql}`);
  };
  planService.generateAndSavePlan = generateAndSavePlan;

  try {
    const route = assignmentRoutes.stack.find((layer) =>
      layer.route?.path === "/:id/plan/generate" && layer.route.methods.post
    )?.route;
    assert.ok(route, "POST /:id/plan/generate route should exist");
    const handler = route.stack[0].handle;
    const req = { headers: {}, params: { id: "1" }, body: {} };
    if (token) req.headers.authorization = `Bearer ${jwt.sign({ sub: 12 }, JWT_TEST_SECRET)}`;
    const res = {
      statusCode: 200,
      body: undefined,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(value) {
        this.body = value;
        return this;
      }
    };
    let handlerPromise;
    const next = (error) => {
      if (error) errorHandler(error, req, res, () => {});
    };
    await authenticate(req, res, (error) => {
      if (error) return next(error);
      handlerPromise = handler(req, res, next);
    });
    if (handlerPromise) await handlerPromise;
    return {
      status: res.statusCode,
      body: res.body,
      reads
    };
  } finally {
    db.execute = originalExecute;
    planService.generateAndSavePlan = originalGenerateAndSavePlan;
    console.error = originalConsoleError;
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  }
}

test("plan generation endpoint rejects unauthenticated requests", async () => {
  const result = await requestPlan({ token: false });

  assert.equal(result.status, 401);
  assert.deepEqual(result.body, { error: "Authentication required" });
  assert.equal(result.reads.length, 0);
});

test("plan generation endpoint rejects non-leader members", async () => {
  const result = await requestPlan({ role: "member" });

  assert.equal(result.status, 403);
  assert.deepEqual(result.body, { error: "Group leader permission required" });
  assert.ok(!result.reads.some((sql) => sql.includes("SELECT brief_text")));
});

test("plan generation endpoint rejects an invalid assignment stage", async () => {
  let generationCalled = false;
  const result = await requestPlan({
    stage: "plan_approved",
    generateAndSavePlan: async () => { generationCalled = true; }
  });

  assert.equal(result.status, 409);
  assert.match(result.body.error, /cannot be generated at this stage/i);
  assert.ok(!result.reads.some((sql) => sql.includes("SELECT brief_text")));
  assert.equal(generationCalled, false);
});

test("plan generation endpoint rejects missing brief text", async () => {
  let generationCalled = false;
  const result = await requestPlan({
    briefText: "  ",
    generateAndSavePlan: async () => { generationCalled = true; }
  });

  assert.equal(result.status, 400);
  assert.match(result.body.error, /brief text is missing/i);
  assert.equal(generationCalled, false);
});

test("plan generation endpoint returns the generated plan for leader review", async () => {
  let received;
  const result = await requestPlan({
    generateAndSavePlan: async (input) => {
      received = input;
      return { plan: validPlan, stage: "plan_generated", parentTasks: 1 };
    }
  });

  assert.equal(result.status, 201);
  assert.deepEqual(received, {
    assignmentId: 1,
    userId: 12,
    briefText: "Synthetic assignment brief"
  });
  assert.deepEqual(result.body, {
    message: "Plan generated and saved",
    stage: "plan_generated",
    parentTasks: 1,
    plan: validPlan
  });
});

test("plan generation endpoint returns a safe Gemini service error", async () => {
  const result = await requestPlan({
    generateAndSavePlan: async () => {
      throw new GeminiServiceError("Gemini is temporarily unavailable. Please try again shortly.", 503, "GEMINI_UNAVAILABLE");
    }
  });

  assert.equal(result.status, 503);
  assert.deepEqual(result.body, { error: "Gemini is temporarily unavailable. Please try again shortly." });
});

test("plan generation endpoint returns a plan validation error", async () => {
  const result = await requestPlan({
    generateAndSavePlan: async () => {
      throw new PlanValidationError("Generated plan failed TaskSync validation.", 502, "PLAN_INVALID");
    }
  });

  assert.equal(result.status, 502);
  assert.deepEqual(result.body, { error: "Generated plan failed TaskSync validation." });
});
