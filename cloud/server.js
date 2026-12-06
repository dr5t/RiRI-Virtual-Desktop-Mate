const crypto = require('node:crypto');
const dns = require('node:dns');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const path = require('node:path');

const MAX_BODY_BYTES = 65536;
const MAX_TASKS_PER_USER = 100;
const CLAIM_LEASE_MS = 120_000;
const PROVIDER_TIMEOUT_MS = 8000;
const MAX_RATE_LIMIT_BUCKETS = 2048;
const MIN_DUE_MS = Date.parse('2020-01-01T00:00:00.000Z');
const MAX_FUTURE_MS = 2 * 366 * 24 * 60 * 60 * 1000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_SYNC_KEYS = new Set(['timezone', 'recipient', 'tasks']);
const ALLOWED_RECIPIENT_KEYS = new Set(['email', 'whatsapp', 'whatsappOptIn']);
const ALLOWED_TASK_KEYS = new Set(['id', 'title', 'dueAt', 'completed', 'cloudChannels', 'updatedAt']);
const ALLOWED_CHANNEL_KEYS = new Set(['email', 'whatsapp']);

function getDatabaseSync() {
  const originalEmit = process.emitWarning;
  process.emitWarning = (warning, ...args) => {
    const msg = typeof warning === 'string' ? warning : warning?.message || '';
    if (msg.includes('SQLite is an experimental feature')) return;
    return originalEmit.call(process, warning, ...args);
  };
  try {
    return require('node:sqlite').DatabaseSync;
  } finally {
    process.emitWarning = originalEmit;
  }
}

function hasControlChars(value) {
  return typeof value === 'string' && /[\x00-\x1f\x7f]/.test(value);
}

function hasHeaderBreak(value) {
  return typeof value === 'string' && /[\r\n\0]/.test(value);
}

function isValidTaskId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
}

function isValidEmailAddress(email) {
  if (typeof email !== 'string') return false;
  if (!email) return true;
  if (email.length > 254 || hasHeaderBreak(email) || hasControlChars(email)) return false;
  return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email);
}

function isValidWhatsappNumber(phone) {
  if (typeof phone !== 'string') return false;
  if (!phone) return true;
  if (hasHeaderBreak(phone) || hasControlChars(phone)) return false;
  return /^\+[1-9]\d{6,14}$/.test(phone);
}

function isValidDueIso(dueAt) {
  if (dueAt === null || dueAt === undefined || dueAt === '') return true;
  if (typeof dueAt !== 'string' || dueAt.length > 64 || hasControlChars(dueAt)) return false;
  const ms = Date.parse(dueAt);
  if (!Number.isFinite(ms)) return false;
  if (ms < MIN_DUE_MS || ms > Date.now() + MAX_FUTURE_MS) return false;
  return true;
}

function parsePendingClaimMs(sentAt) {
  if (typeof sentAt !== 'string' || !sentAt.startsWith('pending:')) return Number.NaN;
  return Number(sentAt.slice(8));
}

function isClaimAvailable(sentAt, nowMs) {
  if (!sentAt) return true;
  const claimMs = parsePendingClaimMs(sentAt);
  return Number.isFinite(claimMs) && claimMs <= nowMs - CLAIM_LEASE_MS;
}

function isBlockedHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|0\.|22[4-9]\.|2[3-5]\d\.)/.test(host)) {
    return true;
  }
  if (host === '::1' || host === '::' || /^(fc|fd|fe[89ab]|ff|::ffff:)/i.test(host)) {
    return true;
  }
  if (/^0[0-7]/.test(host) && net.isIP(host) === 0 && /^[0-9.]+$/.test(host)) return true;
  return false;
}

