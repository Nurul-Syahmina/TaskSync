const path = require("node:path");
const dotenv = require("dotenv");

dotenv.config({ path: path.join(__dirname, ".env") });

const { GoogleGenAI, Type } = require("@google/genai");
const { generatePlan } = require("./src/services/geminiService");
const planSchema = require("./src/services/planSchema");
const checkPlanDependencies = require("./src/services/planValidation");

const MODEL = "gemini-3.5-flash-lite";
const REQUEST_TIMEOUT_MS = 45000;

function elapsedMs(startedAt) {
  return Math.round(performance.now() - startedAt);
}

function httpStatusFromResponse(response) {
  return response?.sdkHttpResponse?.responseInternal?.status ?? (response ? 200 : null);
}

function safeError(error) {
  return {
    httpStatus: error?.status || error?.statusCode || null,
    errorCode: error?.code || error?.name || "UNKNOWN_ERROR"
  };
}

async function runTest(label, run) {
  const startedAt = performance.now();

  try {
    const result = await run();
    console.log(label, {
      status: result.status || "SUCCESS",
      httpStatus: result.httpStatus ?? null,
      elapsedMs: elapsedMs(startedAt),
      ...result.details
    });

    if (result.status && result.status !== "SUCCESS") {
      process.exitCode = 1;
    }

    return result;
  } catch (error) {
    process.exitCode = 1;
    console.log(label, {
      status: "FAILED",
      elapsedMs: elapsedMs(startedAt),
      ...safeError(error),
      ...error.diagnosticDetails
    });
    return null;
  }
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.log("Diagnostic stopped: GEMINI_API_KEY is missing from backend/.env.");
    process.exitCode = 1;
    return;
  }

  const googleClient = new GoogleGenAI({ apiKey });
  console.log(`Model: ${MODEL}`);

  await runTest("1. Simple text", async () => {
    const prompt = "Reply with exactly OK.";
    const response = await googleClient.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: {
        maxOutputTokens: 16,
        httpOptions: { timeout: REQUEST_TIMEOUT_MS }
      }
    });

    const replyMatchedExpected = response?.text?.trim() === "OK";
    return {
      status: replyMatchedExpected ? "SUCCESS" : "UNEXPECTED_RESPONSE",
      httpStatus: httpStatusFromResponse(response),
      details: {
        promptChars: prompt.length,
        replyMatchedExpected
      }
    };
  });

  const smallJsonSchema = {
    type: Type.OBJECT,
    properties: {
      ok: { type: Type.BOOLEAN },
      summary: { type: Type.STRING }
    },
    required: ["ok", "summary"]
  };

  await runTest("2. Minimal structured JSON", async () => {
    const prompt = "Return a JSON object with ok=true and summary='ready'.";
    const response = await googleClient.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: smallJsonSchema,
        maxOutputTokens: 64,
        httpOptions: { timeout: REQUEST_TIMEOUT_MS }
      }
    });

    const responseText =
      typeof response?.text === "string" ? response.text.trim() : "";
    let parsed;
    try {
      parsed = JSON.parse(responseText);
    } catch {}

    const validShape =
      parsed !== null &&
      typeof parsed === "object" &&
      typeof parsed.ok === "boolean" &&
      typeof parsed.summary === "string";

    return {
      status: validShape ? "SUCCESS" : "VALIDATION_FAILED",
      httpStatus: httpStatusFromResponse(response),
      details: {
        promptChars: prompt.length,
        responseSchemaChars: JSON.stringify(smallJsonSchema).length,
        validJson: parsed !== undefined,
        validShape
      }
    };
  });

  const syntheticBrief = [
    "Synthetic assignment for diagnostic testing only.",
    "Prepare a small website proposal by 2030-05-15.",
    "Requirements: identify target users and describe a basic page design.",
    "Grading: requirements analysis is worth 40%; design is worth 60%."
  ].join(" ");

  let taskSyncRequest;
  let taskSyncAttempts = 0;
  let taskSyncProviderHttpStatus = null;

  const taskSyncClient = {
    models: {
      generateContent: async (request) => {
        taskSyncAttempts += 1;
        taskSyncRequest = request;

        try {
          const response = await googleClient.models.generateContent(request);
          taskSyncProviderHttpStatus = httpStatusFromResponse(response);
          return response;
        } catch (error) {
          taskSyncProviderHttpStatus =
            error?.status || error?.statusCode || null;
          throw error;
        }
      }
    }
  };

  await runTest("3. Synthetic TaskSync plan", async () => {
    try {
      const plan = await generatePlan(syntheticBrief, {
        apiKey,
        model: MODEL,
        client: taskSyncClient
      });

      const zodResult = planSchema.safeParse(plan);
      const dependencyError = zodResult.success
        ? checkPlanDependencies(zodResult.data.parentTasks)
        : null;
      const valid = zodResult.success && !dependencyError;

      return {
        status: valid ? "SUCCESS" : "VALIDATION_FAILED",
        httpStatus: taskSyncProviderHttpStatus,
        details: {
          attempts: taskSyncAttempts,
          promptChars: taskSyncRequest?.contents?.length ?? null,
          responseSchemaChars: taskSyncRequest?.config?.responseSchema
            ? JSON.stringify(taskSyncRequest.config.responseSchema).length
            : null,
          responseMimeType:
            taskSyncRequest?.config?.responseMimeType ?? null,
          zodValidation: zodResult.success
            ? { valid: true }
            : {
                valid: false,
                issues: zodResult.error.issues.map(
                  ({ path: issuePath, message }) => ({
                    path: issuePath,
                    message
                  })
                )
              },
          dependencyValidation: zodResult.success
            ? { valid: !dependencyError, error: dependencyError }
            : { skipped: true }
        }
      };
    } catch (error) {
      error.diagnosticDetails = {
        attempts: taskSyncAttempts,
        promptChars: taskSyncRequest?.contents?.length ?? null,
        responseSchemaChars: taskSyncRequest?.config?.responseSchema
          ? JSON.stringify(taskSyncRequest.config.responseSchema).length
          : null,
        responseMimeType:
          taskSyncRequest?.config?.responseMimeType ?? null,
        providerHttpStatus: taskSyncProviderHttpStatus
      };
      throw error;
    }
  });
}

main().catch((error) => {
  console.log("Diagnostic failed:", safeError(error));
  process.exitCode = 1;
});