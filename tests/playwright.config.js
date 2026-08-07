'use strict';

const fs = require('fs');
const path = require('path');
const { defineConfig, devices } = require('@playwright/test');
const os = require('os');
const {
  SESSION_MANAGER_PORT, TTYD_BASE_PORT, BASE_URL, MCP_PORT, MCP_HOST, MCP_AUTH_TOKEN, MCP_FOLLOW_MAX_SECONDS,
  isolatedEnv,
} = require('./helpers/env');

/* The suite's own tmux server, separate from the host's. Combined with
 * SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS=0 below this is belt and braces:
 * the manager will not go looking for host sessions, and could not see them
 * if it did. Both matter because the suite's teardown deletes every session
 * the manager knows about, and delete means `tmux kill-session`. */
const TEST_TMUX_TMPDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nomadtty-suite-tmux-'));

/* This sandbox pre-installs Chromium at a fixed path for a specific
 * Playwright build; `npm install` here can float @playwright/test to a
 * newer version that expects a different browser revision than what's on
 * disk. Point at the pre-installed binary when present so `npx playwright
 * test` doesn't need a network fetch; elsewhere (a normal dev machine or
 * CI without this path) fall back to Playwright's own resolution, which
 * expects `npx playwright install chromium` to have been run. */
const PREINSTALLED_CHROMIUM = '/opt/pw-browsers/chromium';
const executablePath = fs.existsSync(PREINSTALLED_CHROMIUM) ? PREINSTALLED_CHROMIUM : undefined;

module.exports = defineConfig({
  testDir: './specs',
  globalTeardown: require.resolve('./global-teardown.js'),
  timeout: 30000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  /* The Session Manager keeps its session registry in a single in-memory
   * Map (server/session-manager.js) shared by every browser context that
   * talks to it. Running specs in parallel workers would make one test's
   * sessions show up in another's "session list" assertions, so this
   * suite trades parallel speed for a deterministic shared-state server. */
  workers: 1,
  retries: 0,
  /* 'html' output path matches .github/workflows/ci.yml's "Upload Playwright
   * report on failure" step -- without it, that step always warned "No
   * files were found" and silently never uploaded a real trace.zip/
   * error-context.md on any CI failure, list-only never wrote them to disk. */
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
  ],
  webServer: {
    /* main.js (not session-manager.js directly) so the MCP listener boots
     * too -- server/session-manager.js itself stays independently runnable
     * unchanged (see its own require.main guard); this only changes which
     * entry point the test run uses. */
    command: `node ${path.join(__dirname, '..', 'server', 'main.js')}`,
    url: `${BASE_URL}/api/sessions`,
    reuseExistingServer: false,
    timeout: 15000,
    /* isolatedEnv, not a bare object: Playwright merges `env` over
     * process.env, so anything NomadTTY-owned that is set in the shell but
     * absent here would still reach the server. Stripping first makes this
     * list the complete configuration. */
    env: isolatedEnv({
      SESSION_MANAGER_HOST: '127.0.0.1',
      SESSION_MANAGER_PORT,
      SESSION_MANAGER_TLS_MODE: 'disabled',
      SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS: '0',
      SESSION_MANAGER_PRESERVE_TMUX_ON_SHUTDOWN: '0',
      TTYD_BASE_PORT,
      MCP_PORT,
      MCP_HOST,
      MCP_AUTH_TOKEN,
      MCP_FOLLOW_MAX_SECONDS,
      TMUX_TMPDIR: TEST_TMUX_TMPDIR,
    }),
  },
});
