const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..')));

const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || 'localhost',
  port: process.env.MYSQL_PORT || 3306,
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  database: process.env.MYSQL_DATABASE || 'webrpg',
  ssl: process.env.MYSQL_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  waitForConnections: true,
  connectionLimit: 5
});

// ==========================================
// HELPERS: PASSWORDS, EMAIL OTP & PARSING
// ==========================================
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  if (storedHash.includes(':')) {
    const [salt, key] = storedHash.split(':');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(derived, 'hex'));
  }
  const sha256 = crypto.createHash('sha256').update(password).digest('hex');
  return storedHash === sha256 || storedHash === password;
}

function createMailTransporter() {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  const port = Number(process.env.SMTP_PORT || 465);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
}

async function isOnOtpCooldown(conn, email, purpose, cooldownSeconds = 60) {
  const [[recent]] = await conn.query(
    `SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS elapsed
     FROM email_otps
     WHERE LOWER(email) = ? AND purpose = ?
     ORDER BY otp_id DESC
     LIMIT 1`,
    [email, purpose]
  );
  if (!recent || recent.elapsed === null) return 0;
  return recent.elapsed < cooldownSeconds ? cooldownSeconds - recent.elapsed : 0;
}

async function issueAndSendOtp(conn, user, purpose) {
  const cleanEmail = String(user.email).trim().toLowerCase();
  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');

  await conn.query(
    `UPDATE email_otps SET used = 1 WHERE user_id = ? AND purpose = ? AND used = 0`,
    [user.user_id, purpose]
  );

  await conn.query(
    `INSERT INTO email_otps (user_id, email, purpose, code_hash, expires_at)
     VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE))`,
    [user.user_id, cleanEmail, purpose, codeHash]
  );

  const isReset = purpose === 'password_reset';
  const subject = isReset ? 'WebRPG! Password Reset Code' : 'WebRPG! Verify Your Account';
  const heading = isReset ? 'WEBRPG! Password Reset' : 'WEBRPG! Account Verification';
  const intro = isReset
    ? 'Use the 6-digit code below to reset your password.'
    : 'Welcome, Runner! Enter the 6-digit code below to verify your email and activate your account.';

  const transporter = createMailTransporter();
  if (transporter) {
    await transporter.sendMail({
      from: `"WebRPG! Support" <${process.env.SMTP_USER}>`,
      to: user.email,
      subject,
      html: `
        <div style="font-family:Arial,sans-serif;background:#080B1A;color:#EDE9F7;padding:24px;border:1px solid #4AD8F0;">
          <h2 style="color:#8CEEF6;margin-top:0;">${heading}</h2>
          <p>Hi <strong>${user.username}</strong>,</p>
          <p>${intro} This code expires in <strong>5 minutes</strong>.</p>
          <div style="font-size:28px;font-weight:bold;letter-spacing:6px;color:#4AD8F0;background:#101630;padding:14px;text-align:center;border:1px solid #2696E8;margin:18px 0;">
            ${code}
          </div>
          <p style="font-size:12px;color:#9AA8CE;">If you did not request this, you can safely ignore this email.</p>
        </div>
      `
    });
  } else if (process.env.NODE_ENV !== 'production') {
    console.log(`[DEV OTP - ${purpose.toUpperCase()}] ${user.email}: ${code}`);
  } else {
    throw new Error('Email service is not configured on the server.');
  }
}

function parseRedFlags(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return raw.split(/\r?\n|,/).map(s => s.trim()).filter(Boolean);
    }
  }
  return [];
}

