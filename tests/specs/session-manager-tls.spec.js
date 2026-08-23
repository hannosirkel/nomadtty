'use strict';

/* Transport-level coverage for SESSION_MANAGER_TLS_MODE=mtls.
 *
 * These tests deliberately drive the Session Manager as a network peer
 * rather than through a browser: Chromium cannot be given a client
 * certificate per-request, and the property under test is the TLS
 * handshake itself, which never reaches page-level JavaScript. A rejected
 * handshake is the pass condition for most cases here, so an assertion has
 * to observe the socket, not the DOM.
 *
 * Every case runs against a throwaway PKI generated into a temp directory
 * by the openssl CLI. Nothing is committed, so nothing expires in the
 * repository, and the expired-certificate case gets a genuinely expired
 * certificate rather than a mocked clock.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const http = require('http');
const tls = require('tls');
const { once } = require('events');
const { spawn, execFileSync } = require('child_process');
const { test, expect } = require('@playwright/test');
const { isolatedEnv } = require('../helpers/env');

const SESSION_MANAGER = path.join(__dirname, '..', '..', 'server', 'session-manager.js');
const REPO_ROOT = path.join(__dirname, '..', '..');

/* Fixed, spec-local port range: the suite runs with workers: 1 (see
   tests/playwright.config.js), so a simple counter cannot collide with
   itself, and this range is distinct from session-manager-bind-host's. */
let nextPort = 49300;

function openssl(args) {
  execFileSync('openssl', args, { stdio: 'pipe' });
}

/* Issues: a dedicated CA; an unrelated CA; a server certificate valid for
   localhost with extendedKeyUsage=serverAuth; a valid client certificate;
   a client certificate from the unrelated CA; and an expired client
   certificate. Mirrors exactly what cert-manager produces in the real
   deployment (one dedicated CA, one serverAuth leaf, one clientAuth leaf). */
