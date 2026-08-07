'use strict';

const http = require('http');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { spawn, execFileSync } = require('child_process');
const { expect } = require('@playwright/test');
const { BASE_URL, isolatedEnv } = require('./env');

async function findAvailablePort() {
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

async function waitForSessionManager(baseUrl, proc) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error('managed test session-manager exited before becoming ready');
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(baseUrl + '/api/sessions', (res) => {
          res.resume();
          res.statusCode === 200 ? resolve() : reject(new Error('unexpected status ' + res.statusCode));
        });
        req.on('error', reject);
      });
      return;
    } catch (_error) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error('managed test session-manager did not become ready');
}

/**
 * Starts an isolated manager configured to discover tmux sessions. Its
 * private TMUX_TMPDIR keeps the test's opt-in discovery away from a user's
 * normal tmux server and every unrelated session it may contain.
 */
async function startManagedSessionManager({ withMcp = false } = {}) {
  const ports = await Promise.all([
    findAvailablePort(), findAvailablePort(), ...(withMcp ? [findAvailablePort()] : []),
  ]);
  const [port, ttydBasePort, mcpPort] = ports;
  const tmuxTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomadtty-managed-tmux-'));
  const tmuxWrapperDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomadtty-tmux-wrapper-'));
  const tmuxListingFailureFile = path.join(tmuxWrapperDir, 'fail-listing');
  const realTmuxPath = execFileSync('which', ['tmux'], { encoding: 'utf8' }).trim();
  const tmuxWrapperPath = path.join(tmuxWrapperDir, 'tmux');
  fs.writeFileSync(tmuxWrapperPath, `#!${process.execPath}\n'use strict';\nconst fs = require('fs');\nconst { spawnSync } = require('child_process');\nif (process.argv[2] === 'list-sessions' && fs.existsSync(process.env.NOMADTTY_TMUX_LISTING_FAILURE_FILE)) process.exit(75);\nconst result = spawnSync(process.env.NOMADTTY_REAL_TMUX, process.argv.slice(2), { stdio: 'inherit' });\nprocess.exit(result.status === null ? 1 : result.status);\n`);
  fs.chmodSync(tmuxWrapperPath, 0o755);
  const baseUrl = 'http://127.0.0.1:' + port;
  const proc = spawn(process.execPath, [withMcp ? 'server/main.js' : 'server/session-manager.js'], {
    cwd: path.join(__dirname, '..', '..'),
    env: isolatedEnv({
      SESSION_MANAGER_PORT: String(port),
      SESSION_MANAGER_HOST: '127.0.0.1',
      TTYD_BASE_PORT: String(ttydBasePort),
      SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS: '1',
      TMUX_TMPDIR: tmuxTmpDir,
      PATH: tmuxWrapperDir + path.delimiter + process.env.PATH,
      NOMADTTY_REAL_TMUX: realTmuxPath,
      NOMADTTY_TMUX_LISTING_FAILURE_FILE: tmuxListingFailureFile,
      ...(withMcp ? {
        MCP_HOST: '127.0.0.1',
        MCP_PORT: String(mcpPort),
        MCP_AUTH_TOKEN: 'managed-mcp-test-token',
      } : {}),
    }),
    stdio: 'ignore',
  });
  await waitForSessionManager(baseUrl, proc);

  return {
    baseUrl,
    mcpBaseUrl: withMcp ? 'http://127.0.0.1:' + mcpPort : null,
    mcpToken: withMcp ? 'managed-mcp-test-token' : null,
    tmuxEnv: isolatedEnv({ TMUX_TMPDIR: tmuxTmpDir }),
    makeTmuxListingUnavailable() {
      fs.writeFileSync(tmuxListingFailureFile, 'unavailable');
    },
    async stop() {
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
      fs.rmSync(tmuxTmpDir, { recursive: true, force: true });
      fs.rmSync(tmuxWrapperDir, { recursive: true, force: true });
    },
  };
}

/** GET /api/sessions — used for setup/teardown assertions, not as UI replacement. */
async function apiListSessions(request) {
  const res = await request.get(`${BASE_URL}/api/sessions`);
  const body = await res.json();
  return body.sessions;
}

/** DELETE every currently-registered session. Best-effort test isolation. */
async function apiCloseAllSessions(request) {
  const sessions = await apiListSessions(request);
  await Promise.all(sessions.map((s) => request.delete(`${BASE_URL}/api/sessions/${s.id}`)));
}

/**
 * Creates a session directly via the API, with no browser involved. MCP
 * tools act on the tmux session directly (server/mcp/tmux.js), so unlike
 * createSessionViaUi() above -- which exists specifically to exercise the
 * UI click path -- MCP tests should create sessions the same way a real
 * agent would: an API call with no browser tab ever opened.
 */
async function apiCreateSession(request, label) {
  const res = await request.post(`${BASE_URL}/api/sessions`, { data: { label } });
  const { id } = await res.json();
  return id;
}

/**
 * Drive session creation through the real UI (click, not a raw API POST),
 * since this suite is exercising user-facing behaviour. Returns the new
 * session's id (parsed from the resulting /term/<id>/ URL) and the row
 * locator back on the manager page for callers that navigate back to it.
 */
async function createSessionViaUi(page) {
  await page.goto(BASE_URL + '/');
  await expect(page.locator('#new-session-btn')).toBeVisible();
  await page.click('#new-session-btn');
  await page.waitForURL(/\/term\/[a-f0-9]+\//, { timeout: 10000 });
  const id = new URL(page.url()).pathname.match(/\/term\/([a-f0-9]+)\//)[1];
  return id;
}

/**
 * The terminal screen mounts asynchronously (ttyd's JS bundle loads, opens
 * the WebSocket, then xterm.js attaches its renderer). Wait for the actual
 * rendering artifact rather than a fixed delay: `.xterm-screen` itself is
 * renderer-agnostic (present under webgl/canvas/dom alike, unlike a `canvas`
 * element which the 'dom' renderer never creates -- see docs/ai/decision-log.md's
 * ttyd renderer entry), plus the WS hook (`window._S`, injected by the app's
 * existing sub_filter equivalent) reaching OPEN state.
 */
async function waitForTerminalReady(page) {
  await page.waitForSelector('.xterm-screen', { state: 'visible', timeout: 15000 });
  await page.waitForFunction(() => window._S && window._S.readyState === 1, null, { timeout: 15000 });
}

/** Session-row locator on the manager page, scoped by session id. */
function sessionRow(page, id) {
  return page.locator('.session-row', { has: page.locator(`[data-id="${id}"]`) });
}

module.exports = {
  apiListSessions, apiCloseAllSessions, apiCreateSession, createSessionViaUi, waitForTerminalReady, sessionRow,
  startManagedSessionManager,
};
