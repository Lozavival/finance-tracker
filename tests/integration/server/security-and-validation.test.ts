import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { createFinanceApiMiddleware, type FinanceApiMiddleware } from '../../../src/server/apiPlugin';
import { startServer, type ServerHandle } from '../../../electron/server';

function rawHttpRequest(
  port: number,
  options: {
    method?: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: options.method ?? 'GET',
        path: options.path,
        headers: options.headers,
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

describe('Server Security, Traversal & HTTP Validation', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it('rejects untrusted Host headers, null-byte URLs, and path-prefix traversal in Electron server', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-sec-srv-'));
    const distDir = path.join(tmpRoot, 'dist');
    const siblingDir = path.join(tmpRoot, 'dist-secret');
    fs.mkdirSync(distDir, { recursive: true });
    fs.mkdirSync(siblingDir, { recursive: true });
    fs.writeFileSync(path.join(distDir, 'index.html'), '<html><body>SPA</body></html>');
    fs.writeFileSync(path.join(siblingDir, 'secret.txt'), 'TOP_SECRET');
    fs.writeFileSync(path.join(tmpRoot, 'secret.txt'), 'TOP_SECRET');

    const dbPath = path.join(tmpRoot, 'test.db');
    let handle: ServerHandle | null = null;
    try {
      handle = await startServer({ distDir, dbPath, mode: 'development', port: 0 });
      const { port } = handle;
      cleanups.push(async () => {
        await handle?.close();
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      });

      const badHost = await rawHttpRequest(port, {
        path: '/',
        headers: { Host: 'evil.example:3000' },
      });
      expect(badHost.status).toBe(403);

      const nullByte = await rawHttpRequest(port, {
        path: '/%00.js',
      });
      expect(nullByte.status).toBe(400);

      const parentTraversal = await rawHttpRequest(port, {
        path: '/..%2Fsecret.txt',
      });
      expect(parentTraversal.body).not.toContain('TOP_SECRET');

      const siblingTraversal = await rawHttpRequest(port, {
        path: '/..%2Fdist-secret%2Fsecret.txt',
      });
      expect(siblingTraversal.body).not.toContain('TOP_SECRET');
    } catch (err) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
      throw err;
    }
  });

  it('validates workspace query params, Content-Type, Origin, card removal, and typed error status codes', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-sec-api-'));
    const dbPath = path.join(tmpRoot, 'api.db');
    let middleware: FinanceApiMiddleware | null = null;
    const server = http.createServer((req, res) => {
      if (!middleware) {
        res.statusCode = 500;
        res.end();
        return;
      }
      void middleware(req, res, () => {
        res.statusCode = 404;
        res.end();
      });
    });

    middleware = createFinanceApiMiddleware({ dbPath, mode: 'development' });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected address');
    const { port } = addr;

    cleanups.push(async () => {
      await new Promise<void>(resolve => server.close(() => resolve()));
      middleware?.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    });

    const invalidQuery = await rawHttpRequest(port, { path: '/api/workspace?windowDays=not-a-number' });
    expect(invalidQuery.status).toBe(400);

    const validQuery = await rawHttpRequest(port, { path: '/api/workspace?windowDays=30' });
    expect(validQuery.status).toBe(200);
    const workspace = JSON.parse(validQuery.body) as { settings: { accounts: Array<{ id: string; card?: unknown }> } };

    const missingContentType = await rawHttpRequest(port, {
      method: 'POST',
      path: '/api/rpc',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'deleteAccount', payload: { id: 'missing-id' } }),
    });
    expect(missingContentType.status).toBe(415);

    const badOrigin = await rawHttpRequest(port, {
      method: 'POST',
      path: '/api/rpc',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://evil.example',
      },
      body: JSON.stringify({ action: 'deleteAccount', payload: { id: 'missing-id' } }),
    });
    expect(badOrigin.status).toBe(403);

    const notFoundDelete = await rawHttpRequest(port, {
      method: 'POST',
      path: '/api/rpc',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'deleteAccount', payload: { id: 'missing-id' } }),
    });
    expect(notFoundDelete.status).toBe(404);

    const systemTypeConflict = await rawHttpRequest(port, {
      method: 'POST',
      path: '/api/rpc',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'reassignAndDeleteTransactionType',
        payload: { fromTypeId: 'transfer', toTypeId: 'food' },
      }),
    });
    expect(systemTypeConflict.status).toBe(409);

    const cardAccount = workspace.settings.accounts.find(a => Boolean(a.card));
    expect(cardAccount).toBeDefined();

    const removeCardRes = await rawHttpRequest(port, {
      method: 'POST',
      path: '/api/rpc',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'updateAccount',
        payload: { id: cardAccount!.id, changes: { card: null } },
      }),
    });
    expect(removeCardRes.status).toBe(200);

    const reloadedRes = await rawHttpRequest(port, { path: '/api/workspace?windowDays=30' });
    const reloaded = JSON.parse(reloadedRes.body) as {
      settings: { accounts: Array<{ id: string; card?: unknown }> };
    };
    const updatedAcc = reloaded.settings.accounts.find(a => a.id === cardAccount!.id);
    expect(updatedAcc?.card).toBeUndefined();
  });
});
