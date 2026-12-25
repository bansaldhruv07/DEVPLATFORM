import mongoose from 'mongoose';

export interface MigrationResult {
  found: number;
  changed: number;
  skipped: number;
}

export interface Migration {
  name: string;
  /** With `apply` false it must only read, and report what it would do. */
  run(apply: boolean): Promise<MigrationResult>;
}

/** Run the migrations that have not been applied yet, in order. */
export const runMigrations = async (migrations: Migration[], apply: boolean) => {
  const applied = mongoose.connection.collection<{ _id: string; appliedAt: Date }>('migrations');
  const done = new Set((await applied.find().toArray()).map((m) => m._id));
  const results: Array<{ name: string } & MigrationResult> = [];

  for (const migration of migrations) {
    if (done.has(migration.name)) continue;
    results.push({ name: migration.name, ...(await migration.run(apply)) });
    if (apply) await applied.insertOne({ _id: migration.name, appliedAt: new Date() });
  }

  return results;
};
