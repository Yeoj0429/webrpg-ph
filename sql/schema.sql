CREATE DATABASE IF NOT EXISTS webrpg CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE webrpg;

-- 1. Learner and administrator accounts
CREATE TABLE users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    email VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('learner', 'admin') NOT NULL DEFAULT 'learner',
    account_status ENUM('active', 'inactive', 'suspended') NOT NULL DEFAULT 'active',
    is_verified TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NULL ON UPDATE CURRENT_TIMESTAMP
);

-- 2. Learner profile (demographics, XP, level, social engineering stats)
CREATE TABLE learner_profiles (
    profile_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    first_name VARCHAR(50) NOT NULL,
    last_name VARCHAR(50) NOT NULL,
    age INT NULL CHECK (age >= 0),
    sex VARCHAR(20) NULL,
    total_xp INT NOT NULL DEFAULT 0,
    current_level INT NOT NULL DEFAULT 1,
    social_eng_correct INT NOT NULL DEFAULT 0,
    social_eng_total INT NOT NULL DEFAULT 0,
    CONSTRAINT fk_learner_profiles_users FOREIGN KEY (user_id)
        REFERENCES users(user_id) ON DELETE CASCADE
);

-- 3. Email OTP verification & password resets
CREATE TABLE email_otps (
    otp_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    email VARCHAR(100) NOT NULL,
    purpose ENUM('register', 'password_reset') NOT NULL,
    code_hash VARCHAR(64) NOT NULL,
    used TINYINT(1) NOT NULL DEFAULT 0,
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_email_purpose (email, purpose),
    CONSTRAINT fk_email_otps_users FOREIGN KEY (user_id)
        REFERENCES users(user_id) ON DELETE CASCADE
);

-- 4. Five explorable 3D game sectors
CREATE TABLE locations (
    location_id INT AUTO_INCREMENT PRIMARY KEY,
    location_name VARCHAR(100) NOT NULL,
    description TEXT NULL,
    unlock_xp_required INT NOT NULL DEFAULT 0,
    display_order INT NOT NULL
);

-- 5. Educational modules (5 MST 4 / DICT lessons, editable by admin)
CREATE TABLE lessons (
    lesson_id INT AUTO_INCREMENT PRIMARY KEY,
    location_id INT NOT NULL,
    title VARCHAR(150) NOT NULL,
    content LONGTEXT NOT NULL,
    xp_reward INT NOT NULL DEFAULT 50,
    mst4_weeks VARCHAR(50) NULL,
    dict_competency VARCHAR(255) NULL,
    mission_3d_brief TEXT NULL,
    lesson_order INT NOT NULL,
    created_by INT NULL,
    updated_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_lessons_locations FOREIGN KEY (location_id) REFERENCES locations(location_id),
    CONSTRAINT fk_lessons_created_by FOREIGN KEY (created_by) REFERENCES users(user_id),
    CONSTRAINT fk_lessons_updated_by FOREIGN KEY (updated_by) REFERENCES users(user_id)
);

-- 6. Lesson assessments (75.00% PLV MST 4 passing score)
CREATE TABLE assessments (
    assessment_id INT AUTO_INCREMENT PRIMARY KEY,
    lesson_id INT NOT NULL,
    assessment_type ENUM('pre_test', 'mission_1', 'mission_2', 'mission_3', 'mission_4', 'mission_5', 'post_test') NOT NULL,
    title VARCHAR(150) NOT NULL,
    passing_score DECIMAL(5,2) NOT NULL DEFAULT 75.00,
    xp_reward INT NOT NULL DEFAULT 20,
    CONSTRAINT fk_assessments_lessons FOREIGN KEY (lesson_id)
        REFERENCES lessons(lesson_id) ON DELETE CASCADE
);

-- 7. Assessment questions
CREATE TABLE questions (
    question_id INT AUTO_INCREMENT PRIMARY KEY,
    assessment_id INT NOT NULL,
    question_text TEXT NOT NULL,
    points INT NOT NULL DEFAULT 1,
    question_order INT NOT NULL,
    updated_by INT NULL,
    updated_at DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_questions_assessments FOREIGN KEY (assessment_id)
        REFERENCES assessments(assessment_id) ON DELETE CASCADE,
    CONSTRAINT fk_questions_updated_by FOREIGN KEY (updated_by)
        REFERENCES users(user_id)
);

-- 8. Multiple-choice options
CREATE TABLE answer_options (
    option_id INT AUTO_INCREMENT PRIMARY KEY,
    question_id INT NOT NULL,
    option_text VARCHAR(500) NOT NULL,
    is_correct TINYINT(1) NOT NULL DEFAULT 0,
    CONSTRAINT fk_answer_options_questions FOREIGN KEY (question_id)
        REFERENCES questions(question_id) ON DELETE CASCADE
);

