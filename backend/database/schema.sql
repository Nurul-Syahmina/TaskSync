-- TaskSync schema v2 (MySQL 8). Aligned with the SRS: join by invitation code + name, parent tasks and
-- subtasks, leader-approved plan and allocation. This REPLACES v1: drop the old database before importing.
--   DROP DATABASE IF EXISTS tasksync;   then:   mysql -u root -p < database/schema.sql
CREATE DATABASE IF NOT EXISTS tasksync CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE tasksync;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(190) NULL UNIQUE,             -- optional: members join with a name only
  password_hash VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS teams (              -- called "group" in the SRS and the UI
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description TEXT NULL,
  invite_code VARCHAR(8) NOT NULL UNIQUE,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_teams_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS team_members (
  team_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role ENUM('leader','member') NOT NULL DEFAULT 'member',
  weekly_capacity_hours DECIMAL(6,2) NOT NULL DEFAULT 0,   -- weekly availability (FR-14, FR-15)
  availability_set_at TIMESTAMP NULL,                      -- NULL until the member submits availability
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (team_id, user_id),
  CONSTRAINT fk_tm_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  CONSTRAINT fk_tm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_capacity CHECK (weekly_capacity_hours >= 0)
) ENGINE=InnoDB;

-- stage is the integration state machine: each feature may start only when the previous stage is reached.
CREATE TABLE IF NOT EXISTS assignments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  team_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  pdf_name VARCHAR(255) NULL,
  brief_text MEDIUMTEXT NULL,
  requirements JSON NULL,
  grading_criteria JSON NULL,
  deadline DATETIME NULL,
  start_date DATE NULL,                          -- set when the allocation is approved (baseline start)
  stage ENUM('created','plan_generated','plan_approved','allocation_proposed','allocation_approved','schedule_active')
        NOT NULL DEFAULT 'created',
  status ENUM('draft','active','completed','archived') NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_assignment_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  CONSTRAINT fk_assignment_creator FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_assignments_team_deadline (team_id, deadline)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tasks (               -- parent tasks have parent_task_id NULL; subtasks point to a parent
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_id BIGINT UNSIGNED NOT NULL,
  parent_task_id BIGINT UNSIGNED NULL,
  code VARCHAR(10) NULL,                         -- T1, T2... (parent tasks)
  title VARCHAR(180) NOT NULL,
  description TEXT NULL,
  estimated_hours DECIMAL(7,2) NOT NULL DEFAULT 0,
  position INT NOT NULL DEFAULT 0,
  start_date DATE NULL,
  due_date DATE NULL,
  status ENUM('todo','in_progress','blocked','done') NOT NULL DEFAULT 'todo',
  priority ENUM('low','medium','high','urgent') NOT NULL DEFAULT 'medium',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_task_assignment FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
  CONSTRAINT fk_task_parent FOREIGN KEY (parent_task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_task_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_task_hours CHECK (estimated_hours >= 0),
  INDEX idx_tasks_assignment (assignment_id), INDEX idx_tasks_parent (parent_task_id), INDEX idx_tasks_due (due_date)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS task_dependencies (   -- parent-task level only
  task_id BIGINT UNSIGNED NOT NULL,
  depends_on_task_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (task_id, depends_on_task_id),
  CONSTRAINT fk_dep_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_dep_parent FOREIGN KEY (depends_on_task_id) REFERENCES tasks(id) ON DELETE CASCADE
  -- no CHECK for self-dependency: MySQL 8 rejects CHECK on cascading FK columns. The API already blocks it.
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS task_allocations (    -- one row per task; subtasks copy their parent's member (FR-18)
  task_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  allocated_hours DECIMAL(7,2) NOT NULL,
  allocated_by BIGINT UNSIGNED NOT NULL,
  explanation VARCHAR(500) NULL,                 -- FR-19
  approved TINYINT(1) NOT NULL DEFAULT 0,        -- set to 1 when the leader approves (FR-21)
  allocated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (task_id),
  CONSTRAINT fk_allocation_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_allocation_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_allocation_actor FOREIGN KEY (allocated_by) REFERENCES users(id),
  CONSTRAINT chk_allocated_hours CHECK (allocated_hours >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS progress_updates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  task_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL,
  progress_percent TINYINT UNSIGNED NOT NULL, note VARCHAR(1000) NULL,
  reported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_progress_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_progress_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_progress_percent CHECK (progress_percent <= 100),
  INDEX idx_progress_task_date (task_id, reported_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delay_reports (       -- Feature 3 (Member 4): a member reports a delay on a parent task
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  task_id BIGINT UNSIGNED NOT NULL, reported_by BIGINT UNSIGNED NOT NULL,
  old_due_date DATE NULL, new_due_date DATE NOT NULL, reason VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_delay_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_delay_user FOREIGN KEY (reported_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS replanning_proposals (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_id BIGINT UNSIGNED NOT NULL, requested_by BIGINT UNSIGNED NOT NULL,
  reason TEXT NOT NULL, proposed_changes JSON NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL, reviewed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_replan_assignment FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
  CONSTRAINT fk_replan_requester FOREIGN KEY (requested_by) REFERENCES users(id),
  CONSTRAINT fk_replan_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id),
  INDEX idx_replan_assignment_status (assignment_id, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS assignment_requirements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_id BIGINT UNSIGNED NOT NULL,
  requirement_text TEXT NOT NULL,
  position INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_req_assignment FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS grading_criteria (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_id BIGINT UNSIGNED NOT NULL,
  criterion VARCHAR(255) NOT NULL,
  weight_percent DECIMAL(5,2) NULL,
  description TEXT NULL,
  position INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_crit_assignment FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE
) ENGINE=InnoDB;