function createPki() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomadtty-tls-'));
  const file = (name) => path.join(dir, name);

  for (const [keyName, certName, subject] of [
    ['ca.key', 'ca.crt', '/CN=nomadtty-test-ca'],
    ['other-ca.key', 'other-ca.crt', '/CN=nomadtty-unrelated-ca'],
  ]) {
    openssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', file(keyName), '-out', file(certName),
      '-days', '1', '-subj', subject]);
  }

  fs.writeFileSync(file('server.ext'),
    'basicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n'
    + 'subjectAltName=DNS:localhost,IP:127.0.0.1\n');
  fs.writeFileSync(file('client.ext'),
    'basicConstraints=CA:FALSE\nextendedKeyUsage=clientAuth\n');

  const csr = (keyName, csrName, subject) => openssl(['req', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', file(keyName), '-out', file(csrName), '-subj', subject]);
  const sign = (csrName, certName, caCert, caKey, ext, extraArgs = []) => openssl([
    'x509', '-req', '-in', file(csrName),
    '-CA', file(caCert), '-CAkey', file(caKey), '-CAcreateserial',
    '-out', file(certName), '-extfile', file(ext), ...extraArgs,
  ]);

  /* `openssl ca` needs a CA database, a serial file and a config section;
     all three are throwaway, alongside the keys in the same temp dir. */
  const signWithValidity = (csrName, certName, ext, startDate, endDate) => {
    fs.writeFileSync(file('ca-index.txt'), '');
    fs.writeFileSync(file('ca-serial'), '01\n');
    fs.writeFileSync(file('ca.cnf'), [
      '[ca]',
      'default_ca = CA_default',
      '',
      '[CA_default]',
      `database = ${file('ca-index.txt')}`,
      `serial = ${file('ca-serial')}`,
      `new_certs_dir = ${dir}`,
      `certificate = ${file('ca.crt')}`,
      `private_key = ${file('ca.key')}`,
      'default_md = sha256',
      'policy = policy_any',
      'email_in_dn = no',
      'unique_subject = no',
      '',
      '[policy_any]',
      'commonName = supplied',
      '',
    ].join('\n'));
    openssl(['ca', '-batch', '-notext', '-config', file('ca.cnf'),
      '-in', file(csrName), '-out', file(certName), '-extfile', file(ext),
      '-startdate', startDate, '-enddate', endDate]);
  };

  csr('server.key', 'server.csr', '/CN=nomadtty.devbox.internal');
  sign('server.csr', 'server.crt', 'ca.crt', 'ca.key', 'server.ext', ['-days', '1']);

  csr('client.key', 'client.csr', '/CN=orange-nomadtty-proxy');
  sign('client.csr', 'client.crt', 'ca.crt', 'ca.key', 'client.ext', ['-days', '1']);

  /* Same CA, same subject -- only the validity window differs, so this
     isolates expiry from every other rejection reason.

     Issued through `openssl ca` rather than `openssl x509 -req`: the latter
     only learned -not_before/-not_after in OpenSSL 3.5, and GitHub's
     ubuntu-latest runner still ships 3.0.x, where the option was rejected
     outright and took the whole PKI (so every test in this file) down with
     it. `openssl ca -startdate/-enddate` has existed since 1.x.
     2026-08-23. See docs/ai/mistakes.md 2026-08-23-002. */
  signWithValidity('client.csr', 'expired-client.crt', 'client.ext',
    '20200101000000Z', '20200102000000Z');

  csr('rogue.key', 'rogue.csr', '/CN=rogue-client');
  sign('rogue.csr', 'rogue.crt', 'other-ca.crt', 'other-ca.key', 'client.ext', ['-days', '1']);

  return {
    dir,
    file,
    read: (name) => fs.readFileSync(file(name)),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

/* A private TMUX_TMPDIR keeps any session these tests create off the
   developer's own tmux server -- the manager kills the sessions it owns on
   shutdown, and this suite runs on the same machine that hosts real work. */
function managerEnv(extra) {
  const tmuxTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomadtty-tls-tmux-'));
  /* isolatedEnv matters especially here: several cases below assert on
     what happens with a *partial* TLS configuration, which inherited
     SESSION_MANAGER_TLS_* values from a deployed service would silently
     complete. */
  return { env: isolatedEnv({ TMUX_TMPDIR: tmuxTmpDir, ...extra }), tmuxTmpDir };
}

function spawnManager(env) {
  return spawn(process.execPath, [SESSION_MANAGER], {
    cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/* Resolves with the process's exit code and stderr. Used by the
   fail-closed cases, where "never listens" is the property under test. */
async function runManagerToExit(extra) {
  const { env, tmuxTmpDir } = managerEnv(extra);
  const child = spawnManager(env);
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
  const [code] = await once(child, 'exit');
  clearTimeout(timer);
  fs.rmSync(tmuxTmpDir, { recursive: true, force: true });
  return { code, stderr };
}

async function startTlsManager(pki) {
  const port = nextPort++;
  const { env, tmuxTmpDir } = managerEnv({
    SESSION_MANAGER_PORT: String(port),
    SESSION_MANAGER_HOST: '127.0.0.1',
    TTYD_BASE_PORT: String(nextPort++ + 400),
    SESSION_MANAGER_TLS_MODE: 'mtls',
    SESSION_MANAGER_TLS_CERT: pki.file('server.crt'),
    SESSION_MANAGER_TLS_KEY: pki.file('server.key'),
    SESSION_MANAGER_TLS_CLIENT_CA: pki.file('ca.crt'),
  });
  const child = spawnManager(env);
  child.stderr.resume();
  child.stdout.resume();

  const deadline = Date.now() + 10000;
  let lastError;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('mTLS manager exited during startup');
    try {
      await tlsRequest(pki, port, { certName: 'client.crt', keyName: 'client.key' });
      return {
        port,
        child,
        async stop() {
          if (child.exitCode === null) {
            child.kill('SIGTERM');
            await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 3000))]);
            if (child.exitCode === null) child.kill('SIGKILL');
          }
          fs.rmSync(tmuxTmpDir, { recursive: true, force: true });
        },
      };
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  child.kill('SIGKILL');
  fs.rmSync(tmuxTmpDir, { recursive: true, force: true });
  throw lastError;
}

/* Rejects on handshake failure, which is what most cases here assert. */
function tlsRequest(pki, port, { certName, keyName, requestPath = '/api/sessions', method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method,
      servername: 'localhost',
      ca: pki.read('ca.crt'),
      ...(certName ? { cert: pki.read(certName), key: pki.read(keyName) } : {}),
      ...(body ? { headers: { 'Content-Type': 'application/json' } } : {}),
      timeout: 8000,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('tls request timed out')));
    if (body) request.write(JSON.stringify(body));
    request.end();
  });
}

