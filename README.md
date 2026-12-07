# TaskSync – Smart Group Assignment Management System

**TaskSync** is a web-based application designed to help university students manage group assignments more effectively. It helps student teams break down assignment requirements, distribute tasks based on members' availability and adapt their schedules when delays occur.

## 🎯 Project Objectives

- Simplify group assignment planning and task management.
- Distribute workloads based on members' estimated availability.
- Improve collaboration and visibility of task progress.
- Help groups respond to delays through automatic schedule adjustments.

## ✨ Key Features

### 1. AI Assignment Breakdown
- Upload assignment briefs in PDF format.
- Extract assignment requirements and grading criteria.
- Identify the final submission deadline when available.
- Generate parent tasks and subtasks.
- Estimate the hours required for each subtask.
- Identify task dependencies.

### 2. Explainable Task Allocation
- Allow members to submit and update their weekly availability.
- Calculate each member's estimated capacity until the deadline.
- Automatically allocate parent tasks based on availability and workload.
- Keep subtasks under the same parent task assigned to one member.
- Provide explanations for task assignments.
- Warn the group leader when available capacity is insufficient.
- Allow the leader to review, reassign and approve allocations.
- Allow members to view approved task allocations and workload distribution.

### 3. Automatic Re-planning
- Allow members to report task delays and progress.
- Identify tasks affected by delays and task dependencies.
- Generate a revised schedule.
- Allow the group leader to review and approve schedule changes.
- Share updated schedules with group members.

## 🛠️ Technology Stack

The following technologies are planned for development:

| Component | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express.js |
| Database | MySQL |
| AI Integration | Google Gemini API |
| Version Control | Git, GitHub |

*The technology stack may be updated as development progresses.*

## 🏗️ System Architecture

TaskSync follows a client-server architecture:

1. **Frontend:** Provides the user interface for group creation, assignment management, task allocation and progress tracking.
2. **Backend:** Handles application logic, API requests, task allocation and schedule calculations.
3. **Database:** Stores group information, members, assignments, tasks, availability, allocations, progress and schedules.
4. **AI Service:** Processes assignment information and generates structured task breakdowns.

## 👥 Team Members

| Member | Responsibility |
|---|---|
| Member 1 | Technical Lead, Backend & Algorithms |
| Member 2 | UI/UX & Frontend Development |
| Member 3 | AI Integration |
| Member 4 | Feature 3 Development & Quality Assurance |

## 🚧 Project Status

**Currently in development.**

This project is being developed as part of the ILMUcode: Jom Bina Hackathon.

---

## 📌 Development Goals

- [ ] Set up the project repository and development environment.
- [ ] Design the MySQL database.
- [ ] Develop group creation and joining functionality.
- [ ] Implement AI-powered assignment breakdown.
- [ ] Implement task allocation and workload calculation.
- [ ] Implement progress tracking and automatic re-planning.
- [ ] Integrate all system components.
- [ ] Perform testing and prepare the final demonstration.

## Run the frontend prototype

Open `index.html` in a browser, or serve this folder locally (for example, run
`python -m http.server 8000` here and open `http://localhost:8000`). The app uses
the existing `index.html`, `style.css`, and `app.js` files and stores its demo
group in that browser's LocalStorage.

To try the main flow, create a group, switch person and join with the invitation
code, save weekly availability for each person, then return to the leader and
review the assignment plan, task allocation, and schedule. The PDF picker
validates and selects a local PDF. It does not extract text or call an AI
service; the displayed assignment analysis is sample content. Group data is
local to one browser and is not shared across devices or users because this
prototype has no backend.
