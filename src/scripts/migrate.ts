import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import dotenv from "dotenv";

dotenv.config();

async function runMigrations() {
  try {
    console.log("🚀 Running migrations...");

    // Create migration client
    const migrationClient = postgres(process.env.DATABASE_URL!, { max: 1 });
    const migrationDb = drizzle(migrationClient);

    await migrate(migrationDb, {
      migrationsFolder: "./src/db/migrations",
    });

    console.log("✅ Migrations completed successfully!");
    await migrationClient.end();
    process.exit(0);
  } catch (error) {
    console.error("❌ Migration failed:", error);
    process.exit(1);
  }
}

runMigrations();
