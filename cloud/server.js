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

function createCloudDb(dbPath) {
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
      if (ok) {
        task.sentAt = new Date().toISOString();
      } else {
        task.deliveryKey = null;
      }
      write(db);
    }
  };
}

async function sendEmailViaResend({ to, subject, text }, { env = process.env, fetchFn = globalThis.fetch } = {}) {
  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM || 'DeskMate <reminders@example.com>';
  if (!apiKey || !to) return { ok: false, skipped: true, reason: 'RESEND_API_KEY or recipient email missing.' };

  const res = await fetchFn('https://api.resend.com/emails', {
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

function createCloudServer({ dbPath = path.join(__dirname, 'cloud-db.json'), secret = process.env.DESKMATE_CLOUD_SECRET || '' } = {}) {
  const db = createCloudDb(dbPath);

  const server = http.createServer((req, res) => {
    if (secret) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${secret}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
    }

    if (req.method === 'GET' && req.url === '/api/tasks') {
      const data = db.read();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ tasks: Object.values(data.tasks) }));
      return;
    }

    if (req.method === 'POST' && req.url === '/api/tasks/sync') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 262144) req.destroy();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const tasks = db.upsertSync(parsed);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, timezone: IST_TIMEZONE, tasks }));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
        }
      });
      return;
    }

    const completeMatch = req.method === 'POST' && req.url?.match(/^\/api\/tasks\/([^/]+)\/complete$/);
    if (completeMatch) {
      const task = db.markCompleted(decodeURIComponent(completeMatch[1]));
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
  const { server, db } = createCloudServer({
    dbPath: process.env.CLOUD_DB_PATH || path.join(__dirname, 'cloud-db.json'),
    secret: process.env.DESKMATE_CLOUD_SECRET || ''
  });
  setInterval(() => {
    runDueReminderSweep(db).catch(() => {});
  }, 30000);
  server.listen(port, '127.0.0.1');
}

module.exports = {
  createCloudDb,
  createCloudServer,
  runDueReminderSweep,
  sendEmailViaResend,
  sendOfficialWhatsapp,
  formatDueIST
};
