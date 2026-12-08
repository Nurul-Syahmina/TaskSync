# TaskSync API contract (v2)

Base URL `http://localhost:4000/api`. Everything except `/health`, `/auth/start-group`, `/auth/join`, `/auth/register`
and `/auth/login` needs `Authorization: Bearer <token>`. Errors look like `{ "error": "message" }`.
"Group" in the UI = `team` in the API paths and database.

## Stages (the integration rule)
`assignments.stage` moves in one direction. A feature can only start when the previous stage is reached.

| Stage | Set by | Next feature may start |
|---|---|---|
| `created` | leader creates the assignment | Feature 1 (save the plan) |
| `plan_generated` | `POST /assignments/:id/plan` or `/assignments/:id/plan/generate` | leader review and deadline |
| `plan_approved` | `POST /assignments/:id/plan/approve` | Feature 2 (generate allocation) |
| `allocation_proposed` | `POST /allocation/assignments/:id/generate` or a manual reassign | leader review |
| `allocation_approved` | `POST /allocation/assignments/:id/approve` | Feature 3 (baseline schedule) |
| `schedule_active` | Feature 3 (Member 4) | re-planning |

## Group (Member 2: create and join screens)
| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/auth/start-group` | `{ name, groupName }` | `{ token, user, team: { id, name, inviteCode, role } }` |
| POST | `/auth/join` | `{ inviteCode, name }` | `{ token, user, team }` (409 if the name is taken in that group) |
| GET | `/teams` | | groups of the caller, with `invite_code`, `role`, `availability_set_at` |
| GET | `/teams/:teamId/members` | | `{ members: [{ id, name, role, weekly_capacity_hours, availability_set_at }] }` |
| PUT | `/teams/:teamId/availability` | `{ weeklyCapacityHours }` | saves the caller's availability (FR-14, FR-15) |

Keep the token in the browser. A member who loses it cannot sign back in (name-only join), which is fine for the demo.

## Feature 1 (Member 3 sends the plan, Member 2 shows it)
| Method | Path | Notes |
|---|---|---|
| POST | `/assignments` | leader. `{ teamId, title, pdfName?, briefText?, deadline? }` |
| POST | `/assignments/:id/pdf` | leader. `multipart/form-data` field `pdf`, PDF only, maximum 10 MB. Extracts selectable text into `assignments.brief_text` (200,000 character maximum), then stores one private PDF per assignment. A later successful upload replaces it. Encrypted, unreadable, blank, and scanned PDFs without selectable text are rejected; OCR is not supported. |
| POST | `/assignments/:id/plan/generate` | leader. No body. Uses saved `brief_text` to ask Gemini for a plan, validates it, saves it transactionally, and returns `{ message, stage, parentTasks, plan }`. Only valid plans replace an earlier saved plan. |
| POST | `/assignments/:id/plan` | leader. Saves the Gemini result (format below). Replaces any earlier plan. Allowed in `created` or `plan_generated` |
| GET | `/assignments/:id` | `{ assignment, tasks, dependencies }` |
| PATCH | `/assignments/:id` | leader. `{ title?, deadline? }`. Use this when Gemini finds no deadline |
| POST | `/assignments/:id/plan/approve` | leader. Needs a deadline. Moves to `plan_approved` |

Gemini result, sent as the body of `POST /assignments/:id/plan`:
```json
{
  "deadline": "2027-07-16",
  "requirements": ["Develop a web application"],
  "gradingCriteria": [{ "name": "Functionality", "weight": 30 }],
  "parentTasks": [
    { "code": "T1", "title": "Requirements Analysis", "dependsOn": [],
      "subtasks": [{ "title": "Analyse the brief", "estHours": 3 }, { "title": "Define requirements", "estHours": 3 }] },
    { "code": "T2", "title": "System Design", "dependsOn": ["T1"],
      "subtasks": [{ "title": "Design architecture", "estHours": 4 }] }
  ]
}
```
Rules enforced (400 if broken): codes `T1`, `T2`, ... are unique; `dependsOn` only lists earlier tasks; every parent has 1 to 20 subtasks; hours are positive; `deadline` is `YYYY-MM-DD` or `null`. Date-only deadlines mean 11:59:59 PM in Asia/Kuala_Lumpur; ISO date-times with explicit offsets retain their specified instant.

Plan generation requires `GEMINI_API_KEY` in the backend environment. `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`. Empty brief text returns 400; brief text over 200,000 characters returns 413. Gemini provider failures return a safe service error, and malformed or invalid generated plans are rejected without changing the existing saved plan.

## Feature 2 (Member 1 logic, Member 2 screens)
| Method | Path | Notes |
|---|---|---|
| POST | `/allocation/assignments/:id/generate` | leader. Needs `plan_approved` and every member's availability (400 with `missing` names otherwise); returns 409 when no member has capacity before the deadline. Returns `{ stage, assignments, summary, warnings, totalWork, totalCap }` |
| GET | `/allocation/assignments/:id` | any member. Same shape, from saved data |
| POST | `/tasks/:parentTaskId/allocate` | leader manual reassign. `{ userId, allocatedHours }`. Before approval only |
| POST | `/allocation/assignments/:id/approve` | leader. Moves to `allocation_approved` and sets `start_date` |

Each assignment: `{ taskId, code, title, memberId, memberName, estHours, explanation, approved }`.
`warnings` holds the capacity messages (FR-20). Capacity = weekly hours x weeks from now (or `start_date`) to the deadline.

## Feature 3 (Member 4)
| Method | Path | Notes |
|---|---|---|
| POST | `/replanning/assignments/:assignmentId/delay-reports` | Authenticated team member. Reports a delayed parent task; does not change the task schedule. |
| POST | `/replanning/assignments/:assignmentId/proposals` | Authenticated team member. Generates a dependency-aware proposal from `{ delayReportId }`; rejects infeasible schedules and assignments with another pending proposal. |
| GET | `/replanning/assignments/:assignmentId/proposals` | Any team member can list proposals for the assignment. |
| PATCH | `/replanning/proposals/:proposalId/review` | Team leader approves or rejects a pending proposal. Approval applies its proposed task due dates. |

Delay report request body:

```json
{
  "taskId": 23,
  "newDueDate": "2026-11-20",
  "reason": "The research task needs more time because two sources are unavailable."
}
```

`taskId` must identify a parent task in the URL assignment, and the caller must belong to that assignment's team. `newDueDate` must be a real `YYYY-MM-DD` date and later than the task's current due date when one exists. `reason` is trimmed, must not be empty, and is limited to 500 characters.

Success: `201 { "delayReport": { "id": 123, "assignmentId": 4, "taskId": 23, "reportedBy": 12, "oldDueDate": "2026-11-18", "newDueDate": "2026-11-20", "reason": "The research task needs more time because two sources are unavailable." } }`.

Validation failures and subtask reports return `400`; a task/assignment/team membership mismatch returns `404`; a proposed date that is not later than the existing due date returns `409`; an unexpected database failure returns `500`. Submitting a delay report records it in `delay_reports` but does not update `tasks.due_date` or create a proposal.

Task progress endpoints: `POST /tasks/:id/progress` and `PATCH /tasks/:id`.

Proposal-generation request body:

```json
{ "delayReportId": 123 }
```

The report must belong to the assignment, identify an unfinished parent task, and not have been used in an already-reviewed proposal. A task due date changed after the report was submitted makes the report stale. The requester must be a team member. The response keeps changes as an array and includes `delayReportId`, `previousDueDate`, `proposedDueDate`, `progressPercent`, `remainingHours`, `affectedBy`, and `reason` for each changed task. It also includes `feasible` and `warnings`.

Remaining work normally uses the latest parent-task progress. If any subtask has a progress record, the parent's remaining hours are instead calculated from all its subtasks (an unreported subtask counts as 0% complete); parent-level progress is ignored for that calculation so completed work is not counted twice. Re-planning orders dependency-constrained tasks and also levels affected tasks assigned to the same member in stable task-ID order against that member's weekly capacity.

Success: `201 { "proposal": { "id": 44, "status": "pending", "delayReportId": 123, "feasible": true, "warnings": [], "changes": [{ "taskId": 23, "title": "Research", "delayReportId": 123, "previousDueDate": "2026-11-18", "proposedDueDate": "2026-11-20", "progressPercent": 25, "remainingHours": 6, "affectedBy": [], "reason": "Uses the delay report's proposed due date 2026-11-20; 6 hours remain." }] } }`.

Invalid IDs or request bodies return `400`; missing assignment/report or non-member access returns `404`; completed/stale/already-reviewed reports, an existing pending proposal, or an infeasible schedule return `409`. Infeasible responses include a `code` and `warnings`. Generation stores the proposal only and does not update task dates. The existing leader review endpoint applies due dates on approval and leaves them unchanged on rejection.