-- 9. Learner assessment attempts and scores
CREATE TABLE assessment_attempts (
    attempt_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    assessment_id INT NOT NULL,
    score DECIMAL(5,2) NOT NULL,
    is_passed TINYINT(1) NOT NULL DEFAULT 0,
    attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_attempts_users FOREIGN KEY (user_id) REFERENCES users(user_id),
    CONSTRAINT fk_attempts_assessments FOREIGN KEY (assessment_id) REFERENCES assessments(assessment_id)
);

-- 10. Individual learner answers (used for Non-Graphic Item Analysis)
CREATE TABLE learner_answers (
    learner_answer_id INT AUTO_INCREMENT PRIMARY KEY,
    attempt_id INT NOT NULL,
    question_id INT NOT NULL,
    selected_option_id INT NOT NULL,
    is_correct TINYINT(1) NOT NULL,
    CONSTRAINT fk_learner_answers_attempts FOREIGN KEY (attempt_id)
        REFERENCES assessment_attempts(attempt_id) ON DELETE CASCADE,
    CONSTRAINT fk_learner_answers_questions FOREIGN KEY (question_id) REFERENCES questions(question_id),
    CONSTRAINT fk_learner_answers_options FOREIGN KEY (selected_option_id) REFERENCES answer_options(option_id)
);

-- 11. Lesson completion and progress
CREATE TABLE learner_lesson_progress (
    progress_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    lesson_id INT NOT NULL,
    status ENUM('not_started', 'in_progress', 'completed') NOT NULL DEFAULT 'not_started',
    completed_at DATETIME NULL,
    UNIQUE KEY uq_user_lesson (user_id, lesson_id),
    CONSTRAINT fk_progress_users FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
    CONSTRAINT fk_progress_lessons FOREIGN KEY (lesson_id) REFERENCES lessons(lesson_id) ON DELETE CASCADE
);

-- 12. XP Ledger
CREATE TABLE xp_transactions (
    transaction_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    xp_amount INT NOT NULL,
    source_type ENUM('lesson', 'assessment', 'social_eng', 'bonus') NOT NULL,
    source_id INT NULL,
    earned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_xp_users FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- 13. Social Engineering NPC Scenarios (Recommendation #6)
CREATE TABLE npc_scenarios (
    scenario_id INT AUTO_INCREMENT PRIMARY KEY,
    lesson_id INT NOT NULL,
    npc_name VARCHAR(100) NOT NULL,
    is_impostor TINYINT(1) NOT NULL DEFAULT 1,
    tactic_type VARCHAR(60) NOT NULL DEFAULT 'pretexting',
    dialogue_prompt TEXT NOT NULL,
    red_flags_json JSON NOT NULL,
    expected_action VARCHAR(40) NOT NULL DEFAULT 'report_block',
    breach_debrief TEXT NOT NULL,
    xp_reward INT NOT NULL DEFAULT 50,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_npc_scenarios_lessons FOREIGN KEY (lesson_id)
        REFERENCES lessons(lesson_id) ON DELETE CASCADE
);

-- 14. Social Engineering Decision Logs
CREATE TABLE social_eng_logs (
    log_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    scenario_id INT NOT NULL,
    used_cyber_scanner TINYINT(1) NOT NULL DEFAULT 0,
    chosen_action VARCHAR(40) NOT NULL,
    is_correct TINYINT(1) NOT NULL DEFAULT 0,
    logged_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_sel_user_scenario (user_id, scenario_id),
    CONSTRAINT fk_sel_users FOREIGN KEY (user_id)
        REFERENCES users(user_id) ON DELETE CASCADE,
    CONSTRAINT fk_sel_scenarios FOREIGN KEY (scenario_id)
        REFERENCES npc_scenarios(scenario_id) ON DELETE CASCADE
);

-- 15. Unlockable Rewards Catalog (Recommendation #2)
CREATE TABLE rewards (
    reward_id INT AUTO_INCREMENT PRIMARY KEY,
    reward_code VARCHAR(50) NOT NULL UNIQUE,
    reward_name VARCHAR(120) NOT NULL,
    reward_type ENUM('badge', 'title', 'keycard', 'cosmetic') NOT NULL DEFAULT 'badge',
    lesson_id INT NULL,
    unlock_rule VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_rewards_lessons FOREIGN KEY (lesson_id)
        REFERENCES lessons(lesson_id) ON DELETE SET NULL
);

-- 16. Learner Unlocked & Equipped Rewards
CREATE TABLE user_rewards (
    user_reward_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    reward_id INT NOT NULL,
    is_equipped TINYINT(1) NOT NULL DEFAULT 0,
    unlocked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_user_reward (user_id, reward_id),
    CONSTRAINT fk_user_rewards_users FOREIGN KEY (user_id)
        REFERENCES users(user_id) ON DELETE CASCADE,
    CONSTRAINT fk_user_rewards_rewards FOREIGN KEY (reward_id)
        REFERENCES rewards(reward_id) ON DELETE CASCADE
);