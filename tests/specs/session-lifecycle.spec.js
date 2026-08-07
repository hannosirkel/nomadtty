'use strict';

/*
 * Non-interactive Session Manager states: the list populating, a closed
 * session disappearing, the empty state, and multiple sessions coexisting.
 * None of these touch the terminal canvas — they only need the manager
 * page's DOM, so plain waitForSelector/expect assertions are sufficient
 * and there is no canvas-rendering timing concern here.
 */

const { test, expect, request: playwrightRequest } = require('@playwright/test');
const { execFileSync, spawn } = require('child_process');
const { once } = require('events');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { BASE_URL } = require('../helpers/env');
const {
  apiCloseAllSessions, sessionRow, startManagedSessionManager, waitForTerminalReady,
} = require('../helpers/session-manager');
const { isolatedEnv } = require('../helpers/env');

async function findAvailablePort() {
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

async function startShutdownSessionManager({ preserveTmuxOnShutdown }) {
  const [port, ttydBasePort] = await Promise.all([findAvailablePort(), findAvailablePort()]);
  const tmuxTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomadtty-shutdown-tmux-'));
  /* This manager runs with all-session management ON, so its private
     TMUX_TMPDIR is what keeps it from adopting the host's tmux sessions,
     and isolatedEnv is what keeps a deployed service's own
     SESSION_MANAGER_* values (bind address, TLS mode) from reaching it. */
  const tmuxEnv = isolatedEnv({ TMUX_TMPDIR: tmuxTmpDir });
  const proc = spawn(process.execPath, ['server/session-manager.js'], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...tmuxEnv,
      SESSION_MANAGER_HOST: '127.0.0.1',
      SESSION_MANAGER_PORT: String(port),
      TTYD_BASE_PORT: String(ttydBasePort),
      SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS: '1',
      SESSION_MANAGER_PRESERVE_TMUX_ON_SHUTDOWN: preserveTmuxOnShutdown ? '1' : '0',
    },
    stdio: 'ignore',
  });
  const baseUrl = 'http://127.0.0.1:' + port;
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error('shutdown test session-manager exited before becoming ready');
    try {
      await new Promise((resolve, reject) => {
        const req = require('http').get(baseUrl + '/api/sessions', (res) => {
          res.resume();
          res.statusCode === 200 ? resolve() : reject(new Error('unexpected status ' + res.statusCode));
        });
        req.on('error', reject);
      });
      break;
    } catch (_error) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  if (proc.exitCode !== null) throw new Error('shutdown test session-manager did not become ready');

  return {
    baseUrl,
    proc,
    tmuxEnv,
    async terminate() {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await Promise.race([
          once(proc, 'exit'),
          new Promise((resolve) => setTimeout(resolve, 3000)),
        ]);
        if (proc.exitCode === null) {
          proc.kill('SIGKILL');
          await once(proc, 'exit');
        }
      }
    },
    async stop() {
      await this.terminate();
      fs.rmSync(tmuxTmpDir, { recursive: true, force: true });
    },
  };
}

test.beforeEach(async ({ request }) => {
  // Each test asserts on the full list state, so start from a known-empty registry.
  await apiCloseAllSessions(request);
});

test.afterEach(async ({ request }) => {
  await apiCloseAllSessions(request);
});

test('shows the empty state when no sessions are open', async ({ page }) => {
  await page.goto(BASE_URL + '/');
  await expect(page.locator('#empty-state')).toBeVisible();
  await expect(page.locator('#empty-state')).toHaveText(/no open sessions/i);
  await expect(page.locator('.session-row')).toHaveCount(0);
});

