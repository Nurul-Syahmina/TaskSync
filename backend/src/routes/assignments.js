const router = require("express").Router();
const { z } = require("zod");
const db = require("../config/db");
const asyncHandler = require("../utils/asyncHandler");
const validate = require("../middleware/validation");
const teamAccess = require("../middleware/teamAccess");
const { getAssignmentAccess } = require("../utils/access");
const planSchema = require("../services/planSchema");
const planService = require("../services/planService");
const uploadPdf = require("../middleware/uploadPdf");
const { validatePdf, safeOriginalName, saveAssignmentPdf } = require("../services/pdfUpload");
const { extractPdfText } = require("../services/pdfText");
const toDeadline = require("../utils/deadline");

// Accepts a date-only value (end of day in Malaysia) or a full ISO date-time.
const dateInput = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date");

router.get("/team/:teamId", teamAccess(), asyncHandler(async (req, res) => {
  const [rows] = await db.execute(`
    SELECT a.*,
      (SELECT COUNT(*) FROM tasks t WHERE t.assignment_id=a.id) AS task_count,
      (SELECT COUNT(*) FROM tasks t WHERE t.assignment_id=a.id AND t.status='done') AS completed_tasks
    FROM assignments a WHERE a.team_id=? ORDER BY a.deadline
  `, [req.params.teamId]);
  res.json({ assignments: rows });
}));

router.post("/", validate(z.object({ body: z.object({
  teamId: z.number().int().positive(),
  title: z.string().trim().min(2).max(180),
  pdfName: z.string().max(255).optional(),
  briefText: z.string().max(200000).optional(),
  deadline: dateInput.optional()
})})), asyncHandler(async (req, res) => {
  const { teamId, title, pdfName, briefText, deadline } = req.validated.body;
  const [m] = await db.execute("SELECT role FROM team_members WHERE team_id=? AND user_id=?", [teamId, req.user.id]);
  if (!m.length || m[0].role !== "leader") return res.status(403).json({ error: "Only the group leader can create assignments" });
  const [result] = await db.execute(
    "INSERT INTO assignments (team_id,title,pdf_name,brief_text,deadline,created_by) VALUES (?,?,?,?,?,?)",
    [teamId, title, pdfName || null, briefText || null, toDeadline(deadline), req.user.id]);
  res.status(201).json({ assignment: { id: result.insertId, teamId, title, stage: "created", deadline: deadline || null } });
}));

// Upload a private PDF to an existing assignment. Auth is mounted for this
// entire router in app.js; only a team leader may replace the assignment brief.
router.post("/:id/pdf", asyncHandler(async (req, res, next) => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid assignment ID" });
  const assignment = await getAssignmentAccess(id.data, req.user.id);
  if (!assignment) return res.status(404).json({ error: "Assignment not found" });
  if (assignment.role !== "leader") return res.status(403).json({ error: "Group leader permission required" });

  uploadPdf(req, res, async (error) => {
    if (error) return next(error);
    if (!req.file) return res.status(400).json({ error: 'PDF file is required in the "pdf" field.' });
    if (!validatePdf(req.file.buffer)) {
      return res.status(415).json({ error: "The uploaded file is not a valid PDF." });
    }

    const pdfName = safeOriginalName(req.file.originalname);
    let extractedTextLength;
    try {
      // Extract before replacing the stored PDF so an unreadable upload never
      // replaces a previously working assignment brief.
      const briefText = await extractPdfText(req.file.buffer);
      extractedTextLength = briefText.length;
      await saveAssignmentPdf(id.data, req.file.buffer, () =>
        db.execute("UPDATE assignments SET pdf_name=?, brief_text=? WHERE id=?", [pdfName, briefText, id.data]));
    } catch (uploadError) {
      return next(uploadError);
    }
    res.status(200).json({
      message: "PDF uploaded successfully",
      assignment: { id: id.data, pdfName, extractedTextLength }
    });
  });
}));

