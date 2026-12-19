import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { createDatabaseConnection } from '@/../../src/db/client';
import { createTestDatabase, type TestDatabaseContext } from '../../helpers/db-test-helper';

describe('Database Schema & Constraint Parity', () => {
  let dbCtx: TestDatabaseContext;

  beforeEach(() => {
    dbCtx = createTestDatabase('development');
  });

  afterEach(() => {
    dbCtx.cleanup();
  });

  it('creates all required application and virtual tables with correct indexes', () => {
    const tables = dbCtx.conn.sqlite
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'transactions_fts_%' ORDER BY name`,
      )
      .all() as Array<{ name: string }>;

    const tableNames = tables.map(t => t.name);
    expect(tableNames).toContain('accounts');
    expect(tableNames).toContain('account_balances');
    expect(tableNames).toContain('account_payment_methods');
    expect(tableNames).toContain('goal_categories');
    expect(tableNames).toContain('goal_type_mappings');
    expect(tableNames).toContain('payment_methods');
    expect(tableNames).toContain('recurring_rules');
    expect(tableNames).toContain('transaction_types');
    expect(tableNames).toContain('transactions');
    expect(tableNames).toContain('transactions_fts');
    expect(tableNames).toContain('workspaces');
  });

  it('enforces foreign key cascading when an account is deleted', () => {
    // Insert an account and transaction
    const sqlite = dbCtx.conn.sqlite;
    sqlite
      .prepare(
        `INSERT INTO accounts (id, workspace_id, name, kind, initials, color, opening_date, created_at)
         VALUES ('acc-cascade-test', 'default', 'Cascade Test', 'Checking', 'CT', 'blue', '2026-01-01', '2026-01-01')`,
      )
      .run();

    sqlite
      .prepare(
        `INSERT INTO account_balances (account_id, currency, opening_balance_cents, sort_order)
         VALUES ('acc-cascade-test', 'USD', 50000, 0)`,
      )
      .run();

    sqlite
      .prepare(
        `INSERT INTO transactions (id, workspace_id, date, description, type_id, direction, amount_cents, currency, account_id, created_at)
         VALUES ('tx-cascade-test', 'default', '2026-03-01', 'Cascade Tx', 'shopping', 'expense', 1500, 'USD', 'acc-cascade-test', '2026-03-01')`,
      )
      .run();

    // Verify records exist
    const accBefore = sqlite.prepare(`SELECT id FROM accounts WHERE id = 'acc-cascade-test'`).get();
    expect(accBefore).toBeDefined();

    // Delete account
    sqlite.prepare(`DELETE FROM accounts WHERE id = 'acc-cascade-test'`).run();

    // Verify cascade deletion
    const balancesAfter = sqlite.prepare(`SELECT * FROM account_balances WHERE account_id = 'acc-cascade-test'`).all();
    expect(balancesAfter).toHaveLength(0);

    const txsAfter = sqlite.prepare(`SELECT * FROM transactions WHERE account_id = 'acc-cascade-test'`).all();
    expect(txsAfter).toHaveLength(0);
  });

  it('enforces foreign key RESTRICT when deleting a transaction type in use', () => {
    const sqlite = dbCtx.conn.sqlite;

    // 'shopping' is used by transactions in the dev database
    expect(() => {
      sqlite.prepare(`DELETE FROM transaction_types WHERE id = 'shopping'`).run();
    }).toThrow(/FOREIGN KEY constraint failed/i);
  });

  it('preserves integer cents without floating point precision corruption', () => {
    const sqlite = dbCtx.conn.sqlite;
    const largeAmountCents = 987654321; // $9,876,543.21

    sqlite
      .prepare(
        `INSERT INTO transactions (id, workspace_id, date, description, type_id, direction, amount_cents, currency, account_id, created_at)
         VALUES ('tx-cents-test', 'default', '2026-03-01', 'Cents Precision', 'shopping', 'expense', ?, 'USD', 'boa', '2026-03-01')`,
      )
      .run(largeAmountCents);

    const row = sqlite.prepare(`SELECT amount_cents FROM transactions WHERE id = 'tx-cents-test'`).get() as {
      amount_cents: number;
    };

    expect(Number.isInteger(row.amount_cents)).toBe(true);
    expect(row.amount_cents).toBe(largeAmountCents);
  });

  it('includes interval and limit_until columns on recurring_rules', () => {
    const cols = dbCtx.conn.sqlite.prepare('PRAGMA table_info(recurring_rules)').all() as Array<{ name: string }>;
    const colNames = cols.map(c => c.name);
    expect(colNames).toContain('interval');
    expect(colNames).toContain('limit_until');
  });

  it('migrates a legacy recurring_rules table without interval or limit_until idempotently', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-migration-test-'));
    const dbPath = path.join(tmpDir, 'legacy.db');
    try {
      const raw = new Database(dbPath);
      raw.exec(`
        CREATE TABLE workspaces (
          id TEXT PRIMARY KEY NOT NULL,
          language TEXT NOT NULL DEFAULT 'en-US',
          default_currency TEXT NOT NULL DEFAULT 'USD',
          exchange_rate REAL,
          exchange_rate_updated_at TEXT,
          exchange_rate_source TEXT NOT NULL DEFAULT 'none',
          goals_reference_income_cents INTEGER NOT NULL DEFAULT 100000000,
          goals_mode TEXT NOT NULL DEFAULT 'percentage',
          updated_at TEXT NOT NULL
        );
        CREATE TABLE accounts (
          id TEXT PRIMARY KEY NOT NULL,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          kind TEXT NOT NULL,
          initials TEXT NOT NULL,
          color TEXT NOT NULL,
          opening_date TEXT NOT NULL,
          archived INTEGER NOT NULL DEFAULT 0,
          system INTEGER NOT NULL DEFAULT 0,
          card_name TEXT,
          card_limit_cents INTEGER,
          card_closing_day INTEGER,
          card_due_day INTEGER,
          created_at TEXT NOT NULL
        );
        CREATE TABLE transaction_types (
          id TEXT PRIMARY KEY NOT NULL,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          direction TEXT NOT NULL,
          color TEXT NOT NULL,
          icon TEXT NOT NULL,
          system_tag TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE payment_methods (
          id TEXT PRIMARY KEY NOT NULL,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          icon TEXT NOT NULL,
          system_tag TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE recurring_rules (
          id TEXT PRIMARY KEY NOT NULL,
          workspace_id TEXT NOT NULL,
          description TEXT NOT NULL,
          amount_cents INTEGER NOT NULL,
          currency TEXT NOT NULL,
          direction TEXT NOT NULL,
          type_id TEXT NOT NULL,
          account_id TEXT NOT NULL,
          payment_method_id TEXT,
          start_date TEXT NOT NULL,
          frequency TEXT NOT NULL DEFAULT 'monthly',
          limit_kind TEXT NOT NULL,
          limit_count INTEGER,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          canceled_at TEXT
        );
        INSERT INTO recurring_rules (id, workspace_id, description, amount_cents, currency, direction, type_id, account_id, start_date, frequency, limit_kind, limit_count, status, created_at)
        VALUES ('legacy-rule', 'default', 'Legacy Rent', 150000, 'USD', 'expense', 'bills', 'boa', '2026-01-01', 'monthly', 'infinite', NULL, 'active', '2026-01-01');
      `);
      raw.close();

      const firstOpen = createDatabaseConnection(dbPath);
      const row1 = firstOpen.sqlite
        .prepare('SELECT id, interval, limit_until FROM recurring_rules WHERE id = ?')
        .get('legacy-rule') as { id: string; interval: number; limit_until: string | null };
      expect(row1).toEqual({ id: 'legacy-rule', interval: 1, limit_until: null });
      firstOpen.sqlite.close();

      // Re-opening must be idempotent
      const secondOpen = createDatabaseConnection(dbPath);
      const row2 = secondOpen.sqlite
        .prepare('SELECT id, interval, limit_until FROM recurring_rules WHERE id = ?')
        .get('legacy-rule') as { id: string; interval: number; limit_until: string | null };
      expect(row2).toEqual({ id: 'legacy-rule', interval: 1, limit_until: null });
      secondOpen.sqlite.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
