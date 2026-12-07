const { z } = require("zod");

// This is the shared contract for plans from either the manual endpoint or Gemini.
const planSchema = z.object({
  deadline: z.string().date().nullable().optional(),
  requirements: z.array(z.string().max(1000)).max(50).default([]),
  gradingCriteria: z.array(z.object({
    name: z.string().max(200),
    weight: z.number().min(0).max(100).optional()
  })).max(30).default([]),
  parentTasks: z.array(z.object({
    code: z.string().regex(/^T\d{1,3}$/),
    title: z.string().trim().min(2).max(180),
    dependsOn: z.array(z.string()).default([]),
    subtasks: z.array(z.object({
      title: z.string().trim().min(2).max(180),
      estHours: z.number().positive().max(500)
    })).min(1).max(20)
  })).min(1).max(20)
});

module.exports = planSchema;
