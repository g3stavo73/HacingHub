import { loadConfig } from './config.js';
import { Database } from './db/database.js';
import { migrate } from './db/migrate.js';
import { buildApp } from './app.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new Database(config.dbPath);
  migrate(db);
  const { app } = await buildApp(config, db);
  try {
    await app.listen({ host: config.host, port: config.port });
    app.log.info(
      {
        port: config.port,
        dataDir: config.dataDir,
        aiWorker: config.aiWorkerUrl,
        policyEngine: config.policyEngineUrl ?? 'disabled',
      },
      'HacingHub API listening',
    );
  } catch (error) {
    app.log.error({ err: error }, 'Failed to start HacingHub API');
    process.exitCode = 1;
    await app.close();
    db.close();
    return;
  }

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down');
    try {
      await app.close();
    } finally {
      db.close();
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void main();