router.get("/:id", asyncHandler(async (req, res) => {
  const [rows] = await db.execute(`
    SELECT a.* FROM assignments a JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=? WHERE a.id=?
  `, [req.user.id, req.params.id]);
  if (!rows.length) return res.status(404).json({ error: "Assignment not found" });
  const [tasks] = await db.execute(`
    SELECT t.*, al.user_id AS assigned_user_id, u.name AS assigned_user_name, al.explanation, al.approved
    FROM tasks t LEFT JOIN task_allocations al ON al.task_id=t.id LEFT JOIN users u ON u.id=al.user_id
    WHERE t.assignment_id=? ORDER BY t.parent_task_id, t.id
  `, [req.params.id]);
  const [dependencies] = await db.execute(`
    SELECT d.task_id, d.depends_on_task_id FROM task_dependencies d JOIN tasks t ON t.id=d.task_id WHERE t.assignment_id=?
  `, [req.params.id]);
  // XAMPP uses MariaDB, which returns JSON columns as text. Normalise so the frontend always gets objects.
  const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);
  const assignment = { ...rows[0], requirements: parse(rows[0].requirements), grading_criteria: parse(rows[0].grading_criteria) };
  res.json({ assignment, tasks, dependencies });
}));

// Leader sets or corrects the title or deadline (the PDF may not contain a deadline). Allowed until allocation is approved.
router.patch("/:id", validate(z.object({ params: z.object({ id: z.coerce.number().int().positive() }), body: z.object({
  title: z.string().trim().min(2).max(180).optional(),
  deadline: dateInput.optional()
}).strict()})), asyncHandler(async (req, res) => {
  const a = await getAssignmentAccess(req.validated.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: "Assignment not found" });
  if (a.role !== "leader") return res.status(403).json({ error: "Group leader permission required" });
  if (["allocation_approved", "schedule_active"].includes(a.stage)) return res.status(409).json({ error: "The plan is locked after allocation is approved" });
  const { title, deadline } = req.validated.body;
  if (title) await db.execute("UPDATE assignments SET title=? WHERE id=?", [title, a.id]);
  if (deadline) await db.execute("UPDATE assignments SET deadline=? WHERE id=?", [toDeadline(deadline), a.id]);
  res.json({ message: "Assignment updated" });
}));

// Generate and save a plan from the text extracted during PDF upload.
router.post("/:id/plan/generate", asyncHandler(async (req, res) => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid assignment ID" });
  const assignment = await getAssignmentAccess(id.data, req.user.id);
  if (!assignment) return res.status(404).json({ error: "Assignment not found" });
  if (assignment.role !== "leader") return res.status(403).json({ error: "Group leader permission required" });
  if (!["created", "plan_generated"].includes(assignment.stage)) {
    return res.status(409).json({ error: `A plan cannot be generated at this stage (stage: ${assignment.stage})` });
  }

  const [rows] = await db.execute("SELECT brief_text FROM assignments WHERE id=?", [id.data]);
  const briefText = rows[0]?.brief_text;
  if (typeof briefText !== "string" || !briefText.trim()) {
    return res.status(400).json({ error: "Assignment brief text is missing. Upload a text-based PDF first." });
  }

  const result = await planService.generateAndSavePlan({
    assignmentId: id.data,
    userId: req.user.id,
    briefText
  });
  res.status(201).json({
    message: "Plan generated and saved",
    stage: result.stage,
    parentTasks: result.parentTasks,
    plan: result.plan
  });
}));

// Accept a plan prepared elsewhere while retaining the same validation and save behavior.
router.post("/:id/plan", validate(z.object({ params: z.object({ id: z.coerce.number().int().positive() }), body: planSchema })),
  asyncHandler(async (req, res) => {
    const a = await getAssignmentAccess(req.validated.params.id, req.user.id);
    if (!a) return res.status(404).json({ error: "Assignment not found" });
    if (a.role !== "leader") return res.status(403).json({ error: "Group leader permission required" });
    if (!["created", "plan_generated"].includes(a.stage)) return res.status(409).json({ error: `The plan is already approved (stage: ${a.stage})` });
    const b = planService.validatePlan(req.validated.body, 400);
    const saved = await planService.savePlan({ assignmentId: a.id, userId: req.user.id, plan: b });
    res.status(201).json({ message: "Plan saved", ...saved });
  })
);

// Leader approves the plan. Feature 2 needs this (and a deadline) before allocation can start.
router.post("/:id/plan/approve", asyncHandler(async (req, res) => {
  const a = await getAssignmentAccess(req.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: "Assignment not found" });
  if (a.role !== "leader") return res.status(403).json({ error: "Group leader permission required" });
  if (a.stage !== "plan_generated") return res.status(409).json({ error: `Nothing to approve (stage: ${a.stage})` });
  if (!a.deadline) return res.status(400).json({ error: "Set the submission deadline before approving the plan" });
  await db.execute("UPDATE assignments SET stage='plan_approved' WHERE id=?", [a.id]);
  res.json({ message: "Plan approved", stage: "plan_approved" });
}));
module.exports = router;
