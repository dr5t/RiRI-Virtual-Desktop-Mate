import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  validateSafeSearchUrl,
  buildSearchUrl,
  normalizeAppId
} = require('../src/main/adapters/shared.js');
const { openBrowserSearch, launchAllowedApp } = require('../src/main/adapters/index.js');
const { createStore, sanitizeUrl } = require('../src/main/store.js');
const { isValidCloudEndpoint } = require('../src/main/cloudSync.js');
const {
  CLAIM_LEASE_MS,
  createCloudServer,
  createSqliteCloudDb,
  createJsonCloudDb,
  validateProviderUrl,
  resolveAndCheckProviderUrl,
  createRateLimiter,
  sendEmailViaResend,
  sendOfficialWhatsapp,
  runDueReminderSweep
} = require('../cloud/server.js');

test('URL validation blocks unsafe schemes, hosts, userinfo, ports, fragments, and control chars', () => {
  const blockedUrls = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    '//attacker.example/results?search_query=hi',
    'http://www.youtube.com/results?search_query=hi',
    'https://www.youtube.com.attacker.test/results?search_query=hi',
    'https://www.youtube.com@attacker.example/results?search_query=hi',
    'https://user:pass@www.youtube.com/results?search_query=hi',
    'https://www.youtube.com:8443/results?search_query=hi',
    'https://www.youtube.com/results?search_query=hi#frag',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.google.com/url?q=https://evil.test',
    'https://xn--youtube-9q0a.com/results?search_query=hi',
    'https://www.youtube.com/results?search_query=hi\r\n--proxy-server=evil',
    'https:\\\\www.youtube.com\\results?search_query=hi'
  ];

  for (const url of blockedUrls) {
    assert.throws(() => validateSafeSearchUrl(url), Error, `Expected URL to be blocked: ${url}`);
  }

  const goodYt = buildSearchUrl({ site: 'youtube', query: 'lofi beats' });
  assert.ok(validateSafeSearchUrl(goodYt).startsWith('https://www.youtube.com/results'));
  const goodGoogle = buildSearchUrl({ site: 'web', query: 'computer networks' });
  assert.ok(validateSafeSearchUrl(goodGoogle).startsWith('https://www.google.com/search'));
});

test('command injection and flag injection payloads never execute shell or create marker files', async () => {
  const marker = path.join(os.tmpdir(), `deskmate-pwn-${Date.now()}`);
  try { fs.unlinkSync(marker); } catch {}

  const fakeAdapter = {
    async openUrlInBrowser(browser, url) {
      return { ok: true, browser, url };
    },
    async openApp(appId) {
      return { ok: true, appId };
    }
  };

  const payloads = [
    `lo-fi; touch ${marker}`,
    `$(touch ${marker})`,
    `\`touch ${marker}\``,
    '--proxy-server=http://127.0.0.1:9999',
    'notes\r\n--evil',
    'notes\0'
  ];

  for (const payload of payloads) {
    assert.equal(normalizeAppId(payload), null);
    const badAppRes = await launchAllowedApp(payload, { adapter: fakeAdapter });
    assert.equal(badAppRes.ok, false);
  }

  assert.throws(() => buildSearchUrl({ site: 'youtube', query: 'ok\x00bad' }), /forbidden control characters/);
  const injectedQuerySearch = await openBrowserSearch(
    { browser: 'brave', site: 'youtube', query: `study; touch ${marker}` },
    { adapter: fakeAdapter, openExternal: async () => {} }
  );
  assert.equal(injectedQuerySearch.ok, true);
  assert.ok(injectedQuerySearch.url.startsWith('https://www.youtube.com/results?search_query='));
  assert.equal(fs.existsSync(marker), false);

  const blockedBadQuery = await openBrowserSearch(
    { browser: 'brave', site: 'youtube', query: 'bad\r\nquery' },
    { adapter: fakeAdapter, openExternal: async () => {} }
  );
  assert.equal(blockedBadQuery.ok, false);
  assert.equal(fs.existsSync(marker), false);
});