test.describe('session manager mTLS transport', () => {
  let pki;

  test.beforeAll(() => { pki = createPki(); });
  test.afterAll(() => { pki.cleanup(); });

  test('accepts a client certificate issued by the configured CA', async () => {
    const manager = await startTlsManager(pki);
    try {
      const response = await tlsRequest(pki, manager.port, { certName: 'client.crt', keyName: 'client.key' });
      expect(response.status).toBe(200);
      expect(JSON.parse(response.body)).toHaveProperty('sessions');
    } finally {
      await manager.stop();
    }
  });

  test('rejects a connection presenting no client certificate', async () => {
    const manager = await startTlsManager(pki);
    try {
      await expect(tlsRequest(pki, manager.port, {})).rejects.toThrow();
    } finally {
      await manager.stop();
    }
  });

  test('rejects a client certificate from an unrelated CA', async () => {
    const manager = await startTlsManager(pki);
    try {
      await expect(tlsRequest(pki, manager.port, { certName: 'rogue.crt', keyName: 'rogue.key' }))
        .rejects.toThrow();
    } finally {
      await manager.stop();
    }
  });

  test('rejects an expired client certificate', async () => {
    const manager = await startTlsManager(pki);
    try {
      await expect(tlsRequest(pki, manager.port, { certName: 'expired-client.crt', keyName: 'client.key' }))
        .rejects.toThrow();
    } finally {
      await manager.stop();
    }
  });

  test('exposes no plaintext listener on the mTLS port', async () => {
    const manager = await startTlsManager(pki);
    try {
      await expect(new Promise((resolve, reject) => {
        const request = http.get({ host: '127.0.0.1', port: manager.port, path: '/', timeout: 5000 }, (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        });
        request.on('error', reject);
        request.on('timeout', () => request.destroy(new Error('plaintext request timed out')));
      })).rejects.toThrow();
    } finally {
      await manager.stop();
    }
  });

  /* The terminal itself is a WebSocket, so proving HTTP works over TLS is
     not enough: the upgrade path is a separate code path on the server
     (server.on('upgrade')) and would be the thing to break if the listener
     were built in a way that lost the raw socket. */
  test('carries a terminal WebSocket upgrade over TLS', async () => {
    const manager = await startTlsManager(pki);
    try {
      const created = await tlsRequest(pki, manager.port, {
        certName: 'client.crt', keyName: 'client.key',
        requestPath: '/api/sessions', method: 'POST', body: { label: 'tls-upgrade' },
      });
      expect(created.status).toBe(201);
      const { id } = JSON.parse(created.body);

      const responseLine = await new Promise((resolve, reject) => {
        const socket = tls.connect({
          host: '127.0.0.1',
          port: manager.port,
          servername: 'localhost',
          ca: pki.read('ca.crt'),
          cert: pki.read('client.crt'),
          key: pki.read('client.key'),
        }, () => {
          socket.write(
            `GET /term/${id}/ws HTTP/1.1\r\n`
            + 'Host: localhost\r\n'
            + 'Upgrade: websocket\r\n'
            + 'Connection: Upgrade\r\n'
            + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n'
            + 'Sec-WebSocket-Version: 13\r\n'
            + 'Sec-WebSocket-Protocol: tty\r\n'
            + '\r\n',
          );
        });
        let buffered = '';
        socket.setTimeout(10000, () => reject(new Error('websocket upgrade timed out')));
        socket.on('data', (chunk) => {
          buffered += chunk.toString('latin1');
          if (buffered.includes('\r\n')) {
            socket.destroy();
            resolve(buffered.split('\r\n')[0]);
          }
        });
        socket.on('error', reject);
      });

      expect(responseLine).toContain('101');

      await tlsRequest(pki, manager.port, {
        certName: 'client.crt', keyName: 'client.key',
        requestPath: `/api/sessions/${id}`, method: 'DELETE',
      });
    } finally {
      await manager.stop();
    }
  });
});

test.describe('session manager mTLS fail-closed configuration', () => {
  let pki;

  test.beforeAll(() => { pki = createPki(); });
  test.afterAll(() => { pki.cleanup(); });

  test('refuses to start in mTLS mode without certificate paths', async () => {
    const { code, stderr } = await runManagerToExit({
      SESSION_MANAGER_PORT: String(nextPort++),
      SESSION_MANAGER_TLS_MODE: 'mtls',
    });
    expect(code).not.toBe(0);
    expect(stderr).toContain('SESSION_MANAGER_TLS_CERT');
  });

  test('refuses to start in mTLS mode when certificate material is unreadable', async () => {
    const { code, stderr } = await runManagerToExit({
      SESSION_MANAGER_PORT: String(nextPort++),
      SESSION_MANAGER_TLS_MODE: 'mtls',
      SESSION_MANAGER_TLS_CERT: pki.file('does-not-exist.crt'),
      SESSION_MANAGER_TLS_KEY: pki.file('server.key'),
      SESSION_MANAGER_TLS_CLIENT_CA: pki.file('ca.crt'),
    });
    expect(code).not.toBe(0);
    expect(stderr).toContain('does-not-exist.crt');
  });

  test('refuses to start with a partial TLS configuration', async () => {
    const { code, stderr } = await runManagerToExit({
      SESSION_MANAGER_PORT: String(nextPort++),
      SESSION_MANAGER_TLS_MODE: 'mtls',
      SESSION_MANAGER_TLS_CERT: pki.file('server.crt'),
      SESSION_MANAGER_TLS_KEY: pki.file('server.key'),
    });
    expect(code).not.toBe(0);
    expect(stderr).toContain('SESSION_MANAGER_TLS_CLIENT_CA');
  });

  /* Certificate paths present with the mode left off is the shape a
     half-finished deployment takes; silently serving plaintext there is
     precisely the failure this mode exists to prevent. */
  test('refuses to start when TLS material is configured but the mode is not', async () => {
    const { code, stderr } = await runManagerToExit({
      SESSION_MANAGER_PORT: String(nextPort++),
      SESSION_MANAGER_TLS_CERT: pki.file('server.crt'),
    });
    expect(code).not.toBe(0);
    expect(stderr).toContain('SESSION_MANAGER_TLS_MODE');
  });

  test('refuses to start with an unrecognised TLS mode', async () => {
    const { code, stderr } = await runManagerToExit({
      SESSION_MANAGER_PORT: String(nextPort++),
      SESSION_MANAGER_TLS_MODE: 'tls',
    });
    expect(code).not.toBe(0);
    expect(stderr).toContain('SESSION_MANAGER_TLS_MODE');
  });
});
