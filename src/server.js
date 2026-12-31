const config = require('./config');
const { createApp } = require('./app');
const { connectDB, disconnectDB } = require('./db');

async function main() {
  await connectDB(config.mongoUri);
  const app = createApp();

  const server = app.listen(config.port, () => {
    console.log(`Order Management API listening on port ${config.port} (${config.env})`);
  });

  // Graceful shutdown: stop accepting connections, finish in-flight requests, close the DB.
  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
