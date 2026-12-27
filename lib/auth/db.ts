import { Pool } from 'pg';
import type { Queryable } from '../visitlog';
import { AuthError } from './core';

// 登录链路单独建池：visitlog 的池 max 1、3s 超时是给访问日志的，
// 登录请求不能被日志写入堵住。沿用 ensureSchema 惰性自建表模式，不引入迁移框架。
let pool: Pool | undefined;

export function authDatabase(): Queryable {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new AuthError(503, '登录服务尚未配置完成，请稍后再试。');
  if (!pool) {
    pool = new Pool({
      connectionString: url, max: 3, idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000, statement_timeout: 5000, allowExitOnIdle: true,
    });
    pool.on('error', () => {});
  }
  return pool;
}

const schemas = new WeakMap<Queryable, Promise<void>>();
export function ensureAuthSchema(db: Queryable) {
  let ready = schemas.get(db);
  if (!ready) {
    ready = (async () => {
      await db.query(`CREATE TABLE IF NOT EXISTS users (
        id text PRIMARY KEY,
        email text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_login_at timestamptz
      )`);
      await db.query(`CREATE TABLE IF NOT EXISTS email_codes (
        id bigserial PRIMARY KEY,
        email text NOT NULL,
        code_hash text NOT NULL,
        ip_hash text NOT NULL,
        attempts int NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz
      )`);
      await db.query('CREATE INDEX IF NOT EXISTS email_codes_email_created ON email_codes(email, created_at DESC)');
      await db.query('CREATE INDEX IF NOT EXISTS email_codes_ip_created ON email_codes(ip_hash, created_at DESC)');
      await db.query(`CREATE TABLE IF NOT EXISTS sessions (
        token_hash text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        last_seen_at timestamptz NOT NULL DEFAULT now()
      )`);
      await db.query('CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)');
    })();
    schemas.set(db, ready);
  }
  return ready;
}