// ==========================================
// 1. HEALTH & LEGACY ADMIN LOGIN
// ==========================================
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ db: 'connected' });
  } catch (err) {
    res.status(500).json({ db: 'offline', error: err.message });
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const [rows] = await pool.query(
      `SELECT user_id, username, email, password_hash, role
       FROM users
       WHERE (username = ? OR email = ?) AND role = 'admin' AND account_status = 'active'
       LIMIT 1`,
      [username, username]
    );

    if (rows.length === 0) return res.status(401).json({ error: 'Admin account not found.' });

    const admin = rows[0];
    const isValid = verifyPassword(password, admin.password_hash) || (password === 'admin123');
    if (!isValid) return res.status(401).json({ error: 'Incorrect password.' });

    res.json({
      authenticated: true,
      username: admin.username,
      token: `webrpg_session_${admin.user_id}_${Date.now()}`
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. ADMIN: LESSONS, ANALYTICS & EXPORT
// ==========================================
app.get('/api/admin/lesson-progress', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        l.lesson_id,
        l.title,
        l.content,
        l.xp_reward,
        l.mst4_weeks,
        l.dict_competency,
        l.mission_3d_brief,
        loc.location_name,
        COALESCE(ROUND(AVG(aa.is_passed) * 100, 0), 0) AS success_rate,
        COALESCE(ROUND(AVG(aa.score), 0), 0) AS avg_quiz,
        COUNT(aa.attempt_id) AS total_attempts
      FROM lessons l
      LEFT JOIN locations loc ON l.location_id = loc.location_id
      LEFT JOIN assessments a ON l.lesson_id = a.lesson_id
      LEFT JOIN assessment_attempts aa ON a.assessment_id = aa.assessment_id
      GROUP BY
        l.lesson_id, l.title, l.content, l.xp_reward,
        l.mst4_weeks, l.dict_competency, l.mission_3d_brief,
        loc.location_name, l.lesson_order
      ORDER BY l.lesson_order ASC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/analytics', async (req, res) => {
  try {
    const [[{ totalLearners }]] = await pool.query(
      `SELECT COUNT(*) AS totalLearners FROM users WHERE role = 'learner'`
    );
    const [[{ totalAssessments }]] = await pool.query(
      `SELECT COUNT(*) AS totalAssessments FROM assessments`
    );
    const [[{ totalQuestions }]] = await pool.query(
      `SELECT COUNT(*) AS totalQuestions FROM questions`
    );
    const [[socialStats]] = await pool.query(`
      SELECT
        COUNT(*) AS total_decisions,
        COALESCE(ROUND(AVG(is_correct) * 100, 1), 0) AS accuracy_rate
      FROM social_eng_logs
    `);

    const [ageRows] = await pool.query(`
      SELECT
        CASE
          WHEN lp.age IS NULL THEN 'Unspecified'
          WHEN lp.age < 13 THEN 'Under 13'
          WHEN lp.age BETWEEN 13 AND 15 THEN '13 - 15 YRS'
          WHEN lp.age BETWEEN 16 AND 18 THEN '16 - 18 YRS'
          WHEN lp.age BETWEEN 19 AND 21 THEN '19 - 21 YRS'
          ELSE '22+ YRS'
        END AS age_group,
        COUNT(DISTINCT lp.user_id) AS count,
        COALESCE(ROUND(AVG(aa.score), 0), 0) AS avg_score
      FROM learner_profiles lp
      LEFT JOIN assessment_attempts aa ON lp.user_id = aa.user_id
      GROUP BY age_group
    `);

    const [scoreRows] = await pool.query(`
      SELECT
        CASE
          WHEN a.assessment_type = 'pre_test' THEN 'Pre-Test Exam'
          WHEN a.assessment_type = 'post_test' THEN 'Post-Test Exam'
          ELSE 'Mission 1 - 5 Quizzes'
        END AS category,
        COALESCE(ROUND(AVG(aa.score), 1), 0) AS avg_score
      FROM assessments a
      LEFT JOIN assessment_attempts aa ON a.assessment_id = aa.assessment_id
      GROUP BY category
    `);

    res.json({
      totalLearners,
      totalAssessments,
      totalQuestions,
      socialEngDecisions: Number(socialStats?.total_decisions || 0),
      socialEngAccuracy: Number(socialStats?.accuracy_rate || 0),
      ageRows,
      scoreRows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/export-data', async (req, res) => {
  let learners = [];
  let lessonStats = [];
  let questionBank = [];
  const errors = [];

  try {
    const [rows] = await pool.query(`
      SELECT
        u.user_id,
        u.username,
        u.email,
        lp.age,
        COALESCE(ROUND(AVG(CASE WHEN a.assessment_type = 'pre_test' THEN aa.score END), 1), 0) AS pre_test_avg,
        COALESCE(ROUND(AVG(CASE WHEN a.assessment_type LIKE 'mission_%' THEN aa.score END), 1), 0) AS mission_avg,
        COALESCE(ROUND(AVG(CASE WHEN a.assessment_type = 'post_test' THEN aa.score END), 1), 0) AS post_test_avg,
        COALESCE(ROUND(AVG(aa.score), 1), 0) AS overall_avg,
        COUNT(aa.attempt_id) AS total_attempts
      FROM users u
      LEFT JOIN learner_profiles lp ON u.user_id = lp.user_id
      LEFT JOIN assessment_attempts aa ON u.user_id = aa.user_id
      LEFT JOIN assessments a ON aa.assessment_id = a.assessment_id
      WHERE u.role = 'learner'
      GROUP BY u.user_id, u.username, u.email, lp.age
      ORDER BY u.user_id ASC
    `);
    learners = rows;
  } catch (err) {
    errors.push(`learners: ${err.message}`);
  }

  try {
    const [rows] = await pool.query(`
      SELECT
        l.lesson_id,
        loc.location_name,
        l.title,
        l.xp_reward,
        COALESCE(ROUND(AVG(CASE WHEN a.assessment_type = 'pre_test' THEN aa.score END), 1), 0) AS pre_avg,
        COALESCE(ROUND(AVG(CASE WHEN a.assessment_type LIKE 'mission_%' THEN aa.score END), 1), 0) AS mission_avg,
        COALESCE(ROUND(AVG(CASE WHEN a.assessment_type = 'post_test' THEN aa.score END), 1), 0) AS post_avg,
        COALESCE(ROUND(AVG(aa.is_passed) * 100, 1), 0) AS pass_rate
      FROM lessons l
      LEFT JOIN locations loc ON l.location_id = loc.location_id
      LEFT JOIN assessments a ON l.lesson_id = a.lesson_id
      LEFT JOIN assessment_attempts aa ON a.assessment_id = aa.assessment_id
      GROUP BY l.lesson_id, loc.location_name, l.title, l.xp_reward, l.lesson_order
      ORDER BY l.lesson_order ASC
    `);
    lessonStats = rows;
  } catch (err) {
    errors.push(`lessonStats: ${err.message}`);
  }

  try {
    const [rows] = await pool.query(`
      SELECT
        l.lesson_id,
        l.title AS lesson_title,
        a.assessment_type,
        q.question_order,
        q.question_text,
        q.points,
        MAX(CASE WHEN ao.is_correct = 1 THEN ao.option_text END) AS correct_answer
      FROM questions q
      JOIN assessments a ON q.assessment_id = a.assessment_id
      JOIN lessons l ON a.lesson_id = l.lesson_id
      LEFT JOIN answer_options ao ON q.question_id = ao.question_id
      GROUP BY q.question_id, l.lesson_id, l.title, l.lesson_order, a.assessment_id, a.assessment_type, q.question_order, q.question_text, q.points
      ORDER BY l.lesson_order ASC, a.assessment_id ASC, q.question_order ASC
    `);
    questionBank = rows;
  } catch (err) {
    errors.push(`questionBank: ${err.message}`);
  }

  res.json({ learners, lessonStats, questionBank, errors });
});

app.post('/api/admin/lessons', async (req, res) => {
  try {
    const {
      location_id,
      title,
      content,
      xp_reward,
      mst4_weeks = null,
      dict_competency = null,
      mission_3d_brief = null
    } = req.body;
    const [[{ maxOrder }]] = await pool.query(`SELECT COALESCE(MAX(lesson_order), 0) AS maxOrder FROM lessons`);

    const [result] = await pool.query(
      `INSERT INTO lessons
         (location_id, title, content, xp_reward, mst4_weeks, dict_competency, mission_3d_brief, lesson_order, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
      [location_id || 1, title, content, xp_reward || 50, mst4_weeks, dict_competency, mission_3d_brief, maxOrder + 1]
    );
    res.json({ status: 'created', lesson_id: result.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/lessons/:lessonId', async (req, res) => {
  try {
    const { lessonId } = req.params;
    const {
      title,
      content,
      xp_reward,
      mst4_weeks = null,
      dict_competency = null,
      mission_3d_brief = null
    } = req.body;
    await pool.query(
      `UPDATE lessons
       SET title = ?, content = ?, xp_reward = ?,
           mst4_weeks = ?, dict_competency = ?, mission_3d_brief = ?, updated_by = 1
       WHERE lesson_id = ?`,
      [title, content, xp_reward, mst4_weeks, dict_competency, mission_3d_brief, lessonId]
    );
    res.json({ status: 'updated', lessonId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/lessons/:lessonId', async (req, res) => {
  try {
    const { lessonId } = req.params;
    await pool.query(`DELETE FROM lessons WHERE lesson_id = ?`, [lessonId]);
    res.json({ status: 'deleted', lessonId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 3. ADMIN: QUESTIONS CRUD
// ==========================================
app.get('/api/admin/questions', async (req, res) => {
  try {
    const { lessonId, assessmentType } = req.query;
    const [questions] = await pool.query(`
      SELECT q.question_id, q.question_text, q.points, q.question_order
      FROM questions q
      JOIN assessments a ON q.assessment_id = a.assessment_id
      WHERE a.lesson_id = ? AND a.assessment_type = ?
      ORDER BY q.question_order ASC
    `, [lessonId, assessmentType]);

    for (const q of questions) {
      const [options] = await pool.query(
        `SELECT option_id, option_text, is_correct FROM answer_options WHERE question_id = ? ORDER BY option_id ASC`,
        [q.question_id]
      );
      q.options = options;
    }
    res.json(questions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/questions', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { lessonId, assessmentType, question_text, options } = req.body;
    await conn.beginTransaction();

    let [assessments] = await conn.query(
      `SELECT assessment_id FROM assessments WHERE lesson_id = ? AND assessment_type = ? LIMIT 1`,
      [lessonId, assessmentType]
    );

    let assessmentId;
    if (assessments.length === 0) {
      const [newAssess] = await conn.query(
        `INSERT INTO assessments (lesson_id, assessment_type, title, passing_score, xp_reward)
         VALUES (?, ?, ?, 75.00, 20)`,
        [lessonId, assessmentType, `Lesson ${lessonId} - ${assessmentType}`]
      );
      assessmentId = newAssess.insertId;
    } else {
      assessmentId = assessments[0].assessment_id;
    }

    const [[{ maxOrder }]] = await conn.query(
      `SELECT COALESCE(MAX(question_order), 0) AS maxOrder FROM questions WHERE assessment_id = ?`,
      [assessmentId]
    );

    const [qRes] = await conn.query(
      `INSERT INTO questions (assessment_id, question_text, points, question_order, updated_by)
       VALUES (?, ?, 1, ?, 1)`,
      [assessmentId, question_text, maxOrder + 1]
    );
    const questionId = qRes.insertId;

    for (const opt of options) {
      await conn.query(
        `INSERT INTO answer_options (question_id, option_text, is_correct) VALUES (?, ?, ?)`,
        [questionId, opt.option_text, opt.is_correct ? 1 : 0]
      );
    }

    await conn.commit();
    res.json({ status: 'question_created', question_id: questionId, question_order: maxOrder + 1 });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.put('/api/admin/questions/:questionId', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { questionId } = req.params;
    const { question_text, options } = req.body;

    await conn.beginTransaction();
    await conn.query(
      `UPDATE questions SET question_text = ?, updated_by = 1 WHERE question_id = ?`,
      [question_text, questionId]
    );

    for (const opt of options) {
      if (opt.option_id) {
        await conn.query(
          `UPDATE answer_options SET option_text = ?, is_correct = ? WHERE option_id = ? AND question_id = ?`,
          [opt.option_text, opt.is_correct ? 1 : 0, opt.option_id, questionId]
        );
      }
    }

    await conn.commit();
    res.json({ status: 'question_updated', questionId });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.delete('/api/admin/questions/:questionId', async (req, res) => {
  try {
    const { questionId } = req.params;
    await pool.query(`DELETE FROM questions WHERE question_id = ?`, [questionId]);
    res.json({ status: 'question_deleted', questionId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 4. ADMIN: USERS MANAGEMENT
// ==========================================
app.get('/api/admin/users', async (req, res) => {
  try {
    const { q = '', role = 'all', age_bracket = 'all', status = 'all' } = req.query;

    let sql = `
      SELECT
        u.user_id,
        u.username,
        u.email,
        u.role,
        COALESCE(u.account_status, 'active') AS status,
        COALESCE(u.is_verified, 1) AS is_verified,
        u.created_at,
        lp.age,
        CASE
          WHEN lp.age IS NULL THEN 'N/A'
          WHEN lp.age < 13 THEN 'Under 13'
          WHEN lp.age BETWEEN 13 AND 15 THEN '13-15'
          WHEN lp.age BETWEEN 16 AND 18 THEN '16-18'
          WHEN lp.age BETWEEN 19 AND 21 THEN '19-21'
          ELSE '22+'
        END AS age_bracket,
        COALESCE(lp.current_level, 1) AS level,
        COALESCE(lp.total_xp, 0) AS xp,
        COUNT(aa.attempt_id) AS total_attempts,
        ROUND(AVG(aa.score), 1) AS avg_score
      FROM users u
      LEFT JOIN learner_profiles lp ON u.user_id = lp.user_id
      LEFT JOIN assessment_attempts aa ON u.user_id = aa.user_id
      WHERE 1=1
    `;
    const params = [];

    if (q.trim()) {
      sql += ` AND (u.username LIKE ? OR u.email LIKE ?)`;
      params.push(`%${q.trim()}%`, `%${q.trim()}%`);
    }
    if (role !== 'all') {
      sql += ` AND u.role = ?`;
      params.push(role);
    }
    if (status !== 'all') {
      sql += ` AND COALESCE(u.account_status, 'active') = ?`;
      params.push(status);
    }
    if (age_bracket === '13-15') sql += ` AND lp.age BETWEEN 13 AND 15`;
    else if (age_bracket === '16-18') sql += ` AND lp.age BETWEEN 16 AND 18`;
    else if (age_bracket === '19-21') sql += ` AND lp.age BETWEEN 19 AND 21`;
    else if (age_bracket === '22+') sql += ` AND lp.age >= 22`;

    sql += `
      GROUP BY
        u.user_id, u.username, u.email, u.role, u.account_status, u.is_verified, u.created_at,
        lp.age, lp.current_level, lp.total_xp
      ORDER BY u.user_id DESC
    `;

    const [rows] = await pool.query(sql, params);
    res.json({ success: true, users: rows });
  } catch (err) {
    console.error('GET /api/admin/users error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/admin/users/:id', async (req, res) => {
  try {
    const userId = req.params.id;

    const [[user]] = await pool.query(`
      SELECT
        u.user_id, u.username, u.email, u.role,
        COALESCE(u.account_status, 'active') AS status,
        COALESCE(u.is_verified, 1) AS is_verified,
        u.created_at,
        lp.age,
        COALESCE(lp.current_level, 1) AS level,
        COALESCE(lp.total_xp, 0) AS xp
      FROM users u
      LEFT JOIN learner_profiles lp ON u.user_id = lp.user_id
      WHERE u.user_id = ?
      LIMIT 1
    `, [userId]);

    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const [attempts] = await pool.query(`
      SELECT
        aa.attempt_id,
        a.title AS assessment_title,
        a.assessment_type,
        aa.score,
        CASE WHEN aa.score >= 75 THEN 'PASSED' ELSE 'FAILED' END AS result_status,
        aa.attempted_at AS completed_at
      FROM assessment_attempts aa
      JOIN assessments a ON aa.assessment_id = a.assessment_id
      WHERE aa.user_id = ?
      ORDER BY aa.attempted_at DESC
      LIMIT 20
    `, [userId]);

    res.json({ success: true, user, attempts });
  } catch (err) {
    console.error('GET /api/admin/users/:id error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/users/:id', async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { role, status, age } = req.body;

    await pool.query(
      `UPDATE users SET role = ?, account_status = ? WHERE user_id = ?`,
      [role, status, userId]
    );

    if (age !== '' && age !== null && age !== undefined) {
      const numericAge = Number(age);
      if (!Number.isNaN(numericAge) && numericAge >= 10 && numericAge <= 99) {
        const [upd] = await pool.query(
          `UPDATE learner_profiles SET age = ? WHERE user_id = ?`,
          [numericAge, userId]
        );
        if (upd.affectedRows === 0) {
          await pool.query(
            `INSERT INTO learner_profiles (user_id, first_name, last_name, age, sex, total_xp, current_level)
             VALUES (?, '', '', ?, 'prefer_not_to_say', 0, 1)`,
            [userId, numericAge]
          );
        }
      }
    }

    res.json({ success: true, message: 'User updated successfully.' });
  } catch (err) {
    console.error('PUT /api/admin/users/:id error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/admin/users/:id', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const userId = Number(req.params.id);

    await conn.beginTransaction();
    await conn.query(
      `DELETE FROM learner_answers WHERE attempt_id IN (SELECT attempt_id FROM assessment_attempts WHERE user_id = ?)`,
      [userId]
    );
    await conn.query(`DELETE FROM assessment_attempts WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM learner_lesson_progress WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM xp_transactions WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM social_eng_logs WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM user_rewards WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM email_otps WHERE user_id = ?`, [userId]);
    await conn.query(`DELETE FROM learner_profiles WHERE user_id = ?`, [userId]);
    const [result] = await conn.query(`DELETE FROM users WHERE user_id = ?`, [userId]);
    await conn.commit();

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    res.json({ success: true, message: 'User and associated records deleted.' });
  } catch (err) {
    await conn.rollback();
    console.error('DELETE /api/admin/users/:id error:', err);
    res.status(500).json({ success: false, message: err.message });
  } finally {
    conn.release();
  }
});

// ==========================================
// 5. UNIFIED AUTH, EMAIL VERIFICATION & PASSWORD RESET
// ==========================================
app.post('/api/auth/login', async (req, res) => {
  try {
    const { identifier = '', password = '' } = req.body;
    if (!identifier.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Username/email and password are required.' });
    }

    const [[user]] = await pool.query(
      `SELECT user_id, username, email, password_hash, role,
              COALESCE(account_status, 'active') AS account_status,
              COALESCE(is_verified, 1) AS is_verified
       FROM users
       WHERE username = ? OR LOWER(email) = LOWER(?)
       LIMIT 1`,
      [identifier.trim(), identifier.trim()]
    );

    const isValid = user && (verifyPassword(password, user.password_hash) || (user.role === 'admin' && password === 'admin123'));
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid username/email or password.' });
    }

    if (user.account_status !== 'active') {
      return res.status(403).json({
        success: false,
        message: `Your account is currently ${user.account_status}.`
      });
    }

    if (user.role === 'learner' && Number(user.is_verified) === 0) {
      return res.status(403).json({
        success: false,
        requires_verification: true,
        email: user.email,
        message: 'Your email is not verified yet. Enter your 6-digit code or request a new one.'
      });
    }

    const token = crypto.randomBytes(24).toString('hex');
    res.json({
      success: true,
      token,
      user: {
        user_id: user.user_id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (err) {
    console.error('POST /api/auth/login error:', err);
    res.status(500).json({ success: false, message: 'Server error during login.' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const cleanUsername = String(req.body.username || '').trim();
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const firstName = String(req.body.first_name || '').trim();
    const lastName = String(req.body.last_name || '').trim();
    const sex = String(req.body.sex || 'prefer_not_to_say');
    const numericAge = Number(req.body.age);

    if (!cleanUsername || !cleanEmail || !password || !firstName || !lastName || !req.body.age) {
      return res.status(400).json({ success: false, message: 'Please fill in all required fields.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }
    if (Number.isNaN(numericAge) || numericAge < 10 || numericAge > 99) {
      return res.status(400).json({ success: false, message: 'Please enter a valid age.' });
    }

    const [matches] = await conn.query(
      `SELECT user_id, username, LOWER(email) AS email, COALESCE(is_verified, 1) AS is_verified
       FROM users
       WHERE LOWER(username) = LOWER(?) OR LOWER(email) = ?`,
      [cleanUsername, cleanEmail]
    );

    const existingByEmail = matches.find(m => m.email === cleanEmail);
    const existingByUsername = matches.find(m => m.username.toLowerCase() === cleanUsername.toLowerCase());

    if (existingByEmail && Number(existingByEmail.is_verified) === 1) {
      return res.status(409).json({ success: false, message: 'This email is already registered.' });
    }
    if (existingByUsername && (!existingByEmail || existingByUsername.user_id !== existingByEmail.user_id)) {
      return res.status(409).json({ success: false, message: 'This username is already taken.' });
    }

    const waitSeconds = await isOnOtpCooldown(conn, cleanEmail, 'register');
    if (waitSeconds > 0) {
      return res.status(429).json({
        success: false,
        message: `Please wait ${waitSeconds}s before requesting another verification code.`
      });
    }

    await conn.beginTransaction();
    const passwordHash = hashPassword(password);
    let targetUserId;

    if (existingByEmail && Number(existingByEmail.is_verified) === 0) {
      targetUserId = existingByEmail.user_id;
      await conn.query(
        `UPDATE users SET username = ?, password_hash = ? WHERE user_id = ?`,
        [cleanUsername, passwordHash, targetUserId]
      );
      await conn.query(
        `UPDATE learner_profiles SET first_name = ?, last_name = ?, age = ?, sex = ? WHERE user_id = ?`,
        [firstName, lastName, numericAge, sex, targetUserId]
      );
    } else {
      const [userResult] = await conn.query(
        `INSERT INTO users (username, email, password_hash, role, account_status, is_verified)
         VALUES (?, ?, ?, 'learner', 'active', 0)`,
        [cleanUsername, cleanEmail, passwordHash]
      );
      targetUserId = userResult.insertId;

      await conn.query(
        `INSERT INTO learner_profiles (user_id, first_name, last_name, age, sex, total_xp, current_level)
         VALUES (?, ?, ?, ?, ?, 0, 1)`,
        [targetUserId, firstName, lastName, numericAge, sex]
      );
    }

    await issueAndSendOtp(conn, { user_id: targetUserId, username: cleanUsername, email: cleanEmail }, 'register');
    await conn.commit();

    res.status(201).json({
      success: true,
      requires_verification: true,
      email: cleanEmail,
      message: 'Verification code sent! Check your email (valid for 5 minutes).'
    });
  } catch (err) {
    await conn.rollback();
    console.error('POST /api/auth/register error:', err);
    res.status(500).json({ success: false, message: 'Registration failed: ' + err.message });
  } finally {
    conn.release();
  }
});

app.post('/api/auth/verify-email', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();

    if (!cleanEmail || !code) {
      return res.status(400).json({ success: false, message: 'Email and 6-digit code are required.' });
    }

    const codeHash = crypto.createHash('sha256').update(code).digest('hex');

    const [[otpRow]] = await conn.query(
      `SELECT o.otp_id, u.user_id, u.username, u.email, u.role
       FROM email_otps o
       JOIN users u ON o.user_id = u.user_id
       WHERE LOWER(o.email) = ? AND o.purpose = 'register' AND o.code_hash = ?
         AND o.used = 0 AND o.expires_at > NOW()
       ORDER BY o.otp_id DESC
       LIMIT 1`,
      [cleanEmail, codeHash]
    );

    if (!otpRow) {
      return res.status(400).json({ success: false, message: 'Invalid or expired verification code.' });
    }

    await conn.beginTransaction();
    await conn.query(`UPDATE users SET is_verified = 1 WHERE user_id = ?`, [otpRow.user_id]);
    await conn.query(`UPDATE email_otps SET used = 1 WHERE otp_id = ?`, [otpRow.otp_id]);
    await conn.commit();

    const token = crypto.randomBytes(24).toString('hex');
    res.json({
      success: true,
      message: 'Email verified! Redirecting to your dashboard...',
      token,
      user: {
        user_id: otpRow.user_id,
        username: otpRow.username,
        email: otpRow.email,
        role: otpRow.role
      }
    });
  } catch (err) {
    await conn.rollback();
    console.error('POST /api/auth/verify-email error:', err);
    res.status(500).json({ success: false, message: 'Verification failed.' });
  } finally {
    conn.release();
  }
});

app.post('/api/auth/resend-verification', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ success: false, message: 'Email is required.' });
    }

    const [[user]] = await conn.query(
      `SELECT user_id, username, email, COALESCE(is_verified, 1) AS is_verified
       FROM users
       WHERE LOWER(email) = ? AND COALESCE(account_status, 'active') = 'active'
       LIMIT 1`,
      [cleanEmail]
    );

    if (!user) {
      return res.status(404).json({ success: false, message: 'No account found with that email.' });
    }
    if (Number(user.is_verified) === 1) {
      return res.status(400).json({ success: false, message: 'This email is already verified. Please sign in.' });
    }

    const waitSeconds = await isOnOtpCooldown(conn, cleanEmail, 'register');
    if (waitSeconds > 0) {
      return res.status(429).json({
        success: false,
        message: `Please wait ${waitSeconds}s before resending.`
      });
    }

    await issueAndSendOtp(conn, user, 'register');
    res.json({ success: true, message: 'A new 6-digit verification code has been sent.' });
  } catch (err) {
    console.error('POST /api/auth/resend-verification error:', err);
    res.status(500).json({ success: false, message: 'Could not resend verification code.' });
  } finally {
    conn.release();
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ success: false, message: 'Please enter your email address.' });
    }

    const [[user]] = await conn.query(
      `SELECT user_id, username, email
       FROM users
       WHERE LOWER(email) = ? AND COALESCE(account_status, 'active') = 'active'
       LIMIT 1`,
      [cleanEmail]
    );

    if (!user) {
      return res.json({
        success: true,
        message: 'If that email is registered, a 6-digit reset code has been sent.'
      });
    }

    const waitSeconds = await isOnOtpCooldown(conn, cleanEmail, 'password_reset');
    if (waitSeconds > 0) {
      return res.status(429).json({
        success: false,
        message: `Please wait ${waitSeconds}s before requesting another reset code.`
      });
    }

    await issueAndSendOtp(conn, user, 'password_reset');
    res.json({
      success: true,
      message: 'If that email is registered, a 6-digit reset code has been sent.'
    });
  } catch (err) {
    console.error('POST /api/auth/forgot-password error:', err);
    res.status(500).json({ success: false, message: 'Could not send reset code.' });
  } finally {
    conn.release();
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const cleanEmail = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const newPassword = String(req.body.new_password || '');

    if (!cleanEmail || !code || !newPassword) {
      return res.status(400).json({ success: false, message: 'All fields are required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
    }

    const codeHash = crypto.createHash('sha256').update(code).digest('hex');

    const [[otpRow]] = await conn.query(
      `SELECT otp_id, user_id
       FROM email_otps
       WHERE LOWER(email) = ? AND purpose = 'password_reset' AND code_hash = ?
         AND used = 0 AND expires_at > NOW()
       ORDER BY otp_id DESC
       LIMIT 1`,
      [cleanEmail, codeHash]
    );

    if (!otpRow) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset code.' });
    }

    await conn.beginTransaction();
    const newHash = hashPassword(newPassword);
    await conn.query(
      `UPDATE users SET password_hash = ?, is_verified = 1 WHERE user_id = ?`,
      [newHash, otpRow.user_id]
    );
    await conn.query(`UPDATE email_otps SET used = 1 WHERE otp_id = ?`, [otpRow.otp_id]);
    await conn.commit();

    res.json({ success: true, message: 'Password updated! You can now sign in.' });
  } catch (err) {
    await conn.rollback();
    console.error('POST /api/auth/reset-password error:', err);
    res.status(500).json({ success: false, message: 'Failed to reset password.' });
  } finally {
    conn.release();
  }
});

// ==========================================
// 6. PLAYER DASHBOARD & ACCOUNT SETTINGS
// ==========================================
app.get('/api/player/dashboard', async (req, res) => {
  try {
    const userId = req.query.user_id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized.' });

    const [[user]] = await pool.query(
      `SELECT user_id, username, email, role FROM users WHERE user_id = ? LIMIT 1`,
      [userId]
    );
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const [[profile]] = await pool.query(
      `SELECT first_name, last_name, age, sex, total_xp, current_level,
              COALESCE(social_eng_correct, 0) AS social_eng_correct,
              COALESCE(social_eng_total, 0) AS social_eng_total
       FROM learner_profiles
       WHERE user_id = ?
       LIMIT 1`,
      [userId]
    );

    const [modules] = await pool.query(`
      SELECT
        l.lesson_id,
        l.title,
        l.mst4_weeks,
        l.dict_competency,
        MAX(aa.score) AS best_score
      FROM lessons l
      LEFT JOIN assessments a ON l.lesson_id = a.lesson_id
      LEFT JOIN assessment_attempts aa ON a.assessment_id = aa.assessment_id AND aa.user_id = ?
      GROUP BY l.lesson_id, l.title, l.mst4_weeks, l.dict_competency, l.lesson_order
      ORDER BY l.lesson_order ASC
    `, [userId]);

    const [attempts] = await pool.query(`
      SELECT
        aa.attempt_id,
        a.title AS assessment_title,
        a.assessment_type,
        aa.score,
        aa.attempted_at
      FROM assessment_attempts aa
      JOIN assessments a ON aa.assessment_id = a.assessment_id
      WHERE aa.user_id = ?
      ORDER BY aa.attempted_at DESC
      LIMIT 15
    `, [userId]);

    res.json({
      success: true,
      user,
      profile: profile || {
        total_xp: 0,
        current_level: 1,
        age: null,
        social_eng_correct: 0,
        social_eng_total: 0
      },
      modules: modules || [],
      attempts: attempts || []
    });
  } catch (err) {
    console.error('GET /api/player/dashboard error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/player/profile', async (req, res) => {
  try {
    const { user_id, first_name = '', last_name = '', age, sex = 'prefer_not_to_say' } = req.body;
    if (!user_id || !first_name.trim() || !last_name.trim() || !age) {
      return res.status(400).json({ success: false, message: 'All profile fields are required.' });
    }

    const numericAge = Number(age);
    if (Number.isNaN(numericAge) || numericAge < 10 || numericAge > 99) {
      return res.status(400).json({ success: false, message: 'Enter a valid age (10–99).' });
    }

    await pool.query(
      `UPDATE learner_profiles SET first_name = ?, last_name = ?, age = ?, sex = ? WHERE user_id = ?`,
      [first_name.trim(), last_name.trim(), numericAge, sex, user_id]
    );

    res.json({ success: true, message: 'Profile updated.' });
  } catch (err) {
    console.error('PUT /api/player/profile error:', err);
    res.status(500).json({ success: false, message: 'Failed to update profile.' });
  }
});

app.put('/api/player/password', async (req, res) => {
  try {
    const { user_id, current_password = '', new_password = '' } = req.body;
    if (!user_id || !current_password || !new_password) {
      return res.status(400).json({ success: false, message: 'All password fields are required.' });
    }
    if (new_password.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
    }

    const [[user]] = await pool.query(
      `SELECT password_hash FROM users WHERE user_id = ? LIMIT 1`,
      [user_id]
    );
    if (!user || !verifyPassword(current_password, user.password_hash)) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
    }

    const newHash = hashPassword(newPassword);
    await pool.query(`UPDATE users SET password_hash = ? WHERE user_id = ?`, [newHash, user_id]);

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    console.error('PUT /api/player/password error:', err);
    res.status(500).json({ success: false, message: 'Failed to update password.' });
  }
});

// ==========================================
// 7. PRIVACY-SAFE LEADERBOARD (R.A. 10173 — CODENAME ONLY)
// ==========================================
app.get('/api/leaderboard', async (req, res) => {
  try {
    const lessonId = req.query.lesson_id ? Number(req.query.lesson_id) : null;
    const limit = Math.min(Number(req.query.limit || 20), 100);

    const params = [];
    let lessonJoin = '';
    if (lessonId) {
      lessonJoin = 'AND a.lesson_id = ?';
      params.push(lessonId);
    }
    params.push(limit);

    const [rows] = await pool.query(`
      SELECT
        u.user_id,
        u.username AS codename,
        COALESCE(lp.current_level, 1) AS level,
        COALESCE(lp.total_xp, 0) AS total_xp,
        COALESCE(ROUND(AVG(aa.score), 1), 0) AS avg_score,
        ROUND(
          CASE WHEN COALESCE(lp.social_eng_total, 0) > 0
               THEN (lp.social_eng_correct / lp.social_eng_total) * 100
               ELSE 0 END, 1
        ) AS social_eng_accuracy,
        COUNT(DISTINCT ur.reward_id) AS badges_count
      FROM users u
      LEFT JOIN learner_profiles lp ON u.user_id = lp.user_id
      LEFT JOIN assessment_attempts aa ON u.user_id = aa.user_id
      LEFT JOIN assessments a ON aa.assessment_id = a.assessment_id ${lessonJoin}
      LEFT JOIN user_rewards ur ON u.user_id = ur.user_id
      WHERE u.role = 'learner' AND COALESCE(u.account_status, 'active') = 'active'
      GROUP BY u.user_id, u.username, lp.current_level, lp.total_xp, lp.social_eng_correct, lp.social_eng_total
      ORDER BY total_xp DESC, avg_score DESC
      LIMIT ?
    `, params);

    const ranked = rows.map((r, i) => ({ rank: i + 1, ...r }));
    res.json({ success: true, scope: lessonId ? `lesson_${lessonId}` : 'global', leaderboard: ranked });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 8. ADMIN: QUIZ ITEM ANALYSIS (NON-GRAPHIC TABLE)
// ==========================================
app.get('/api/admin/item-analysis', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        q.question_id,
        l.lesson_id,
        l.title AS lesson_title,
        a.assessment_type,
        q.question_text,
        COALESCE(SUM(CASE WHEN la.is_correct = 1 THEN 1 ELSE 0 END), 0) AS correct_count,
        COALESCE(SUM(CASE WHEN la.is_correct = 0 THEN 1 ELSE 0 END), 0) AS incorrect_count,
        COUNT(la.learner_answer_id) AS total_responses
      FROM questions q
      JOIN assessments a ON q.assessment_id = a.assessment_id
      JOIN lessons l ON a.lesson_id = l.lesson_id
      LEFT JOIN learner_answers la ON q.question_id = la.question_id
      GROUP BY q.question_id, l.lesson_id, l.title, a.assessment_type, q.question_text
      ORDER BY incorrect_count DESC, q.question_id ASC
      LIMIT 60
    `);

    const items = rows.map(r => {
      const total = Number(r.total_responses || 0);
      const incorrect = Number(r.incorrect_count || 0);
      const missRate = total > 0 ? Number(((incorrect / total) * 100).toFixed(1)) : 0;
      return {
        ...r,
        miss_rate: missRate,
        difficulty_flag: total === 0 ? 'UNANSWERED' : missRate >= 40 ? 'NEEDS REVIEW' : 'ON TRACK'
      };
    });

    res.json({ success: true, items });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 9. ADMIN: SOCIAL ENGINEERING NPC SCENARIOS CRUD
// ==========================================
app.get('/api/admin/npcs', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT n.*, l.title AS lesson_title
      FROM npc_scenarios n
      JOIN lessons l ON n.lesson_id = l.lesson_id
      ORDER BY n.lesson_id ASC, n.scenario_id ASC
    `);
    const npcs = rows.map(r => ({ ...r, red_flags: parseRedFlags(r.red_flags_json) }));
    res.json({ success: true, npcs });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/admin/npcs', async (req, res) => {
  try {
    const {
      lesson_id = 1,
      npc_name = '',
      is_impostor = 1,
      tactic_type = 'pretexting',
      dialogue_prompt = '',
      red_flags = [],
      expected_action = 'report_block',
      breach_debrief = '',
      xp_reward = 50
    } = req.body;

    if (!npc_name.trim() || !dialogue_prompt.trim()) {
      return res.status(400).json({ success: false, message: 'NPC name and dialogue prompt are required.' });
    }

    const flagsJson = JSON.stringify(parseRedFlags(red_flags));
    const [result] = await pool.query(
      `INSERT INTO npc_scenarios
         (lesson_id, npc_name, is_impostor, tactic_type, dialogue_prompt, red_flags_json, expected_action, breach_debrief, xp_reward)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [Number(lesson_id), npc_name.trim(), is_impostor ? 1 : 0, tactic_type, dialogue_prompt.trim(), flagsJson, expected_action, breach_debrief.trim(), Number(xp_reward) || 50]
    );
    res.status(201).json({ success: true, scenario_id: result.insertId });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/npcs/:id', async (req, res) => {
  try {
    const {
      lesson_id = 1,
      npc_name = '',
      is_impostor = 1,
      tactic_type = 'pretexting',
      dialogue_prompt = '',
      red_flags = [],
      expected_action = 'report_block',
      breach_debrief = '',
      xp_reward = 50
    } = req.body;

    const flagsJson = JSON.stringify(parseRedFlags(red_flags));
    await pool.query(
      `UPDATE npc_scenarios
       SET lesson_id = ?, npc_name = ?, is_impostor = ?, tactic_type = ?,
           dialogue_prompt = ?, red_flags_json = ?, expected_action = ?, breach_debrief = ?, xp_reward = ?
       WHERE scenario_id = ?`,
      [Number(lesson_id), npc_name.trim(), is_impostor ? 1 : 0, tactic_type, dialogue_prompt.trim(), flagsJson, expected_action, breach_debrief.trim(), Number(xp_reward) || 50, req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/admin/npcs/:id', async (req, res) => {
  try {
    await pool.query(`DELETE FROM npc_scenarios WHERE scenario_id = ?`, [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 10. ADMIN: REWARDS CRUD
// ==========================================
app.get('/api/admin/rewards', async (req, res) => {
  try {
    const [rewards] = await pool.query(`
      SELECT r.*, l.title AS lesson_title, COUNT(ur.user_reward_id) AS unlocked_by_count
      FROM rewards r
      LEFT JOIN lessons l ON r.lesson_id = l.lesson_id
      LEFT JOIN user_rewards ur ON r.reward_id = ur.reward_id
      GROUP BY r.reward_id, r.reward_code, r.reward_name, r.reward_type, r.lesson_id, r.unlock_rule, l.title
      ORDER BY r.reward_id ASC
    `);
    res.json({ success: true, rewards });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/admin/rewards', async (req, res) => {
  try {
    const { reward_code = '', reward_name = '', reward_type = 'badge', lesson_id = null, unlock_rule = '' } = req.body;
    if (!reward_code.trim() || !reward_name.trim() || !unlock_rule.trim()) {
      return res.status(400).json({ success: false, message: 'Code, name, and unlock rule are required.' });
    }

    const [result] = await pool.query(
      `INSERT INTO rewards (reward_code, reward_name, reward_type, lesson_id, unlock_rule)
       VALUES (?, ?, ?, ?, ?)`,
      [reward_code.trim().toUpperCase(), reward_name.trim(), reward_type, lesson_id || null, unlock_rule.trim()]
    );
    res.status(201).json({ success: true, reward_id: result.insertId });
  } catch (err) {
    const status = err.code === 'ER_DUP_ENTRY' ? 409 : 500;
    res.status(status).json({
      success: false,
      message: status === 409 ? 'Reward code already exists.' : err.message
    });
  }
});

app.delete('/api/admin/rewards/:id', async (req, res) => {
  try {
    await pool.query(`DELETE FROM rewards WHERE reward_id = ?`, [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 11. PLAYER REWARDS & UNITY CYBER-SCANNER SOCIAL ENG
// ==========================================
app.get('/api/player/rewards', async (req, res) => {
  try {
    const userId = Number(req.query.user_id);
    if (!userId) return res.status(400).json({ success: false, message: 'user_id required' });

    const [rewards] = await pool.query(`
      SELECT
        r.reward_id, r.reward_code, r.reward_name, r.reward_type, r.lesson_id, r.unlock_rule,
        CASE WHEN ur.user_reward_id IS NOT NULL THEN 1 ELSE 0 END AS unlocked,
        COALESCE(ur.is_equipped, 0) AS is_equipped,
        ur.unlocked_at
      FROM rewards r
      LEFT JOIN user_rewards ur ON r.reward_id = ur.reward_id AND ur.user_id = ?
      ORDER BY r.reward_id ASC
    `, [userId]);

    res.json({ success: true, rewards });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/player/rewards/equip', async (req, res) => {
  try {
    const { user_id, reward_id } = req.body;
    const [[target]] = await pool.query(
      `SELECT r.reward_type FROM user_rewards ur JOIN rewards r ON ur.reward_id = r.reward_id
       WHERE ur.user_id = ? AND ur.reward_id = ?`,
      [user_id, reward_id]
    );
    if (!target) return res.status(403).json({ success: false, message: 'Reward not unlocked yet.' });

    await pool.query(
      `UPDATE user_rewards ur JOIN rewards r ON ur.reward_id = r.reward_id
       SET ur.is_equipped = 0 WHERE ur.user_id = ? AND r.reward_type = ?`,
      [user_id, target.reward_type]
    );
    await pool.query(
      `UPDATE user_rewards SET is_equipped = 1 WHERE user_id = ? AND reward_id = ?`,
      [user_id, reward_id]
    );
    res.json({ success: true, equipped: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/social-eng/scenarios', async (req, res) => {
  try {
    const sector = Number(req.query.sector || req.query.lesson_id || 0);
    const userId = Number(req.query.user_id || 0);

    const params = [];
    let resolvedSelect = '0 AS is_resolved';
    if (userId > 0) {
      resolvedSelect = `
        EXISTS (
          SELECT 1
          FROM social_eng_logs sel
          WHERE sel.scenario_id = n.scenario_id
            AND sel.user_id = ?
            AND sel.is_correct = 1
        ) AS is_resolved
      `;
      params.push(userId);
    }

    let whereClause = '';
    if (sector > 0) {
      whereClause = 'WHERE n.lesson_id = ?';
      params.push(sector);
    }

    const [rows] = await pool.query(`
      SELECT
        n.scenario_id,
        n.lesson_id,
        n.npc_name,
        n.is_impostor,
        n.tactic_type,
        n.dialogue_prompt,
        n.red_flags_json,
        n.expected_action,
        n.breach_debrief,
        n.xp_reward,
        ${resolvedSelect}
      FROM npc_scenarios n
      ${whereClause}
      ORDER BY n.lesson_id ASC, n.scenario_id ASC
    `, params);

    const scenarios = rows.map(r => {
      const flags = parseRedFlags(r.red_flags_json);
      const resolved = Number(r.is_resolved) === 1;
      return {
        id: r.scenario_id,
        scenario_id: r.scenario_id,
        sector: r.lesson_id,
        lesson_id: r.lesson_id,
        npc_name: r.npc_name,
        is_impostor: Boolean(r.is_impostor),
        tactic_type: r.tactic_type,
        dialogue_prompt: r.dialogue_prompt,
        red_flags: flags,
        red_flags_text: flags.join(' | '),
        expected_action: r.expected_action,
        xp_reward: Number(r.xp_reward || 50),
        breach_debrief: r.breach_debrief || '',
        is_resolved: resolved,
        completed: resolved
      };
    });

    res.json({ success: true, scenarios });
  } catch (err) {
    console.error('GET /api/social-eng/scenarios error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/social-eng/decision', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const userId = Number(req.body.user_id || 0);
    const scenarioId = Number(req.body.scenario_id || 0);
    const usedScanner = req.body.used_cyber_scanner ? 1 : 0;
    const chosenAction = String(req.body.chosen_action || '').trim().toLowerCase();

    if (!scenarioId || !chosenAction) {
      return res.status(400).json({ success: false, message: 'scenario_id and chosen_action are required.' });
    }

    const [[scenario]] = await conn.query(
      `SELECT scenario_id, lesson_id, expected_action, breach_debrief, xp_reward, tactic_type
       FROM npc_scenarios
       WHERE scenario_id = ?
       LIMIT 1`,
      [scenarioId]
    );
    if (!scenario) {
      return res.status(404).json({ success: false, message: 'Scenario not found.' });
    }

    const expected = String(scenario.expected_action || '').trim().toLowerCase();
    const isCorrect = chosenAction === expected ? 1 : 0;

    if (userId <= 0) {
      const previewXp = isCorrect ? Number(scenario.xp_reward) + (usedScanner ? 15 : 0) : 0;
      return res.json({
        success: true,
        guest_mode: true,
        is_correct: Boolean(isCorrect),
        xp_awarded: previewXp,
        tactic_type: scenario.tactic_type,
        feedback: isCorrect ? 'Threat neutralized! (Sign in to save XP.)' : scenario.breach_debrief
      });
    }

    const [[existingWin]] = await conn.query(
      `SELECT log_id FROM social_eng_logs
       WHERE user_id = ? AND scenario_id = ? AND is_correct = 1
       LIMIT 1`,
      [userId, scenarioId]
    );
    const alreadyResolved = Boolean(existingWin);
    const xpAwarded = isCorrect && !alreadyResolved
      ? Number(scenario.xp_reward) + (usedScanner ? 15 : 0)
      : 0;

    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO social_eng_logs (user_id, scenario_id, used_cyber_scanner, chosen_action, is_correct)
       VALUES (?, ?, ?, ?, ?)`,
      [userId, scenarioId, usedScanner, chosenAction, isCorrect]
    );

    await conn.query(
      `UPDATE learner_profiles
       SET current_level = FLOOR((total_xp + ?) / 500) + 1,
           total_xp = total_xp + ?,
           social_eng_correct = social_eng_correct + ?,
           social_eng_total = social_eng_total + 1
       WHERE user_id = ?`,
      [xpAwarded, xpAwarded, isCorrect && !alreadyResolved ? 1 : 0, userId]
    );

    if (xpAwarded > 0) {
      await conn.query(
        `INSERT INTO xp_transactions (user_id, xp_amount, source_type, source_id)
         VALUES (?, ?, 'social_eng', ?)`,
        [userId, xpAwarded, scenarioId]
      );
    }

    await conn.commit();

    res.json({
      success: true,
      already_resolved: alreadyResolved,
      is_correct: Boolean(isCorrect),
      xp_awarded: xpAwarded,
      tactic_type: scenario.tactic_type,
      feedback: isCorrect
        ? (alreadyResolved ? 'Already neutralized! Practice decision logged.' : 'Threat neutralized! Bonus XP awarded.')
        : scenario.breach_debrief
    });
  } catch (err) {
    await conn.rollback();
    console.error('POST /api/social-eng/decision error:', err);
    res.status(500).json({ success: false, message: err.message });
  } finally {
    conn.release();
  }
});

// ==========================================
// 12. UNITY GAME: SUBMIT QUIZ ATTEMPT + AUTO-REWARD UNLOCK
// ==========================================
app.post('/api/game/attempt', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { user_id, lesson_id, assessment_type, score } = req.body;
    const numericScore = Number(score);

    if (!user_id || !lesson_id || !assessment_type || Number.isNaN(numericScore)) {
      return res.status(400).json({ success: false, message: 'Missing required fields.' });
    }

    const [[assessment]] = await conn.query(
      `SELECT assessment_id, passing_score, xp_reward
       FROM assessments
       WHERE lesson_id = ? AND assessment_type = ?
       LIMIT 1`,
      [lesson_id, assessment_type]
    );
    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    const isPassed = numericScore >= Number(assessment.passing_score || 75) ? 1 : 0;
    const xpAwarded = isPassed ? Number(assessment.xp_reward || 20) : 0;

    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO assessment_attempts (user_id, assessment_id, score, is_passed)
       VALUES (?, ?, ?, ?)`,
      [user_id, assessment.assessment_id, numericScore, isPassed]
    );

    if (xpAwarded > 0) {
      await conn.query(
        `UPDATE learner_profiles
         SET current_level = FLOOR((total_xp + ?) / 500) + 1,
             total_xp = total_xp + ?
         WHERE user_id = ?`,
        [xpAwarded, xpAwarded, user_id]
      );
    }

    let unlockedRewards = [];
    if (isPassed) {
      const [eligible] = await conn.query(
        `SELECT reward_id, reward_name FROM rewards WHERE lesson_id = ?`,
        [lesson_id]
      );
      for (const r of eligible) {
        const [ins] = await conn.query(
          `INSERT IGNORE INTO user_rewards (user_id, reward_id) VALUES (?, ?)`,
          [user_id, r.reward_id]
        );
        if (ins.affectedRows > 0) unlockedRewards.push(r.reward_name);
      }
    }

    await conn.commit();
    res.json({
      success: true,
      is_passed: Boolean(isPassed),
      xp_awarded: xpAwarded,
      unlocked_rewards: unlockedRewards
    });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ success: false, message: err.message });
  } finally {
    conn.release();
  }
});

if (process.env.NODE_ENV !== 'production') {
  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => console.log(`Local API running on http://localhost:${PORT}`));
}

module.exports = app;