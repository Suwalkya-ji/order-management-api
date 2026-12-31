module.exports = {
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/tests/setupEnv.js'],
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  testTimeout: 60_000,
  collectCoverageFrom: ['src/**/*.js', '!src/server.js'],
};
