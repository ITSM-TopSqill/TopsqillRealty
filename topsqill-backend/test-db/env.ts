// Every service reads its settings on import; point them at the test database.
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.JWT_SECRET ??= "test-db-secret-".padEnd(40, "x");
process.env.NODE_ENV = "test";
