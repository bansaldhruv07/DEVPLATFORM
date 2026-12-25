/**
 * Data migrations.
 *   npm run migrate              show what would change (writes nothing)
 *   npm run migrate -- --apply   make the changes
 * Back up the database before applying.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { legacyTasks } from './migrations/001-legacy-tasks';
import { runMigrations } from './migrations/runner';

const main = async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  const apply = process.argv.includes('--apply');

  // Creating indexes or collections on connect would make a dry run write.
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  await mongoose.connect(uri, {
    ...(process.env.DB_NAME ? { dbName: process.env.DB_NAME } : {}),
    serverSelectionTimeoutMS: 8000,
  });

  console.log(`Database: ${mongoose.connection.name} (${apply ? 'APPLYING' : 'dry run, nothing is written'})`);
  const results = await runMigrations([legacyTasks], apply);

  if (results.length === 0) console.log('No pending migrations.');
  for (const r of results) {
    console.log(
      `${r.name}: found ${r.found}, ${apply ? 'changed' : 'would change'} ${r.changed}, skipped ${r.skipped}`
    );
  }
  await mongoose.disconnect();
};

main().catch(async (error: Error) => {
  console.error(error.message);
  await mongoose.disconnect();
  process.exit(1);
});