test('creating a session populates the list with its label and status', async ({ page }) => {
  await page.goto(BASE_URL + '/');
  await page.click('#new-session-btn');

  // Creating a session navigates the page to /term/<id>/; go back to the
  // manager to observe the list rather than asserting mid-navigation.
  await page.waitForURL(/\/term\/[a-f0-9]+\//);
  const id = new URL(page.url()).pathname.match(/\/term\/([a-f0-9]+)\//)[1];
  await page.goto(BASE_URL + '/');

  const row = sessionRow(page, id);
  await expect(row).toBeVisible();
  await expect(row.locator('.session-label')).toHaveText(/Session [0-9a-f]{4}/);
  await expect(row.locator('.session-meta')).toContainText('running');
  await expect(page.locator('#empty-state')).toBeHidden();
});

test('closing a session removes it from the list', async ({ page, request }) => {
  await page.goto(BASE_URL + '/');
  await page.click('#new-session-btn');
  await page.waitForURL(/\/term\/[a-f0-9]+\//);
  const id = new URL(page.url()).pathname.match(/\/term\/([a-f0-9]+)\//)[1];
  await page.goto(BASE_URL + '/');

  const row = sessionRow(page, id);
  await expect(row).toBeVisible();

  await row.locator('.sm-btn.close').click();
  await expect(row).toHaveCount(0);
  await expect(page.locator('#empty-state')).toBeVisible();

  // Cross-check against the source of truth: the backend registry, not
  // just the client-rendered list, no longer knows about this session.
  const res = await request.get(`${BASE_URL}/api/sessions`);
  const { sessions } = await res.json();
  expect(sessions.find((s) => s.id === id)).toBeUndefined();
});

test('multiple sessions coexist independently in the list', async ({ page }) => {
  await page.goto(BASE_URL + '/');
  await page.click('#new-session-btn');
  await page.waitForURL(/\/term\/[a-f0-9]+\//);
  const idA = new URL(page.url()).pathname.match(/\/term\/([a-f0-9]+)\//)[1];

  await page.goto(BASE_URL + '/');
  await page.click('#new-session-btn');
  await page.waitForURL(/\/term\/[a-f0-9]+\//);
  const idB = new URL(page.url()).pathname.match(/\/term\/([a-f0-9]+)\//)[1];

  await page.goto(BASE_URL + '/');
  await expect(sessionRow(page, idA)).toBeVisible();
  await expect(sessionRow(page, idB)).toBeVisible();
  await expect(page.locator('.session-row')).toHaveCount(2);

  // Closing one must not disturb the other.
  await sessionRow(page, idA).locator('.sm-btn.close').click();
  await expect(sessionRow(page, idA)).toHaveCount(0);
  await expect(sessionRow(page, idB)).toBeVisible();
});

test('the list refreshes on its own polling interval without a manual reload', async ({ page, request }) => {
  await page.goto(BASE_URL + '/');
  await expect(page.locator('.session-row')).toHaveCount(0);

  // Create the session out-of-band (API), simulating another tab/device
  // opening one, and confirm this page's own 5s poll (public/session-manager.js)
  // picks it up without a page reload.
  const createRes = await request.post(`${BASE_URL}/api/sessions`, { data: { label: 'poll-test' } });
  const { id } = await createRes.json();

  await expect(sessionRow(page, id)).toBeVisible({ timeout: 8000 });
  await expect(sessionRow(page, id).locator('.session-label')).toHaveText('poll-test');
});

test('discovers external tmux sessions', async () => {
  const manager = await startManagedSessionManager();
  const externalName = 'external-' + Date.now() + '-' + process.pid;
  let managedRequest;
  try {
    execFileSync('tmux', ['new-session', '-d', '-s', externalName], { env: manager.tmuxEnv });
    managedRequest = await playwrightRequest.newContext({ baseURL: manager.baseUrl });

    const res = await managedRequest.get('/api/sessions');
    const { sessions } = await res.json();
    expect(sessions.filter((session) => session.label === externalName)).toHaveLength(1);
  } finally {
    await managedRequest?.dispose();
    try {
      execFileSync('tmux', ['kill-session', '-t', externalName], { env: manager.tmuxEnv, stdio: 'ignore' });
    } catch (_error) {
      // The test may have already cleaned up the session through the API.
    }
    await manager.stop();
  }
});

test('renders an HTML-like discovered tmux name as literal text', async ({ browser }) => {
  const manager = await startManagedSessionManager();
  const externalName = 'external-ui-xss-' + Date.now() + '-' + process.pid + '-<em>literal</em>';
  let managedRequest;
  let page;
  try {
    execFileSync('tmux', ['new-session', '-d', '-s', externalName], { env: manager.tmuxEnv });
    managedRequest = await playwrightRequest.newContext({ baseURL: manager.baseUrl });
    const { sessions } = await (await managedRequest.get('/api/sessions')).json();
    const entry = sessions.find((session) => session.label === externalName);
    expect(entry).toBeDefined();

    page = await browser.newPage();
    await page.goto(manager.baseUrl + '/');
    const row = sessionRow(page, entry.id);
    const label = row.locator('.session-label');
    await expect(label).toHaveText(externalName);
    await expect(label.locator('em')).toHaveCount(0);
    await expect(row.locator('.sm-btn.join')).toBeVisible();
    await expect(row.locator('.sm-btn.close')).toBeVisible();
  } finally {
    await page?.close();
    await managedRequest?.dispose();
    try {
      execFileSync('tmux', ['kill-session', '-t', externalName], { env: manager.tmuxEnv, stdio: 'ignore' });
    } catch (_error) {
      // The manager's shutdown may already have removed the private session.
    }
    await manager.stop();
  }
});

test('joins a discovered external tmux session using its registry route id', async ({ browser }) => {
  const manager = await startManagedSessionManager();
  const externalName = 'external-ui-join-' + Date.now() + '-' + process.pid;
  let managedRequest;
  let page;
  try {
    execFileSync('tmux', ['new-session', '-d', '-s', externalName], { env: manager.tmuxEnv });
    managedRequest = await playwrightRequest.newContext({ baseURL: manager.baseUrl });
    const { sessions } = await (await managedRequest.get('/api/sessions')).json();
    const entry = sessions.find((session) => session.label === externalName);
    expect(entry).toBeDefined();

    page = await browser.newPage();
    await page.goto(manager.baseUrl + '/');
    await sessionRow(page, entry.id).locator('.sm-btn.join').click();
    await expect(page).toHaveURL(manager.baseUrl + '/term/' + entry.id + '/');
  } finally {
    await page?.close();
    await managedRequest?.dispose();
    try {
      execFileSync('tmux', ['kill-session', '-t', externalName], { env: manager.tmuxEnv, stdio: 'ignore' });
    } catch (_error) {
      // Close may have already destroyed the private external session.
    }
    await manager.stop();
  }
});

test('Close destroys a discovered external tmux session', async ({ browser }) => {
  const manager = await startManagedSessionManager();
  const externalName = 'external-ui-close-' + Date.now() + '-' + process.pid;
  let managedRequest;
  let page;
  try {
    execFileSync('tmux', ['new-session', '-d', '-s', externalName], { env: manager.tmuxEnv });
    managedRequest = await playwrightRequest.newContext({ baseURL: manager.baseUrl });
    const { sessions } = await (await managedRequest.get('/api/sessions')).json();
    const entry = sessions.find((session) => session.label === externalName);
    expect(entry).toBeDefined();

    page = await browser.newPage();
    await page.goto(manager.baseUrl + '/');
    await sessionRow(page, entry.id).locator('.sm-btn.close').click();
    await expect(sessionRow(page, entry.id)).toHaveCount(0);
    expect(() => execFileSync('tmux', ['has-session', '-t', externalName], {
      env: manager.tmuxEnv,
      stdio: 'ignore',
    })).toThrow();
  } finally {
    await page?.close();
    await managedRequest?.dispose();
    try {
      execFileSync('tmux', ['kill-session', '-t', externalName], { env: manager.tmuxEnv, stdio: 'ignore' });
    } catch (_error) {
      // Explicit Close deliberately removed the private external session.
    }
    await manager.stop();
  }
});

test('removes externally ended tmux sessions', async () => {
  const manager = await startManagedSessionManager();
  const externalName = 'external-ended-' + Date.now() + '-' + process.pid;
  let managedRequest;
  try {
    execFileSync('tmux', ['new-session', '-d', '-s', externalName], { env: manager.tmuxEnv });
    managedRequest = await playwrightRequest.newContext({ baseURL: manager.baseUrl });

    const discovered = await managedRequest.get('/api/sessions');
    const { sessions } = await discovered.json();
    const entry = sessions.find((session) => session.label === externalName);
    expect(entry).toBeDefined();

    execFileSync('tmux', ['kill-session', '-t', externalName], { env: manager.tmuxEnv, stdio: 'ignore' });

    const relisted = await managedRequest.get('/api/sessions');
    const { sessions: afterEnd } = await relisted.json();
    expect(afterEnd.find((session) => session.id === entry.id)).toBeUndefined();

    const proxy = await managedRequest.get('/term/' + entry.id + '/');
    expect(proxy.status()).toBe(404);
  } finally {
    await managedRequest?.dispose();
    try {
      execFileSync('tmux', ['kill-session', '-t', externalName], { env: manager.tmuxEnv, stdio: 'ignore' });
    } catch (_error) {
      // The session was deliberately ended above.
    }
    await manager.stop();
  }
});

test('keeps managed sessions when tmux listing is unavailable', async () => {
  const manager = await startManagedSessionManager();
  const externalName = 'external-unavailable-' + Date.now() + '-' + process.pid;
  let managedRequest;
  try {
    execFileSync('tmux', ['new-session', '-d', '-s', externalName], { env: manager.tmuxEnv });
    managedRequest = await playwrightRequest.newContext({ baseURL: manager.baseUrl });

    const discovered = await managedRequest.get('/api/sessions');
    const { sessions } = await discovered.json();
    const entry = sessions.find((session) => session.label === externalName);
    expect(entry).toBeDefined();

    manager.makeTmuxListingUnavailable();

    const relisted = await managedRequest.get('/api/sessions');
    const { sessions: afterUnavailable } = await relisted.json();
    expect(afterUnavailable.find((session) => session.id === entry.id)).toBeDefined();

    const proxy = await managedRequest.get('/term/' + entry.id + '/');
    expect(proxy.status()).not.toBe(404);
  } finally {
    await managedRequest?.dispose();
    try {
      execFileSync('tmux', ['kill-session', '-t', externalName], { env: manager.tmuxEnv, stdio: 'ignore' });
    } catch (_error) {
      // The test may have failed before creating the private tmux session.
    }
    await manager.stop();
  }
});

test('preserves tmux sessions on configured shutdown', async () => {
  const manager = await startShutdownSessionManager({ preserveTmuxOnShutdown: true });
  let managedRequest;
  let tmuxName;
  try {
    managedRequest = await playwrightRequest.newContext({ baseURL: manager.baseUrl });
    const created = await managedRequest.post('/api/sessions', { data: { label: 'preserve-shutdown' } });
    expect(created.status()).toBe(201);
    ({ id: tmuxName } = await created.json());

    await manager.terminate();

    execFileSync('tmux', ['has-session', '-t', tmuxName], { env: manager.tmuxEnv, stdio: 'ignore' });
  } finally {
    await managedRequest?.dispose();
    if (tmuxName) {
      try {
        execFileSync('tmux', ['kill-session', '-t', tmuxName], { env: manager.tmuxEnv, stdio: 'ignore' });
      } catch (_error) {
        // Default shutdown deliberately removes the tmux session.
      }
    }
    await manager.stop();
  }
});

test('kills tmux sessions by default on shutdown', async () => {
  const manager = await startShutdownSessionManager({ preserveTmuxOnShutdown: false });
  let managedRequest;
  let tmuxName;
  try {
    managedRequest = await playwrightRequest.newContext({ baseURL: manager.baseUrl });
    const created = await managedRequest.post('/api/sessions', { data: { label: 'default-shutdown' } });
    expect(created.status()).toBe(201);
    ({ id: tmuxName } = await created.json());

    await manager.terminate();

    expect(() => execFileSync('tmux', ['has-session', '-t', tmuxName], {
      env: manager.tmuxEnv,
      stdio: 'ignore',
    })).toThrow();
  } finally {
    await managedRequest?.dispose();
    if (tmuxName) {
      try {
        execFileSync('tmux', ['kill-session', '-t', tmuxName], { env: manager.tmuxEnv, stdio: 'ignore' });
      } catch (_error) {
        // The session should already be absent after default shutdown.
      }
    }
    await manager.stop();
  }
});
test('returns the terminal view to the manager when its tmux session exits', async ({ browser }) => {
  const manager = await startManagedSessionManager();
  let page;
  let id;
  try {
    page = await browser.newPage();
    await page.goto(manager.baseUrl + '/');
    await page.click('#new-session-btn');
    await page.waitForURL(/\/term\/[a-f0-9]+\//);
    id = new URL(page.url()).pathname.match(/\/term\/([a-f0-9]+)\//)[1];

    await waitForTerminalReady(page);
    execFileSync('tmux', ['kill-session', '-t', id], {
      env: manager.tmuxEnv,
      stdio: 'ignore',
    });

    await expect.poll(() => page.evaluate(async (terminalId) => {
      const data = await (await fetch('/api/sessions')).json();
      return data.sessions.some((session) => session.id === terminalId);
    }, id)).toBe(false);
    await expect(page).toHaveURL(manager.baseUrl + '/');
  } finally {
    await page?.close();
    if (id) {
      try {
        execFileSync('tmux', ['kill-session', '-t', id], {
          env: manager.tmuxEnv,
          stdio: 'ignore',
        });
      } catch (_error) {
        // The session was deliberately ended during the test.
      }
    }
    await manager.stop();
  }
});
