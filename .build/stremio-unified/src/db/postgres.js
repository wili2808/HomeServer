import pg from 'pg';

const { Pool } = pg;

const DATABASE_URL = process.env.DATABASE_URL;

const dummyPool = {
  query: async () => { throw new Error('No database configured'); },
  connect: async () => { throw new Error('No database configured'); },
  on: () => {}
};

export const postgresPool = DATABASE_URL
  ? new Pool({
      connectionString: DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000
    })
  : dummyPool;

if (DATABASE_URL) {
  postgresPool.on('error', (err) => {
    console.error('[DB] Unexpected error on idle client:', err.message);
  });
}

export async function initializeDatabase() {
  if (!DATABASE_URL) {
    console.warn('[DB] No DATABASE_URL set, skipping database initialization');
    return false;
  }
  try {
    const client = await postgresPool.connect();
    await client.query(`
      CREATE TABLE IF NOT EXISTS trakt_tokens (
        id SERIAL PRIMARY KEY,
        config_id VARCHAR(64) UNIQUE,
        user_id VARCHAR(64) UNIQUE,
        access_token TEXT NOT NULL,
        refresh_token TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS watched_history (
        id SERIAL PRIMARY KEY,
        user_id VARCHAR(64) NOT NULL,
        imdb_id VARCHAR(16) NOT NULL,
        media_type VARCHAR(8) NOT NULL,
        season INTEGER,
        episode INTEGER,
        watched_at TIMESTAMP,
        UNIQUE(user_id, imdb_id, season, episode)
      );

      CREATE TABLE IF NOT EXISTS user_configs (
        config_id VARCHAR(64) PRIMARY KEY,
        encrypted_config BYTEA NOT NULL,
        iv BYTEA NOT NULL,
        auth_tag BYTEA NOT NULL,
        user_id VARCHAR(64),
        device_id VARCHAR(128),
        revoked BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ
      );

      CREATE INDEX IF NOT EXISTS idx_user_configs_expires
        ON user_configs (expires_at);
    `);
    client.release();
    console.log('[DB] Schema initialized');
    return true;
  } catch (err) {
    console.error('[DB] Initialization error:', err.message);
    return false;
  }
}
