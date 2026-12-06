const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');

const IST_TIMEZONE = 'Asia/Kolkata';

function formatDueIST(iso) {
  if (!iso) return 'Today';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Today';
  return d.toLocaleString('en-IN', {
    timeZone: IST_TIMEZONE,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

function createSqliteCloudDb(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS recipient (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      email TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      whatsapp_opt_in INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      due_at TEXT,
      completed INTEGER NOT NULL DEFAULT 0,
      email_enabled INTEGER NOT NULL DEFAULT 1,
      whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      sent_at TEXT,
      delivery_key TEXT
    );
  `);

  function rowToTask(row) {
    return {
      id: row.id,
      title: row.title,
      dueAt: row.due_at || null,
      completed: Boolean(row.completed),
      cloudChannels: {
        email: Boolean(row.email_enabled),
        whatsapp: Boolean(row.whatsapp_enabled)
      },
      updatedAt: row.updated_at,
      sentAt: row.sent_at || null,
      deliveryKey: row.delivery_key || null
    };
  }

  return {
    read() {
      const rec = db.prepare('SELECT email, whatsapp, whatsapp_opt_in FROM recipient WHERE id = 1').get();
      const rows = db.prepare('SELECT * FROM tasks').all();
      const tasksMap = {};
      for (const row of rows) tasksMap[row.id] = rowToTask(row);
      return {
        recipient: rec
          ? { email: rec.email, whatsapp: rec.whatsapp, whatsappOptIn: Boolean(rec.whatsapp_opt_in) }
          : { email: '', whatsapp: '', whatsappOptIn: false },
        tasks: tasksMap
      };
    },

    upsertSync({ tasks = [], recipient = {} }) {
      if (recipient && typeof recipient === 'object') {
        const email = typeof recipient.email === 'string' ? recipient.email.trim() : '';
        const whatsapp = typeof recipient.whatsapp === 'string' ? recipient.whatsapp.trim() : '';
        const optIn = recipient.whatsappOptIn ? 1 : 0;
        db.prepare(`
          INSERT INTO recipient (id, email, whatsapp, whatsapp_opt_in)
          VALUES (1, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            email = excluded.email,
            whatsapp = excluded.whatsapp,
            whatsapp_opt_in = excluded.whatsapp_opt_in
        `).run(email, whatsapp, optIn);
      }

      const selectStmt = db.prepare('SELECT updated_at, sent_at, delivery_key FROM tasks WHERE id = ?');
      const upsertStmt = db.prepare(`
        INSERT INTO tasks (id, title, due_at, completed, email_enabled, whatsapp_enabled, updated_at, sent_at, delivery_key)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          due_at = excluded.due_at,
          completed = excluded.completed,
          email_enabled = excluded.email_enabled,
          whatsapp_enabled = excluded.whatsapp_enabled,
          updated_at = excluded.updated_at
      `);

      for (const incoming of tasks) {
        if (!incoming || !incoming.id || !incoming.title) continue;
        const existing = selectStmt.get(String(incoming.id));
        const incTime = new Date(incoming.updatedAt || 0).getTime();
        const exTime = existing ? new Date(existing.updated_at || 0).getTime() : -1;
        if (!existing || incTime >= exTime) {
          upsertStmt.run(
            String(incoming.id),
            String(incoming.title).slice(0, 200),
            incoming.dueAt || null,
            incoming.completed ? 1 : 0,
            incoming.cloudChannels?.email !== false ? 1 : 0,
            incoming.cloudChannels?.whatsapp ? 1 : 0,
            incoming.updatedAt || new Date().toISOString(),
            existing?.sent_at || null,
            existing?.delivery_key || null
          );
        }
      }

      return db.prepare('SELECT * FROM tasks').all().map(rowToTask);
    },

    markCompleted(id) {
      const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(String(id));
      if (!existing) return null;
      const nowIso = new Date().toISOString();
      db.prepare('UPDATE tasks SET completed = 1, updated_at = ? WHERE id = ?').run(nowIso, String(id));
      return rowToTask(db.prepare('SELECT * FROM tasks WHERE id = ?').get(String(id)));
    },

    claimDueTasks(nowMs = Date.now()) {
      const recRow = db.prepare('SELECT email, whatsapp, whatsapp_opt_in FROM recipient WHERE id = 1').get();
      const recipient = recRow
        ? { email: recRow.email, whatsapp: recRow.whatsapp, whatsappOptIn: Boolean(recRow.whatsapp_opt_in) }
        : { email: '', whatsapp: '', whatsappOptIn: false };

      const candidates = db
        .prepare('SELECT * FROM tasks WHERE completed = 0 AND sent_at IS NULL AND delivery_key IS NULL AND due_at IS NOT NULL')
        .all();

      const claimStmt = db.prepare('UPDATE tasks SET delivery_key = ? WHERE id = ? AND delivery_key IS NULL AND sent_at IS NULL AND completed = 0');
      const claimed = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of candidates) {
          const dueMs = new Date(row.due_at).getTime();
          if (Number.isNaN(dueMs) || dueMs > nowMs) continue;
          const key = crypto.randomUUID();
          const info = claimStmt.run(key, row.id);
          if (info.changes === 1) {
            claimed.push({
              task: { ...rowToTask(row), deliveryKey: key },
              recipient
            });
          }
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return claimed;
    },

    finalizeDelivery(id, { ok }) {
      if (ok) {
        db.prepare('UPDATE tasks SET sent_at = ? WHERE id = ?').run(new Date().toISOString(), String(id));
      } else {
        db.prepare('UPDATE tasks SET delivery_key = NULL WHERE id = ? AND sent_at IS NULL').run(String(id));
      }
    },

    close() {
      db.close();
    }
  };
}

function createJsonCloudDb(dbPath) {
  function read() {
    try {
      if (!fs.existsSync(dbPath)) return { tasks: {}, recipient: {} };
      return JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    } catch {
      return { tasks: {}, recipient: {} };
    }
  }

  function write(data) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const tmp = `${dbPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, dbPath);
    return data;
  }

  return {
    read,
    upsertSync({ tasks = [], recipient = {} }) {
      const db = read();
      if (recipient && typeof recipient === 'object') {
        db.recipient = {
          email: typeof recipient.email === 'string' ? recipient.email.trim() : '',
          whatsapp: typeof recipient.whatsapp === 'string' ? recipient.whatsapp.trim() : '',
          whatsappOptIn: Boolean(recipient.whatsappOptIn)
        };
      }
      for (const incoming of tasks) {
        if (!incoming || !incoming.id || !incoming.title) continue;
        const existing = db.tasks[incoming.id];
        const incTime = new Date(incoming.updatedAt || 0).getTime();
        const exTime = existing ? new Date(existing.updatedAt || 0).getTime() : -1;
        if (!existing || incTime >= exTime) {
          db.tasks[incoming.id] = {
            id: String(incoming.id),
            title: String(incoming.title).slice(0, 200),
            dueAt: incoming.dueAt || null,
            completed: Boolean(incoming.completed),
            cloudChannels: {
              email: incoming.cloudChannels?.email !== false,
              whatsapp: Boolean(incoming.cloudChannels?.whatsapp)
            },
            updatedAt: incoming.updatedAt || new Date().toISOString(),
            sentAt: existing?.sentAt || null,
            deliveryKey: existing?.deliveryKey || null
          };
        }
      }
      write(db);
      return Object.values(db.tasks);
    },

    markCompleted(id) {
      const db = read();
      const task = db.tasks[id];
      if (!task) return null;
      task.completed = true;
      task.updatedAt = new Date().toISOString();
      write(db);
      return task;
    },

    claimDueTasks(nowMs = Date.now()) {
      const db = read();
      const claimed = [];
      for (const task of Object.values(db.tasks)) {
        if (task.completed || task.sentAt || task.deliveryKey || !task.dueAt) continue;
        const dueMs = new Date(task.dueAt).getTime();
        if (Number.isNaN(dueMs) || dueMs > nowMs) continue;
        task.deliveryKey = crypto.randomUUID();
        claimed.push({ task: { ...task }, recipient: { ...db.recipient } });
      }
      if (claimed.length > 0) write(db);
      return claimed;
    },

    finalizeDelivery(id, { ok }) {
      const db = read();
      const task = db.tasks[id];
      if (!task) return;
      if (ok) task.sentAt = new Date().toISOString();
      else task.deliveryKey = null;
      write(db);
    },

    close() {}
  };
}

function createCloudDb(dbPath) {
  if (String(dbPath).endsWith('.json')) {
    return createJsonCloudDb(dbPath);
  }
  try {
    return createSqliteCloudDb(dbPath);
  } catch {
    return createJsonCloudDb(dbPath);
  }
}

async function sendEmailViaResend({ to, subject, text }, { env = process.env, fetchFn = globalThis.fetch } = {}) {
  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM || 'DeskMate <reminders@example.com>';
  const endpoint = env.EMAIL_API_URL || 'https://api.resend.com/emails';
  if (!apiKey || !to) return { ok: false, skipped: true, reason: 'RESEND_API_KEY or recipient email missing.' };

  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from, to: [to], subject, text })
  });
  return { ok: res.ok, status: res.status };
}

