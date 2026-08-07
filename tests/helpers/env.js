'use strict';

/* Central place for the ports this test run uses, so the Playwright config
 * (which spawns the server) and the specs (which build URLs) never drift.
 * Deliberately distinct from the app's own defaults (4000 / 47900 / 4200)
 * so a test run never collides with a real NomadTTY instance on the same
 * host.
 *
 * Overrides come from NOMADTTY_TEST_* rather than from the app's own
 * variable names, and that distinction is load-bearing. A NomadTTY service
 * exports SESSION_MANAGER_* and MCP_* into the environment of every shell
 * it hosts, so a suite that honoured those names would silently reconfigure
 * itself to *be* the production instance the moment anyone ran it from a
 * NomadTTY terminal -- binding the live port and, with
 * SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS=1 inherited, adopting every one
 * of the user's real tmux sessions into a registry whose teardown then
 * destroys them. See isolatedEnv() below, which closes the same hole for
 * every child process the suite spawns. */
const SESSION_MANAGER_PORT = process.env.NOMADTTY_TEST_SESSION_MANAGER_PORT || '4171';
const TTYD_BASE_PORT = process.env.NOMADTTY_TEST_TTYD_BASE_PORT || '48910';
const BASE_URL = `http://127.0.0.1:${SESSION_MANAGER_PORT}`;

/* MCP_HOST is pinned to loopback for the test run regardless of the app's
 * own LAN-facing default (0.0.0.0) -- these tests only need to reach the
 * server from the same machine, and loopback avoids the boot-time refusal
 * server/mcp/auth.js applies to a non-loopback bind with no token. The
 * token itself is still a real fixed value so auth enforcement (not just
 * "auth disabled") is exercised end-to-end by the tests. */
const MCP_PORT = process.env.NOMADTTY_TEST_MCP_PORT || '4172';
const MCP_HOST = '127.0.0.1';
const MCP_AUTH_TOKEN = 'test-suite-fixed-token-do-not-use-in-production';
const MCP_URL = `http://${MCP_HOST}:${MCP_PORT}/mcp`;
/* read_terminal_contents' follow mode runs for this long regardless of
 * activity (see server/mcp/tools.js) -- shortened for the test run so the
 * follow-mode spec doesn't take the app's 30s production default. */
const MCP_FOLLOW_MAX_SECONDS = process.env.NOMADTTY_TEST_MCP_FOLLOW_MAX_SECONDS || '3';

/* Every variable a running NomadTTY service puts into its own terminals'
 * environment. None of them may leak into a server this suite spawns:
 * inheriting the port makes the test server fight the real one for the
 * socket, inheriting the tmux management flags makes it adopt and later
 * destroy real sessions, and inheriting the TLS settings makes it demand
 * client certificates the tests do not have. */
const NOMADTTY_OWNED_ENV = [
  'SESSION_MANAGER_HOST',
  'SESSION_MANAGER_PORT',
  'SESSION_MANAGER_TLS_MODE',
  'SESSION_MANAGER_TLS_CERT',
  'SESSION_MANAGER_TLS_KEY',
  'SESSION_MANAGER_TLS_CLIENT_CA',
  'SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS',
  'SESSION_MANAGER_PRESERVE_TMUX_ON_SHUTDOWN',
  'SESSION_MANAGER_START_DIR',
  'SESSION_MANAGER_SCROLL_LINES_MAX',
  'TTYD_BASE_PORT',
  'TTYD_RENDERER_TYPE',
  'MCP_HOST',
  'MCP_PORT',
  'MCP_AUTH_TOKEN',
  'MCP_FOLLOW_MAX_SECONDS',
  /* Set by tmux inside a terminal; leaving them set makes a nested
     `tmux new-session` attach to the outer server instead of the private
     one a caller just configured. */
  'TMUX',
  'TMUX_PANE',
];

/**
 * Builds a child-process environment with every NomadTTY-owned variable
 * stripped, then applies the caller's explicit values. Use this instead of
 * spreading process.env directly whenever the suite spawns a server.
 */
function isolatedEnv(overrides = {}) {
  const env = { ...process.env };
  for (const name of NOMADTTY_OWNED_ENV) delete env[name];
  return { ...env, ...overrides };
}

module.exports = {
  SESSION_MANAGER_PORT, TTYD_BASE_PORT, BASE_URL,
  MCP_PORT, MCP_HOST, MCP_AUTH_TOKEN, MCP_URL, MCP_FOLLOW_MAX_SECONDS,
  NOMADTTY_OWNED_ENV, isolatedEnv,
};