test('multi-tenant cloud API enforces user isolation, sweep separation, input checks, concurrency, and rate limits', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-sec-cloud-'));
  const sqlitePath = path.join(tmpDir, 'cloud.sqlite');
  const receivedEmails = [];
  let failEmailNext = false;

  const emailSink = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (failEmailNext) {
        failEmailNext = false;
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end('{"error":"upstream failed"}');
        return;
      }
      receivedEmails.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"id":"msg_ok"}');
    });
  });
  await new Promise((r) => emailSink.listen(0, '127.0.0.1', r));
  const emailPort = emailSink.address().port;

  const canaryApiKey = 'RESEND_CANARY_9911_DO_NOT_LEAK';
  const canarySweep = 'SWEEP_CANARY_8822_DO_NOT_LEAK';
  const aliceToken = 'alice-token-111';
  const bobToken = 'bob-token-222';

  const { server, db } = createCloudServer({
    dbPath: sqlitePath,
    userTokens: { alice: aliceToken, bob: bobToken },
    sweepSecret: canarySweep,
    allowLocalTestProvider: true,
    rateLimitMax: 40,
    rateLimitWindowMs: 10_000,
    env: {
      RESEND_API_KEY: canaryApiKey,
      EMAIL_FROM: 'DeskMate <noreply@deskmate.local>',
      EMAIL_API_URL: `http://127.0.0.1:${emailPort}/emails`
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const duePast = new Date(Date.now() - 2000).toISOString();

  const aliceSync = await fetch(`${baseUrl}/api/tasks/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { email: 'alice@example.com', whatsapp: '', whatsappOptIn: false },
      tasks: [{ id: 'alice-task-1', title: 'Alice exam prep', dueAt: duePast, completed: false }]
    })
  });
  assert.equal(aliceSync.status, 200);

  const bobList = await fetch(`${baseUrl}/api/tasks`, {
    headers: { Authorization: `Bearer ${bobToken}` }
  });
  assert.equal(bobList.status, 200);
  const bobListBody = await bobList.json();
  assert.equal(bobListBody.tasks.length, 0);

  const bobCompleteAlice = await fetch(`${baseUrl}/api/tasks/alice-task-1/complete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobToken}` }
  });
  assert.equal(bobCompleteAlice.status, 403);

  const bobOverwriteAlice = await fetch(`${baseUrl}/api/tasks/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tasks: [{ id: 'alice-task-1', title: 'Hijacked', dueAt: duePast, completed: true }]
    })
  });
  assert.equal(bobOverwriteAlice.status, 403);

  const bobDeleteAlice = await fetch(`${baseUrl}/api/tasks/alice-task-1`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${bobToken}` }
  });
  assert.equal(bobDeleteAlice.status, 403);

  const clientSweepAttempt = await fetch(`${baseUrl}/api/sweep`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceToken}` }
  });
  assert.equal(clientSweepAttempt.status, 403);

  const rejectedPayloads = [
    JSON.stringify({ tasks: [{ id: 't1', title: 'Test', sentAt: '2026-01-01T00:00:00Z' }] }),
    JSON.stringify({ tasks: [{ id: 't1', title: 'Test', ownerId: 'bob' }] }),
    '{"__proto__":{"isAdmin":true},"tasks":[]}',
    JSON.stringify({ recipient: { email: 'bad\r\nBcc: evil@test.com' }, tasks: [] }),
    JSON.stringify({ tasks: [{ id: "bad' OR 1=1--", title: 'SQLi' }] }),
    JSON.stringify({ tasks: [{ id: 't2', title: 'Old date', dueAt: '1999-01-01T00:00:00Z' }] }),
    '{malformed-json'
  ];

  for (const raw of rejectedPayloads) {
    const r = await fetch(`${baseUrl}/api/tasks/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: raw
    });
    assert.equal(r.status, 400, `Expected 400 for payload: ${raw.slice(0, 60)}`);
    const txt = await r.text();
    assert.equal(txt.includes(canaryApiKey), false);
    assert.equal(txt.includes(canarySweep), false);
  }

  const oversized = JSON.stringify({ tasks: [{ id: 'big-1', title: 'A'.repeat(200) }], pad: 'x'.repeat(70000) });
  const bigRes = await fetch(`${baseUrl}/api/tasks/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
    body: oversized
  });
  assert.equal(bigRes.status, 413);

  failEmailNext = true;
  const failedSweep = await fetch(`${baseUrl}/api/sweep`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${canarySweep}` }
  });
  assert.equal(failedSweep.status, 200);
  const failedBody = await failedSweep.json();
  assert.equal(failedBody.results[0].sent, false);
  assert.equal(JSON.stringify(failedBody).includes(canaryApiKey), false);
  assert.equal(receivedEmails.length, 0);

  const [sweepA, sweepB] = await Promise.all([
    fetch(`${baseUrl}/api/sweep`, { method: 'POST', headers: { Authorization: `Bearer ${canarySweep}` } }),
    fetch(`${baseUrl}/api/sweep`, { method: 'POST', headers: { Authorization: `Bearer ${canarySweep}` } })
  ]);
  assert.equal(sweepA.status, 200);
  assert.equal(sweepB.status, 200);
  assert.equal(receivedEmails.length, 1);
  assert.deepEqual(receivedEmails[0].to, ['alice@example.com']);

  await fetch(`${baseUrl}/api/tasks/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { email: 'bob@example.com', whatsapp: '', whatsappOptIn: false },
      tasks: [{ id: 'bob-done-1', title: 'Bob completed', dueAt: duePast, completed: true }]
    })
  });
  const sweepCompleted = await fetch(`${baseUrl}/api/sweep`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${canarySweep}` }
  });
  const completedBody = await sweepCompleted.json();
  assert.equal(completedBody.results.length, 0);
  assert.equal(receivedEmails.length, 1);

  const badHeaderSweep = await fetch(`${baseUrl}/api/sweep`, {
    method: 'POST',
    headers: { 'X-Sweep-Secret': 'wrong-sweep', Authorization: `Bearer ${canarySweep}` }
  });
  assert.equal(badHeaderSweep.status, 401);

  let got429 = false;
  for (let i = 0; i < 45; i += 1) {
    const res = await fetch(`${baseUrl}/api/tasks`, {
      headers: {
        Authorization: `Bearer ${aliceToken}`,
        'X-Forwarded-For': `203.0.113.${i + 1}`
      }
    });
    if (res.status === 429) {
      got429 = true;
      break;
    }
  }
  assert.equal(got429, true);

  db.close();
  server.closeAllConnections?.();
  emailSink.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  await new Promise((r) => emailSink.close(r));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('SSRF URL guards and header injection defenses block metadata/private targets', async () => {
  const ssrfTargets = [
    'http://api.resend.com/emails',
    'http://127.0.0.1:8080/emails',
    'http://169.254.169.254/latest/meta-data/',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.1/emails',
    'https://192.168.1.50/emails',
    'https://172.16.0.5/emails',
    'https://[::1]/emails',
    'https://user:pass@api.resend.com/emails',
    'file:///etc/passwd',
    'https://2852039166/emails'
  ];

  for (const target of ssrfTargets) {
    assert.equal(validateProviderUrl(target).ok, false, `Expected provider URL blocked: ${target}`);
  }
  assert.equal(validateProviderUrl('https://api.resend.com/emails').ok, true);

  assert.equal(isValidCloudEndpoint('https://169.254.169.254'), false);
  assert.equal(isValidCloudEndpoint('http://10.0.0.2:8787'), false);
  assert.equal(isValidCloudEndpoint('https://user:pass@cloud.example.com'), false);
  assert.equal(isValidCloudEndpoint('http://127.0.0.1:8787'), true);

  assert.equal(sanitizeUrl('https://169.254.169.254', ''), '');
  assert.equal(sanitizeUrl('javascript:alert(1)', ''), '');

  const crlfRes = await sendEmailViaResend(
    { to: 'victim@example.com\r\nBcc: evil@attacker.test', subject: 'Hi', text: 'Body' },
    { env: { RESEND_API_KEY: 're_test', EMAIL_FROM: 'DeskMate <noreply@example.com>' } }
  );
  assert.equal(crlfRes.ok, false);

  const rebindBlocked = await resolveAndCheckProviderUrl('https://api.resend.com/emails', {
    lookupFn: async () => [{ address: '169.254.169.254', family: 4 }]
  });
  assert.equal(rebindBlocked.ok, false);

  const rebindV6Blocked = await resolveAndCheckProviderUrl('https://api.resend.com/emails', {
    lookupFn: async () => [{ address: '::1', family: 6 }]
  });
  assert.equal(rebindV6Blocked.ok, false);

  const redirectEmail = await sendEmailViaResend(
    { to: 'ok@example.com', subject: 'Hi', text: 'Body' },
    {
      env: { RESEND_API_KEY: 're_test', EMAIL_FROM: 'DeskMate <noreply@example.com>' },
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchFn: async (_url, init) => {
        assert.equal(init.redirect, 'manual');
        return { ok: false, status: 302 };
      }
    }
  );
  assert.equal(redirectEmail.ok, false);
  assert.match(redirectEmail.error, /redirect/i);

  const redirectWa = await sendOfficialWhatsapp(
    { to: '+919876543210', templateParams: ['Task', '6:00 PM'], deliveryKey: 'wa-1:due' },
    {
      env: { WHATSAPP_TOKEN: 'wa_test', WHATSAPP_PHONE_ID: '12345' },
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchFn: async (_url, init) => {
        assert.equal(init.redirect, 'manual');
        assert.equal(init.resolvedAddress, '93.184.216.34');
        assert.equal(init.resolvedFamily, 4);
        assert.equal(init.headers['X-DeskMate-Delivery-Key'], 'wa-1:due');
        return { ok: false, status: 302 };
      }
    }
  );
  assert.equal(redirectWa.ok, false);
  assert.match(redirectWa.error, /redirect/i);

  const pinnedRes = await resolveAndCheckProviderUrl('https://api.resend.com/emails', {
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
  });
  assert.equal(pinnedRes.ok, true);
  assert.equal(pinnedRes.resolvedAddress, '93.184.216.34');
  assert.equal(pinnedRes.resolvedFamily, 4);
});

test('rate limiter bounds bucket state and sweep reclaims crashed pending leases once', async () => {
  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2, maxBuckets: 3 });
  for (let i = 0; i < 10; i += 1) {
    limiter.checkLimit(`ip-${i}`);
  }
  assert.equal(limiter.size() <= 3, true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-lease-'));
  const sqlitePath = path.join(tmpDir, 'lease.sqlite');
  const db = createSqliteCloudDb(sqlitePath);
  const t0 = Date.now();
  const dueIso = new Date(t0 - 1000).toISOString();

  db.upsertSync({
    ownerId: 'alice',
    recipient: { email: 'alice@example.com', whatsapp: '', whatsappOptIn: false },
    tasks: [{ id: 'lease-task-1', title: 'Recover me', dueAt: dueIso, completed: false }]
  });
  assert.equal(db.claimDelivery('lease-task-1', 'alice', 'claim:crashed', t0), true);

  let sendCount = 0;
  const mockFetch = async () => {
    sendCount += 1;
    return { ok: true, status: 200 };
  };
  const mockEnv = { RESEND_API_KEY: 're_test', EMAIL_FROM: 'DeskMate <noreply@example.com>' };
  const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

  const midLease = await runDueReminderSweep(db, {
    nowMs: t0 + 10_000,
    env: mockEnv,
    fetchFn: mockFetch,
    lookupFn: publicLookup
  });
  assert.equal(midLease.length, 0);
  assert.equal(sendCount, 0);

  const expiredLease = await runDueReminderSweep(db, {
    nowMs: t0 + CLAIM_LEASE_MS + 1000,
    env: mockEnv,
    fetchFn: mockFetch,
    lookupFn: publicLookup
  });
  assert.equal(expiredLease.length, 1);
  assert.equal(expiredLease[0].sent, true);
  assert.equal(sendCount, 1);

  const afterSent = await runDueReminderSweep(db, {
    nowMs: t0 + CLAIM_LEASE_MS + 60_000,
    env: mockEnv,
    fetchFn: mockFetch,
    lookupFn: publicLookup
  });
  assert.equal(afterSent.length, 0);
  assert.equal(sendCount, 1);

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('local store and json cloud fallback recover from corruption and reject traversal ids', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmate-corrupt-'));
  const desktopFile = path.join(tmpDir, 'state.json');
  fs.writeFileSync(desktopFile, '{corrupt json!!!', 'utf8');

  const store = createStore(desktopFile);
  const loaded = store.loadState();
  assert.deepEqual(loaded.tasks, []);
  assert.deepEqual(loaded.notes, []);

  assert.throws(() => store.deleteTask('../etc/passwd'), /Invalid task id/);
  assert.throws(() => store.toggleTask('bad/id'), /Invalid task id/);
  assert.throws(() => store.deleteNote('..'), /Invalid note id/);

  const cloudJson = path.join(tmpDir, 'cloud.json');
  fs.writeFileSync(cloudJson, 'NOT_VALID_JSON', 'utf8');
  const db = createJsonCloudDb(cloudJson);
  assert.deepEqual(db.readState('default').tasks, []);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