function validateProviderUrl(rawUrl, { allowLocalTestProvider = false } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || hasControlChars(rawUrl) || rawUrl.includes('\\')) {
    return { ok: false, reason: 'Blocked invalid provider URL.' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Blocked malformed provider URL.' };
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.hash !== '') {
    return { ok: false, reason: 'Blocked provider URL containing credentials or fragment.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (allowLocalTestProvider && (host === '127.0.0.1' || host === 'localhost' || host === '::1')) {
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return {
        ok: true,
        url: parsed.toString(),
        host,
        isLocalTest: true,
        resolvedAddress: host === '::1' ? '::1' : '127.0.0.1',
        resolvedFamily: host === '::1' ? 6 : 4
      };
    }
    return { ok: false, reason: 'Blocked local provider protocol.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Provider URL must use HTTPS.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, reason: 'Blocked non-standard provider port.' };
  }
  if (isBlockedHostname(host)) {
    return { ok: false, reason: 'Blocked private or metadata provider host.' };
  }
  const ipFamily = net.isIP(host);
  return {
    ok: true,
    url: parsed.toString(),
    host,
    isLocalTest: false,
    resolvedAddress: ipFamily ? host : '',
    resolvedFamily: ipFamily || 0
  };
}

async function resolveAndCheckProviderUrl(
  rawUrl,
  { allowLocalTestProvider = false, lookupFn = dns.promises.lookup } = {}
) {
  const checked = validateProviderUrl(rawUrl, { allowLocalTestProvider });
  if (!checked.ok || checked.isLocalTest || net.isIP(checked.host) !== 0) {
    return checked;
  }
  try {
    const records = await lookupFn(checked.host, { all: true });
    if (!Array.isArray(records) || records.length === 0) {
      return { ok: false, reason: 'Provider hostname did not resolve.' };
    }
    for (const rec of records) {
      if (isBlockedHostname(rec?.address)) {
        return { ok: false, reason: 'Blocked private or metadata DNS resolution.' };
      }
    }
    const primary = records[0];
    const family = primary.family === 6 || net.isIP(primary.address) === 6 ? 6 : 4;
    return {
      ...checked,
      resolvedAddress: primary.address,
      resolvedFamily: family
    };
  } catch {
    return { ok: false, reason: 'Provider DNS lookup failed.' };
  }
}

function postJsonPinned({ url, headers, body, signal, resolvedAddress, resolvedFamily, fetchFn = globalThis.fetch }) {
  if (fetchFn !== globalThis.fetch) {
    return fetchFn(url, {
      method: 'POST',
      redirect: 'manual',
      signal,
      headers,
      body,
      resolvedAddress,
      resolvedFamily
    });
  }
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === 'https:' ? https : http;
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
    const pinnedLookup = (_hostname, opts, cb) => {
      if (typeof opts === 'function') {
        return opts(null, resolvedAddress, resolvedFamily);
      }
      if (opts && opts.all) {
        return cb(null, [{ address: resolvedAddress, family: resolvedFamily }]);
      }
      return cb(null, resolvedAddress, resolvedFamily);
    };
    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: {
          ...headers,
          'Content-Length': Buffer.byteLength(body)
        },
        servername: parsed.protocol === 'https:' ? parsed.hostname : undefined,
        lookup: resolvedAddress ? pinnedLookup : undefined,
        signal
      },
      (res) => {
        res.resume();
        const status = res.statusCode || 500;
        resolve({ ok: status >= 200 && status < 300, status });
      }
    );
    req.on('error', (err) => reject(err));
    req.end(body);
  });
}

function inspectObjectKeys(obj, allowedKeys, label) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return `${label} must be an object.`;
  }
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) return `Rejected forbidden key in ${label}.`;
    if (!allowedKeys.has(key)) return `Unexpected field in ${label}: ${key}.`;
  }
  return null;
}

function containsPrototypePollutionKey(rawJson) {
  return /"(?:__proto__|constructor|prototype)"\s*:/.test(rawJson);
}

function validateSyncPayload(payload) {
  const rootErr = inspectObjectKeys(payload, ALLOWED_SYNC_KEYS, 'payload');
  if (rootErr) return { ok: false, status: 400, error: rootErr };

  if (payload.timezone !== undefined && (typeof payload.timezone !== 'string' || payload.timezone.length > 64 || hasControlChars(payload.timezone))) {
    return { ok: false, status: 400, error: 'Invalid timezone.' };
  }

  let recipient = null;
  if (payload.recipient !== undefined) {
    const recErr = inspectObjectKeys(payload.recipient, ALLOWED_RECIPIENT_KEYS, 'recipient');
    if (recErr) return { ok: false, status: 400, error: recErr };
    const email = String(payload.recipient.email || '').trim();
    const whatsapp = String(payload.recipient.whatsapp || '').trim();
    if (!isValidEmailAddress(email)) {
      return { ok: false, status: 400, error: 'Invalid recipient email address.' };
    }
    if (!isValidWhatsappNumber(whatsapp)) {
      return { ok: false, status: 400, error: 'Invalid WhatsApp E.164 phone number.' };
    }
    if (payload.recipient.whatsappOptIn !== undefined && typeof payload.recipient.whatsappOptIn !== 'boolean') {
      return { ok: false, status: 400, error: 'whatsappOptIn must be boolean.' };
    }
    recipient = {
      email,
      whatsapp,
      whatsappOptIn: Boolean(payload.recipient.whatsappOptIn)
    };
  }

  if (payload.tasks !== undefined && !Array.isArray(payload.tasks)) {
    return { ok: false, status: 400, error: 'tasks must be an array.' };
  }

  const incomingTasks = Array.isArray(payload.tasks) ? payload.tasks : [];
  if (incomingTasks.length > MAX_TASKS_PER_USER) {
    return { ok: false, status: 400, error: `Maximum ${MAX_TASKS_PER_USER} tasks per sync.` };
  }

  const sanitizedTasks = [];
  for (const item of incomingTasks) {
    const taskErr = inspectObjectKeys(item, ALLOWED_TASK_KEYS, 'task');
    if (taskErr) return { ok: false, status: 400, error: taskErr };
    if (!isValidTaskId(item.id)) {
      return { ok: false, status: 400, error: 'Invalid task id format.' };
    }
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title || title.length > 240 || hasControlChars(title) || hasHeaderBreak(title)) {
      return { ok: false, status: 400, error: 'Invalid task title.' };
    }
    if (!isValidDueIso(item.dueAt)) {
      return { ok: false, status: 400, error: 'Invalid or out-of-range task dueAt timestamp.' };
    }
    if (item.completed !== undefined && typeof item.completed !== 'boolean') {
      return { ok: false, status: 400, error: 'completed must be boolean.' };
    }
    let channels = { email: true, whatsapp: false };
    if (item.cloudChannels !== undefined) {
      const chErr = inspectObjectKeys(item.cloudChannels, ALLOWED_CHANNEL_KEYS, 'cloudChannels');
      if (chErr) return { ok: false, status: 400, error: chErr };
      channels = {
        email: item.cloudChannels.email !== false,
        whatsapp: Boolean(item.cloudChannels.whatsapp)
      };
    }
    let updatedAt = new Date().toISOString();
    if (item.updatedAt !== undefined) {
      if (typeof item.updatedAt !== 'string' || !Number.isFinite(Date.parse(item.updatedAt))) {
        return { ok: false, status: 400, error: 'Invalid task updatedAt.' };
      }
      updatedAt = new Date(item.updatedAt).toISOString();
    }
    sanitizedTasks.push({
      id: item.id,
      title,
      dueAt: item.dueAt ? new Date(item.dueAt).toISOString() : null,
      completed: Boolean(item.completed),
      cloudChannels: channels,
      updatedAt
    });
  }

  return { ok: true, recipient, tasks: sanitizedTasks };
}

function timingSafeTokenEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function buildTokenDirectory({ secret, env = process.env, userTokens }) {
  const entries = [];
  if (userTokens && typeof userTokens === 'object') {
    for (const [ownerId, token] of Object.entries(userTokens)) {
      if (ownerId && typeof token === 'string' && token) {
        entries.push({ ownerId, token });
      }
    }
  } else if (typeof env.DESKMATE_USER_TOKENS === 'string' && env.DESKMATE_USER_TOKENS.trim()) {
    const raw = env.DESKMATE_USER_TOKENS.trim();
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        for (const [ownerId, token] of Object.entries(parsed)) {
          if (ownerId && typeof token === 'string' && token) entries.push({ ownerId, token });
        }
      } catch {
        return entries;
      }
    } else {
      for (const pair of raw.split(',')) {
        const idx = pair.indexOf(':');
        if (idx > 0) {
          const ownerId = pair.slice(0, idx).trim();
          const token = pair.slice(idx + 1).trim();
          if (ownerId && token) entries.push({ ownerId, token });
        }
      }
    }
  }
  const fallbackSecret = secret !== undefined ? secret : env.DESKMATE_CLOUD_SECRET || '';
  if (fallbackSecret && !entries.some((e) => e.ownerId === 'default')) {
    entries.push({ ownerId: 'default', token: String(fallbackSecret) });
  }
  return entries;
}

function resolveBearerToken(req, headerName = 'authorization') {
  if (headerName === 'authorization') {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return '';
    return auth.slice(7);
  }
  return String(req.headers[headerName] || '');
}

function createSqliteCloudDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const DatabaseSync = getDatabaseSync();
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS recipients (
      owner_id TEXT PRIMARY KEY,
      email TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      whatsapp_opt_in INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL DEFAULT 'default',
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
  const cols = db.prepare('PRAGMA table_info(tasks)').all();
  if (!cols.some((c) => c.name === 'owner_id')) {
    db.exec("ALTER TABLE tasks ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'default'");
  }

  function rowToTask(row) {
    return {
      id: row.id,
      ownerId: row.owner_id || 'default',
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
    backend: 'sqlite',
    readState(ownerId = 'default') {
      const rec = db.prepare('SELECT email, whatsapp, whatsapp_opt_in FROM recipients WHERE owner_id = ?').get(ownerId) || {
        email: '',
        whatsapp: '',
        whatsapp_opt_in: 0
      };
      const rows = db.prepare('SELECT * FROM tasks WHERE owner_id = ? ORDER BY updated_at DESC').all(ownerId);
      return {
        recipient: {
          email: rec.email,
          whatsapp: rec.whatsapp,
          whatsappOptIn: Boolean(rec.whatsapp_opt_in)
        },
        tasks: rows.map(rowToTask)
      };
    },
    getRecipient(ownerId = 'default') {
      const rec = db.prepare('SELECT email, whatsapp, whatsapp_opt_in FROM recipients WHERE owner_id = ?').get(ownerId) || {
        email: '',
        whatsapp: '',
        whatsapp_opt_in: 0
      };
      return {
        email: rec.email,
        whatsapp: rec.whatsapp,
        whatsappOptIn: Boolean(rec.whatsapp_opt_in)
      };
    },
    upsertSync({ ownerId = 'default', recipient, tasks }) {
      const incoming = Array.isArray(tasks) ? tasks : [];
      const selectExisting = db.prepare('SELECT id, owner_id, due_at, sent_at, delivery_key FROM tasks WHERE id = ?');
      for (const item of incoming) {
        const existing = selectExisting.get(item.id);
        if (existing && existing.owner_id !== ownerId) {
          return { ok: false, status: 403, error: 'Task ownership mismatch.' };
        }
      }
      const pendingExisting = db.prepare('SELECT COUNT(*) AS cnt FROM tasks WHERE owner_id = ? AND completed = 0').get(ownerId)?.cnt || 0;
      const incomingIds = new Set(incoming.filter((t) => !t.completed).map((t) => t.id));
      if (pendingExisting + incomingIds.size > MAX_TASKS_PER_USER * 2) {
        return { ok: false, status: 429, error: 'Active cloud task limit exceeded.' };
      }

      if (recipient) {
        db.prepare(`
          INSERT INTO recipients (owner_id, email, whatsapp, whatsapp_opt_in)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(owner_id) DO UPDATE SET
            email = excluded.email,
            whatsapp = excluded.whatsapp,
            whatsapp_opt_in = excluded.whatsapp_opt_in
        `).run(ownerId, recipient.email, recipient.whatsapp, recipient.whatsappOptIn ? 1 : 0);
      }

      const upsertStmt = db.prepare(`
        INSERT INTO tasks (id, owner_id, title, due_at, completed, email_enabled, whatsapp_enabled, updated_at, sent_at, delivery_key)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          due_at = excluded.due_at,
          completed = excluded.completed,
          email_enabled = excluded.email_enabled,
          whatsapp_enabled = excluded.whatsapp_enabled,
          updated_at = excluded.updated_at,
          sent_at = CASE WHEN tasks.due_at IS NOT excluded.due_at THEN NULL ELSE tasks.sent_at END,
          delivery_key = CASE WHEN tasks.due_at IS NOT excluded.due_at THEN NULL ELSE tasks.delivery_key END
        WHERE tasks.owner_id = excluded.owner_id
      `);

      for (const item of incoming) {
        upsertStmt.run(
          item.id,
          ownerId,
          item.title,
          item.dueAt || null,
          item.completed ? 1 : 0,
          item.cloudChannels?.email === false ? 0 : 1,
          item.cloudChannels?.whatsapp ? 1 : 0,
          item.updatedAt || new Date().toISOString()
        );
      }

      return { ok: true, state: this.readState(ownerId) };
    },
    markCompleted({ id, ownerId = 'default' }) {
      const existing = db.prepare('SELECT id, owner_id FROM tasks WHERE id = ?').get(id);
      if (!existing) return { status: 404, task: null };
      if (existing.owner_id !== ownerId) return { status: 403, task: null };
      db.prepare('UPDATE tasks SET completed = 1, updated_at = ? WHERE id = ? AND owner_id = ?').run(
        new Date().toISOString(),
        id,
        ownerId
      );
      const updated = db.prepare('SELECT * FROM tasks WHERE id = ? AND owner_id = ?').get(id, ownerId);
      return { status: 200, task: rowToTask(updated) };
    },
    deleteTask({ id, ownerId = 'default' }) {
      const existing = db.prepare('SELECT id, owner_id FROM tasks WHERE id = ?').get(id);
      if (!existing) return { status: 404 };
      if (existing.owner_id !== ownerId) return { status: 403 };
      db.prepare('DELETE FROM tasks WHERE id = ? AND owner_id = ?').run(id, ownerId);
      return { status: 200 };
    },
    listDuePending(nowMs) {
      const rows = db.prepare(`
        SELECT t.*, r.email AS rec_email, r.whatsapp AS rec_whatsapp, r.whatsapp_opt_in AS rec_whatsapp_opt_in
        FROM tasks t
        LEFT JOIN recipients r ON r.owner_id = t.owner_id
        WHERE t.completed = 0 AND t.due_at IS NOT NULL AND (t.sent_at IS NULL OR t.sent_at LIKE 'pending:%')
      `).all();
      return rows
        .map((row) => ({
          ...rowToTask(row),
          recipient: {
            email: row.rec_email || '',
            whatsapp: row.rec_whatsapp || '',
            whatsappOptIn: Boolean(row.rec_whatsapp_opt_in)
          }
        }))
        .filter((task) => {
          const dueMs = Date.parse(task.dueAt);
          return Number.isFinite(dueMs) && dueMs <= nowMs && isClaimAvailable(task.sentAt, nowMs);
        });
    },
    claimDelivery(id, ownerId, claimKey, nowMs = Date.now()) {
      const res = db.prepare(`
        UPDATE tasks SET sent_at = ?, delivery_key = ?
        WHERE id = ? AND owner_id = ? AND completed = 0
          AND (sent_at IS NULL OR (sent_at LIKE 'pending:%' AND CAST(substr(sent_at, 9) AS INTEGER) <= ?))
      `).run(`pending:${nowMs}`, claimKey, id, ownerId, nowMs - CLAIM_LEASE_MS);
      return Number(res?.changes || 0) === 1;
    },
    finalizeDelivery(id, ownerId, claimKey, sentAt, deliveryKey) {
      db.prepare(
        'UPDATE tasks SET sent_at = ?, delivery_key = ? WHERE id = ? AND owner_id = ? AND delivery_key = ?'
      ).run(sentAt, deliveryKey, id, ownerId, claimKey);
    },
    releaseDelivery(id, ownerId, claimKey) {
      db.prepare(
        'UPDATE tasks SET sent_at = NULL, delivery_key = NULL WHERE id = ? AND owner_id = ? AND delivery_key = ?'
      ).run(id, ownerId, claimKey);
    },
    close() {
      db.close();
    }
  };
}

function createJsonCloudDb(dbPath) {
  function readAll() {
    try {
      if (!fs.existsSync(dbPath)) {
        return { recipients: {}, tasks: [] };
      }
      const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      const recipients = parsed && typeof parsed.recipients === 'object' && !Array.isArray(parsed.recipients)
        ? parsed.recipients
        : {};
      if (parsed?.recipient && typeof parsed.recipient === 'object' && !recipients.default) {
        recipients.default = {
          email: String(parsed.recipient.email || ''),
          whatsapp: String(parsed.recipient.whatsapp || ''),
          whatsappOptIn: Boolean(parsed.recipient.whatsappOptIn)
        };
      }
      return {
        recipients,
        tasks: Array.isArray(parsed?.tasks)
          ? parsed.tasks.map((t) => ({ ...t, ownerId: t.ownerId || 'default' }))
          : []
      };
    } catch {
      return { recipients: {}, tasks: [] };
    }
  }

  function writeAll(data) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const tmp = `${dbPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, dbPath);
  }

  return {
    backend: 'json',
    readState(ownerId = 'default') {
      const data = readAll();
      const rec = data.recipients[ownerId] || { email: '', whatsapp: '', whatsappOptIn: false };
      return {
        recipient: {
          email: String(rec.email || ''),
          whatsapp: String(rec.whatsapp || ''),
          whatsappOptIn: Boolean(rec.whatsappOptIn)
        },
        tasks: data.tasks.filter((t) => t.ownerId === ownerId)
      };
    },
    getRecipient(ownerId = 'default') {
      const data = readAll();
      const rec = data.recipients[ownerId] || { email: '', whatsapp: '', whatsappOptIn: false };
      return {
        email: String(rec.email || ''),
        whatsapp: String(rec.whatsapp || ''),
        whatsappOptIn: Boolean(rec.whatsappOptIn)
      };
    },
    upsertSync({ ownerId = 'default', recipient, tasks }) {
      const data = readAll();
      const incoming = Array.isArray(tasks) ? tasks : [];
      const byId = new Map(data.tasks.map((t) => [t.id, t]));
      for (const item of incoming) {
        const existing = byId.get(item.id);
        if (existing && existing.ownerId !== ownerId) {
          return { ok: false, status: 403, error: 'Task ownership mismatch.' };
        }
      }
      if (recipient) {
        data.recipients[ownerId] = {
          email: recipient.email,
          whatsapp: recipient.whatsapp,
          whatsappOptIn: Boolean(recipient.whatsappOptIn)
        };
      }
      for (const item of incoming) {
        const existing = byId.get(item.id);
        const sameDue = existing && existing.dueAt === (item.dueAt || null);
        byId.set(item.id, {
          id: item.id,
          ownerId,
          title: item.title,
          dueAt: item.dueAt || null,
          completed: Boolean(item.completed),
          cloudChannels: item.cloudChannels || { email: true, whatsapp: false },
          updatedAt: item.updatedAt || new Date().toISOString(),
          sentAt: sameDue ? existing?.sentAt || null : null,
          deliveryKey: sameDue ? existing?.deliveryKey || null : null
        });
      }
      data.tasks = Array.from(byId.values());
      writeAll(data);
      return { ok: true, state: this.readState(ownerId) };
    },
    markCompleted({ id, ownerId = 'default' }) {
      const data = readAll();
      const task = data.tasks.find((t) => t.id === id);
      if (!task) return { status: 404, task: null };
      if (task.ownerId !== ownerId) return { status: 403, task: null };
      task.completed = true;
      task.updatedAt = new Date().toISOString();
      writeAll(data);
      return { status: 200, task };
    },
    deleteTask({ id, ownerId = 'default' }) {
      const data = readAll();
      const idx = data.tasks.findIndex((t) => t.id === id);
      if (idx === -1) return { status: 404 };
      if (data.tasks[idx].ownerId !== ownerId) return { status: 403 };
      data.tasks.splice(idx, 1);
      writeAll(data);
      return { status: 200 };
    },
    listDuePending(nowMs) {
      const data = readAll();
      return data.tasks
        .filter((t) => !t.completed && isClaimAvailable(t.sentAt, nowMs) && t.dueAt && Date.parse(t.dueAt) <= nowMs)
        .map((t) => ({
          ...t,
          recipient: data.recipients[t.ownerId] || { email: '', whatsapp: '', whatsappOptIn: false }
        }));
    },
    claimDelivery(id, ownerId, claimKey, nowMs = Date.now()) {
      const data = readAll();
      const task = data.tasks.find((t) => t.id === id && t.ownerId === ownerId);
      if (!task || task.completed || !isClaimAvailable(task.sentAt, nowMs)) return false;
      task.sentAt = `pending:${nowMs}`;
      task.deliveryKey = claimKey;
      writeAll(data);
      return true;
    },
    finalizeDelivery(id, ownerId, claimKey, sentAt, deliveryKey) {
      const data = readAll();
      const task = data.tasks.find((t) => t.id === id && t.ownerId === ownerId && t.deliveryKey === claimKey);
      if (!task) return;
      task.sentAt = sentAt;
      task.deliveryKey = deliveryKey;
      writeAll(data);
    },
    releaseDelivery(id, ownerId, claimKey) {
      const data = readAll();
      const task = data.tasks.find((t) => t.id === id && t.ownerId === ownerId && t.deliveryKey === claimKey);
      if (!task) return;
      task.sentAt = null;
      task.deliveryKey = null;
      writeAll(data);
    },
    close() {}
  };
}

function createCloudDb(dbPath) {
  if (dbPath.endsWith('.json')) {
    return createJsonCloudDb(dbPath);
  }
  return createSqliteCloudDb(dbPath);
}

async function sendEmailViaResend(
  { to, subject, text, deliveryKey },
  { env = process.env, fetchFn = globalThis.fetch, lookupFn = dns.promises.lookup, allowLocalTestProvider = false } = {}
) {
  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM || 'DeskMate <reminders@example.com>';
  const rawEndpoint = env.EMAIL_API_URL || 'https://api.resend.com/emails';
  if (!apiKey || !to) return { ok: false, skipped: true, reason: 'Email provider credentials or recipient missing.' };
  if (!isValidEmailAddress(to) || hasHeaderBreak(from) || hasHeaderBreak(subject)) {
    return { ok: false, error: 'Rejected unsafe email header content.' };
  }
  const urlCheck = await resolveAndCheckProviderUrl(rawEndpoint, { allowLocalTestProvider, lookupFn });
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.reason };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    };
    if (deliveryKey) {
      headers['Idempotency-Key'] = deliveryKey;
      headers['X-DeskMate-Delivery-Key'] = deliveryKey;
    }
    const res = await postJsonPinned({
      url: urlCheck.url,
      headers,
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: controller.signal,
      resolvedAddress: urlCheck.resolvedAddress,
      resolvedFamily: urlCheck.resolvedFamily,
      fetchFn
    });
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, status: res.status, error: 'Blocked provider redirect.' };
    }
    if (!res.ok) {
      return { ok: false, status: res.status, error: `Email API HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Email request timed out.' : 'Email request failed.' };
  } finally {
    clearTimeout(timer);
  }
}

