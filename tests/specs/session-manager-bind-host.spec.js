'use strict';

const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { test, expect } = require('@playwright/test');
const { isolatedEnv } = require('../helpers/env');

const SESSION_MANAGER = path.join(__dirname, '..', '..', 'server', 'session-manager.js');
let nextPort = 49100;

function request(host, port) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host, port, path: '/', timeout: 5000 }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('request timed out')));
  });
}

async function startManager(host) {
  const port = nextPort++;
  const child = spawn('node', [SESSION_MANAGER], {
    env: isolatedEnv({ SESSION_MANAGER_PORT: String(port), ...(host ? { SESSION_MANAGER_HOST: host } : {}) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const address = host || '127.0.0.1';
  const deadline = Date.now() + 5000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      await request(address, port);
      return { child, address, port };
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  child.kill('SIGTERM');
  throw lastError;
}

async function stopManager(child) {
  if (child.exitCode !== null) return;
  await new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill('SIGTERM');
  });
}

test('session manager defaults to the loopback address', async () => {
  const manager = await startManager();
  try {
    await expect.poll(() => request(manager.address, manager.port)).toBe(200);
  } finally {
    await stopManager(manager.child);
  }
});

test('session manager binds to SESSION_MANAGER_HOST', async () => {
  const manager = await startManager('127.0.0.2');
  try {
    await expect.poll(() => request(manager.address, manager.port)).toBe(200);
  } finally {
    await stopManager(manager.child);
  }
});