async function sendOfficialWhatsapp({ to, taskTitle, dueLabel }, { env = process.env, fetchFn = globalThis.fetch } = {}) {
  const token = env.WHATSAPP_TOKEN;
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID;
  const templateName = env.WHATSAPP_TEMPLATE_NAME || 'deskmate_reminder_ist';
  if (!token || !phoneId || !to) {
    return { ok: false, skipped: true, reason: 'Official WhatsApp Cloud API credentials or number missing.' };
  }

  const res = await fetchFn(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: 'en' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: taskTitle.slice(0, 120) },
              { type: 'text', text: dueLabel }
            ]
          }
        ]
      }
    })
  });
  return { ok: res.ok, status: res.status };
}

async function runDueReminderSweep(db, deps = {}) {
  const claimed = db.claimDueTasks(deps.nowMs || Date.now());
  const results = [];

  for (const { task, recipient } of claimed) {
    const dueLabel = `${formatDueIST(task.dueAt)} IST`;
    let anySent = false;

    if (task.cloudChannels.email && recipient.email) {
      const emailRes = await (deps.sendEmail || sendEmailViaResend)(
        {
          to: recipient.email,
          subject: `DeskMate Reminder: ${task.title}`,
          text: `Reminder (${dueLabel}): ${task.title}`
        },
        deps
      );
      if (emailRes.ok) anySent = true;
    }

    if (task.cloudChannels.whatsapp && recipient.whatsappOptIn && recipient.whatsapp) {
      const waRes = await (deps.sendWhatsapp || sendOfficialWhatsapp)(
        { to: recipient.whatsapp, taskTitle: task.title, dueLabel },
        deps
      );
      if (waRes.ok) anySent = true;
    }

    db.finalizeDelivery(task.id, { ok: anySent });
    results.push({ id: task.id, sent: anySent });
  }

  return results;
}

