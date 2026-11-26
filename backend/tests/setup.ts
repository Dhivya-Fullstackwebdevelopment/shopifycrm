process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/crm_test?schema=public';
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-0123456789';
process.env.ENCRYPTION_KEY ??= 'test-encryption-key-0123456789';
process.env.SHOPIFY_API_SECRET = 'shpss_test_secret';
process.env.OPENAI_API_KEY = '';
