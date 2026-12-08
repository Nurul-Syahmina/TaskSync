# TaskSync Backend

REST API starter for TaskSync using Node.js, Express and MySQL.

## Requirements
- Node.js 20.16+ or 22.3+
- MySQL 8+
- npm

## Setup
1. Create the database and tables (schema v2 replaces v1, so drop the old `tasksync` database first if you imported it):
   ```bash
   mysql -u root -p < database/schema.sql
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and set database credentials, a random JWT secret (32+ characters), and the server-side `GEMINI_API_KEY`. `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`. Never place the Gemini key in frontend code or commit a real key.
4. Start the API:
   ```bash
   npm run dev
   ```
5. Check `GET http://localhost:4000/api/health`.

## API overview
See `docs/API_CONTRACT.md` for the full contract with request and response examples, the Gemini plan format, and the stage rules.

Flow: start or join a group, members submit availability, the plan is saved and approved, the allocation is generated and approved, then Feature 3.

### Generate a plan with Gemini
After uploading a PDF and extracting its brief text, a group leader can call `POST /api/assignments/:id/plan/generate` with a bearer token and no request body. The backend sends `assignments.brief_text` to Gemini, validates the generated JSON using the shared plan schema and dependency checks, and only then saves the plan in a database transaction. The endpoint returns the saved plan for leader review. Existing `POST /api/assignments/:id/plan` remains available for submitting a prepared plan.

Brief text must be present and no longer than 200,000 characters. Gemini failures, malformed output, or validation failures leave any previously saved plan unchanged. The prompt treats the assignment brief as untrusted document content. Scanned PDFs still need OCR before this workflow can use them.

### Upload an assignment PDF
1. Create an assignment with `POST /api/assignments` and keep the returned assignment ID.
2. Send `POST /api/assignments/:id/pdf` with the leader's bearer token and a `multipart/form-data` field named `pdf` containing the PDF (10 MB maximum).
3. The backend extracts selectable text (up to 200,000 characters) into `assignments.brief_text` before replacing the saved PDF. The success response includes the extracted text length, and the assignment detail endpoint returns the full text in `assignment.brief_text`.
4. The PDF is stored privately at `storage/assignments/assignment-<id>.pdf`; it is not served as a public static file. The database `pdf_name` column keeps the sanitized original filename. Uploading another PDF replaces the previous one only after extraction succeeds.

Encrypted, unreadable, and blank PDFs are rejected. A scanned PDF with no selectable text gets a message explaining that OCR is not supported yet. Text extraction cannot read text that exists only in scanned page images.

Postman: choose **POST**, set `Authorization` to **Bearer Token**, use `http://localhost:4000/api/assignments/<id>/pdf`, select **Body → form-data**, add key `pdf`, change its type to **File**, and select a PDF. Do not set the multipart `Content-Type` header manually; Postman adds its boundary.

Expected success: `200 { "message": "PDF uploaded successfully", "assignment": { "id": 1, "pdfName": "brief.pdf" } }`.
Missing file returns `400`; invalid PDF content returns `415`; files over 10 MB return `413`.

Tests: `npm test` (allocation and PDF logic, mocked Gemini responses, plan validation, and transaction behavior; no live database or Gemini API needed).

## Important implementation notes
- Passwords are hashed with bcrypt; passwords are never returned.
- SQL calls use parameterised queries.
- Team membership and leader permissions are checked on protected operations.
- Allocations are made on parent tasks and copied to their subtasks, preserving the same assignee.
- Workload warnings compare allocated hours against the member's weekly capacity.
- Re-planning is currently a transparent baseline date-shift heuristic. It is not yet AI/dependency-aware; integrate the chosen AI scheduling service before describing it as intelligent re-planning.
- Gemini plan generation uses a backend-only API key and validates every response before saving it. Generated plans still require leader review.

## Suggested next steps
1. Add integration tests for auth, team access, allocation and proposal approval.
2. Improve workload calculations to account for date ranges and weekly scheduling windows.
3. Add rate limiting, refresh-token strategy, audit logs and production secrets management before deployment.