function isAuthorized(authHeader, secret) {
  if (!secret || typeof authHeader !== 'string') return false;
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isValidTaskId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
}

function createCloudServer({
  dbPath = path.join(__dirname, 'cloud-db.sqlite'),
  secret = process.env.DESKMATE_CLOUD_SECRET || '',
  env = process.env
} = {}) {
  const db = createCloudDb(dbPath);

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = reqUrl.pathname;

    if (req.method === 'GET' && pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, configured: Boolean(secret), timezone: IST_TIMEZONE }));
      return;
    }

    if (!secret) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Server secret DESKMATE_CLOUD_SECRET is not configured.' }));
      return;
    }

    if (!isAuthorized(req.headers.authorization || '', secret)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/tasks') {
      const data = db.read();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ tasks: Object.values(data.tasks) }));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/tasks/sync') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 262144) req.destroy();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          if (parsed.tasks && !Array.isArray(parsed.tasks)) {
            throw new Error('Invalid tasks array');
          }
          const cleanTasks = (parsed.tasks || []).filter((t) => t && isValidTaskId(t.id) && typeof t.title === 'string');
          const tasks = db.upsertSync({ tasks: cleanTasks, recipient: parsed.recipient });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, timezone: IST_TIMEZONE, tasks }));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
        }
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/sweep') {
      const results = await runDueReminderSweep(db, { env });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, results }));
      return;
    }

    const completeMatch = req.method === 'POST' && pathname.match(/^\/api\/tasks\/([^/]+)\/complete$/);
    if (completeMatch) {
      const id = decodeURIComponent(completeMatch[1]);
      if (!isValidTaskId(id)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid task id' }));
        return;
      }
      const task = db.markCompleted(id);
      res.writeHead(task ? 200 : 404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(task ? { ok: true, task } : { error: 'Not found' }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  return { server, db };
}

if (require.main === module) {
  const port = Number.parseInt(process.env.PORT || '8787', 10);
  const host = process.env.HOST || '127.0.0.1';
  const sweepMs = Number.parseInt(process.env.SWEEP_INTERVAL_MS || '15000', 10);
  const { server, db } = createCloudServer({
    dbPath: process.env.CLOUD_DB_PATH || path.join(__dirname, 'cloud-db.sqlite'),
    secret: process.env.DESKMATE_CLOUD_SECRET || ''
  });
  setInterval(() => {
    runDueReminderSweep(db).catch(() => {});
  }, sweepMs);
  server.listen(port, host);
}

module.exports = {
  createCloudDb,
  createCloudServer,
  runDueReminderSweep,
  sendEmailViaResend,
  sendOfficialWhatsapp,
  formatDueIST
};