async function sendOfficialWhatsapp(
  { to, templateParams, deliveryKey },
  { env = process.env, fetchFn = globalThis.fetch, lookupFn = dns.promises.lookup, allowLocalTestProvider = false } = {}
) {
  const token = env.WHATSAPP_TOKEN;
  const phoneId = env.WHATSAPP_PHONE_ID;
  const templateName = env.WHATSAPP_TEMPLATE_NAME || 'deskmate_reminder';
  const baseGraphUrl = env.WHATSAPP_GRAPH_URL || 'https://graph.facebook.com';
  if (!token || !phoneId || !to) {
    return { ok: false, skipped: true, reason: 'WhatsApp credentials or recipient missing.' };
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(String(phoneId)) || !isValidWhatsappNumber(to)) {
    return { ok: false, error: 'Invalid WhatsApp phone configuration.' };
  }
  const urlCheck = await resolveAndCheckProviderUrl(`${baseGraphUrl.replace(/\/$/, '')}/v21.0/${phoneId}/messages`, {
    allowLocalTestProvider,
    lookupFn
  });
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.reason };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    };
    if (deliveryKey) {
      headers['X-DeskMate-Delivery-Key'] = deliveryKey;
    }
    const res = await postJsonPinned({
      url: urlCheck.url,
      headers,
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: to.replace(/[^+\d]/g, ''),
        type: 'template',
        template: {
          name: templateName,
          language: { code: env.WHATSAPP_TEMPLATE_LANG || 'en' },
          components: [
            {
              type: 'body',
              parameters: templateParams.map((value) => ({ type: 'text', text: String(value).slice(0, 200) }))
            }
          ]
        }
      }),
      signal: controller.signal,
      resolvedAddress: urlCheck.resolvedAddress,
      resolvedFamily: urlCheck.resolvedFamily,
      fetchFn
    });
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, status: res.status, error: 'Blocked provider redirect.' };
    }
    if (!res.ok) {
      return { ok: false, status: res.status, error: `WhatsApp API HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'WhatsApp request timed out.' : 'WhatsApp request failed.' };
  } finally {
    clearTimeout(timer);
  }
}

async function runDueReminderSweep(
  db,
  { nowMs = Date.now(), env = process.env, fetchFn = globalThis.fetch, lookupFn = dns.promises.lookup, allowLocalTestProvider = false } = {}
) {
  const dueTasks = db.listDuePending(nowMs);
  const results = [];

  for (const task of dueTasks) {
    const ownerId = task.ownerId || 'default';
    const recipient = task.recipient || db.getRecipient(ownerId);
    const deliveryKey = `${task.id}:${task.dueAt}`;
    const claimKey = `claim:${crypto.randomUUID()}`;
    const claimStartedMs = Date.now();
    if (!db.claimDelivery(task.id, ownerId, claimKey, nowMs)) continue;

    const channels = [];
    let anySent = false;

    if (task.cloudChannels?.email !== false && recipient.email) {
      const emailRes = await sendEmailViaResend(
        {
          to: recipient.email,
          subject: `DeskMate reminder: ${task.title}`,
          text: `Reminder due: ${task.title}\nScheduled time: ${task.dueAt}\n`,
          deliveryKey
        },
        { env, fetchFn, lookupFn, allowLocalTestProvider }
      );
      channels.push({ channel: 'email', ...emailRes });
      if (emailRes.ok) anySent = true;
    }

    if (
      task.cloudChannels?.whatsapp &&
      recipient.whatsappOptIn &&
      recipient.whatsapp &&
      Date.now() - claimStartedMs < CLAIM_LEASE_MS - PROVIDER_TIMEOUT_MS - 5000
    ) {
      const waRes = await sendOfficialWhatsapp(
        {
          to: recipient.whatsapp,
          templateParams: [task.title, task.dueAt],
          deliveryKey
        },
        { env, fetchFn, lookupFn, allowLocalTestProvider }
      );
      channels.push({ channel: 'whatsapp', ...waRes });
      if (waRes.ok) anySent = true;
    }

    if (anySent) {
      const sentAt = new Date(nowMs).toISOString();
      db.finalizeDelivery(task.id, ownerId, claimKey, sentAt, deliveryKey);
    } else if (Date.now() - claimStartedMs < CLAIM_LEASE_MS - 1000) {
      db.releaseDelivery(task.id, ownerId, claimKey);
    }
    results.push({ id: task.id, ownerId, sent: anySent, channels });
  }

  return results;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const contentLen = Number(req.headers['content-length'] || 0);
    if (contentLen > MAX_BODY_BYTES) {
      const err = new Error('Payload too large.');
      err.status = 413;
      return reject(err);
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        settled = true;
        const err = new Error('Payload too large.');
        err.status = 413;
        reject(err);
        req.pause();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      if (containsPrototypePollutionKey(raw)) {
        const err = new Error('Forbidden property key in JSON.');
        err.status = 400;
        return reject(err);
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Malformed JSON body.');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', () => {
      if (settled) return;
      settled = true;
      const err = new Error('Request read error.');
      err.status = 400;
      reject(err);
    });
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function createRateLimiter({ windowMs = 60_000, maxRequests = 60, maxBuckets = MAX_RATE_LIMIT_BUCKETS } = {}) {
  const buckets = new Map();
  return {
    checkLimit(key) {
      const now = Date.now();
      if (!buckets.has(key) && buckets.size >= maxBuckets) {
        for (const [k, timestamps] of buckets) {
          if (timestamps.every((ts) => now - ts >= windowMs)) buckets.delete(k);
        }
        if (buckets.size >= maxBuckets) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) buckets.delete(oldestKey);
        }
      }
      const list = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
      if (list.length >= maxRequests) {
        buckets.set(key, list);
        return false;
      }
      list.push(now);
      buckets.set(key, list);
      return true;
    },
    size() {
      return buckets.size;
    }
  };
}

function createCloudServer({
  dbPath = process.env.DESKMATE_CLOUD_DB || path.join(__dirname, 'data', 'deskmate.sqlite'),
  secret,
  sweepSecret,
  userTokens,
  env = process.env,
  fetchFn = globalThis.fetch,
  lookupFn = dns.promises.lookup,
  allowLocalTestProvider = false,
  rateLimitMax = 60,
  rateLimitWindowMs = 60_000,
  rateLimitMaxBuckets = MAX_RATE_LIMIT_BUCKETS
} = {}) {
  const db = createCloudDb(dbPath);
  const tokens = buildTokenDirectory({ secret, env, userTokens });
  const effectiveSweepSecret = sweepSecret !== undefined ? String(sweepSecret || '') : String(env.DESKMATE_SWEEP_SECRET || '');
  const rateLimiter = createRateLimiter({
    windowMs: rateLimitWindowMs,
    maxRequests: rateLimitMax,
    maxBuckets: rateLimitMaxBuckets
  });

  function authenticateUser(req) {
    if (tokens.length === 0) return { configured: false, ownerId: null, present: false };
    const token = resolveBearerToken(req);
    if (!token) return { configured: true, ownerId: null, present: false };
    for (const entry of tokens) {
      if (timingSafeTokenEqual(token, entry.token)) {
        return { configured: true, ownerId: entry.ownerId, present: true };
      }
    }
    return { configured: true, ownerId: null, present: true };
  }

  function authenticateSweep(req) {
    if (!effectiveSweepSecret && tokens.length === 0) {
      return { status: 503, error: 'Cloud secrets are not configured on this server.' };
    }
    if (!effectiveSweepSecret) {
      return { status: 503, error: 'DESKMATE_SWEEP_SECRET is not configured on this server.' };
    }
    const token =
      req.headers['x-sweep-secret'] !== undefined
        ? resolveBearerToken(req, 'x-sweep-secret')
        : resolveBearerToken(req);
    if (!token) return { status: 401, error: 'Unauthorized.' };
    if (timingSafeTokenEqual(token, effectiveSweepSecret)) return { status: 200 };
    const matchesUser = tokens.some((entry) => timingSafeTokenEqual(token, entry.token));
    if (matchesUser) return { status: 403, error: 'Forbidden: sweep requires sweep secret.' };
    return { status: 401, error: 'Unauthorized.' };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const clientIp = req.socket?.remoteAddress || 'unknown';

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        backend: db.backend,
        authConfigured: tokens.length > 0,
        sweepConfigured: Boolean(effectiveSweepSecret)
      });
    }

    if (!rateLimiter.checkLimit(clientIp)) {
      return sendJson(res, 429, { ok: false, error: 'Rate limit exceeded. Try again shortly.' });
    }

    if (req.method === 'POST' && url.pathname === '/api/sweep') {
      const auth = authenticateSweep(req);
      if (auth.status !== 200) {
        return sendJson(res, auth.status, { ok: false, error: auth.error });
      }
      const results = await runDueReminderSweep(db, { env, fetchFn, lookupFn, allowLocalTestProvider });
      return sendJson(res, 200, { ok: true, results });
    }

    const userAuth = authenticateUser(req);
    if (!userAuth.configured) {
      return sendJson(res, 503, { ok: false, error: 'Cloud auth secret is not configured on this server.' });
    }
    if (!userAuth.ownerId) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized.' });
    }
    const ownerId = userAuth.ownerId;

    if (req.method === 'GET' && url.pathname === '/api/tasks') {
      const state = db.readState(ownerId);
      return sendJson(res, 200, {
        ok: true,
        tasks: state.tasks.map(({ ownerId: _o, deliveryKey: _d, ...safe }) => safe)
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/tasks/sync') {
      try {
        const body = await readJsonBody(req);
        const checked = validateSyncPayload(body);
        if (!checked.ok) {
          return sendJson(res, checked.status, { ok: false, error: checked.error });
        }
        const result = db.upsertSync({ ownerId, recipient: checked.recipient, tasks: checked.tasks });
        if (!result.ok) {
          return sendJson(res, result.status || 400, { ok: false, error: result.error });
        }
        return sendJson(res, 200, {
          ok: true,
          tasks: result.state.tasks.map(({ ownerId: _o, deliveryKey: _d, ...safe }) => safe)
        });
      } catch (err) {
        return sendJson(res, err?.status || 400, { ok: false, error: err?.message || 'Invalid request payload.' });
      }
    }

    const match = url.pathname.match(/^\/api\/tasks\/([^/]+)\/complete$/);
    if (req.method === 'POST' && match) {
      const taskId = decodeURIComponent(match[1]);
      if (!isValidTaskId(taskId)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid task id.' });
      }
      const outcome = db.markCompleted({ id: taskId, ownerId });
      if (outcome.status !== 200) {
        return sendJson(res, outcome.status, {
          ok: false,
          error: outcome.status === 403 ? 'Forbidden.' : 'Task not found.'
        });
      }
      const { ownerId: _o, deliveryKey: _d, ...safeTask } = outcome.task;
      return sendJson(res, 200, { ok: true, task: safeTask });
    }

    const delMatch = url.pathname.match(/^\/api\/tasks\/([^/]+)$/);
    if (req.method === 'DELETE' && delMatch) {
      const taskId = decodeURIComponent(delMatch[1]);
      if (!isValidTaskId(taskId)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid task id.' });
      }
      const outcome = db.deleteTask({ id: taskId, ownerId });
      if (outcome.status !== 200) {
        return sendJson(res, outcome.status, {
          ok: false,
          error: outcome.status === 403 ? 'Forbidden.' : 'Task not found.'
        });
      }
      return sendJson(res, 200, { ok: true, deletedId: taskId });
    }

    sendJson(res, 404, { ok: false, error: 'Not found.' });
  });

  return { server, db };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  const { server, db } = createCloudServer();
  const interval = setInterval(() => {
    runDueReminderSweep(db).catch(() => {});
  }, 60_000);
  server.on('close', () => {
    clearInterval(interval);
    db.close();
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`DeskMate reminder server listening on http://0.0.0.0:${port} (${db.backend})`);
  });
}

module.exports = {
  CLAIM_LEASE_MS,
  createCloudDb,
  createSqliteCloudDb,
  createJsonCloudDb,
  validateProviderUrl,
  resolveAndCheckProviderUrl,
  createRateLimiter,
  isValidEmailAddress,
  isValidWhatsappNumber,
  isValidTaskId,
  sendEmailViaResend,
  sendOfficialWhatsapp,
  runDueReminderSweep,
  createCloudServer
};
