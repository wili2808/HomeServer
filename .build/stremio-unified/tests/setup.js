import 'dotenv/config';

process.env.PORT = '0';
process.env.DATABASE_URL = '';
process.env.REDIS_URL = '';
process.env.TMDB_API_KEY = 'test_key';
process.env.TRAKT_CLIENT_ID = 'test_client_id';
process.env.TRAKT_CLIENT_SECRET = 'test_client_secret';
process.env.SERVER_URL = 'http://localhost:0';
process.env.PUBLIC_URL = 'http://test.local';
process.env.ACTION_SECRET = 'test-action-secret';
// Clave fija de 64 hex para la config server-side (F03).
process.env.CONFIG_ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
process.env.TRUST_PROXY = '0';
process.env.RATE_LIMIT_MAX = '10000';
process.env.AUTH_RATE_LIMIT_MAX = '10000';
process.env.API_RATE_LIMIT_MAX = '10000';
process.env.CONFIGURE_RATE_LIMIT_MAX = '10000';
process.env.LOGIN_RATE_LIMIT_MAX = '10000';
process.env.SESSION_SECRET = 'test-session-secret';
