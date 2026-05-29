const { Pool } = require('pg');
require('dotenv').config({ path: './backend/.env' });

const connectionString = process.env.DATABASE_URL;
console.log("Connecting to:", new URL(connectionString).hostname);

const pool = new Pool({ connectionString });

async function runQuery(sql) {
  console.log(`\nExecuting: ${sql}`);
  try {
    const res = await pool.query(sql);
    console.log("Success! Rows:", res.rows);
  } catch (err) {
    console.error("FAILED! Error details:");
    console.error("Message:", err.message);
    console.error("Code:", err.code);
    console.error("Detail:", err.detail);
    console.error("Hint:", err.hint);
    console.error("Full Error Object:", JSON.stringify(err, Object.getOwnPropertyNames(err), 2));
  }
}

async function audit() {
  try {
    // 1. Basic database and user info
    await runQuery("SELECT current_database();");
    await runQuery("SELECT current_user;");
    await runQuery("SELECT version();");

    // 2. Count invoices
    await runQuery('SELECT count(*) FROM "Invoice";');

    // 3. Information Schema - Table type and columns
    await runQuery("SELECT table_name, table_schema, table_type FROM information_schema.tables WHERE table_name = 'Invoice';");

    // 4. Foreign servers
    await runQuery("SELECT srvname, srvfdw, srvtype, srvoptions FROM pg_foreign_server;");

    // 5. Foreign tables
    await runQuery("SELECT foreign_table_schema, foreign_table_name FROM information_schema.foreign_tables;");

    // 6. Triggers
    await runQuery("SELECT trigger_name, event_manipulation, event_object_table, action_statement FROM information_schema.triggers WHERE event_object_table = 'Invoice';");

    // 7. List all tables in public schema
    await runQuery("SELECT table_name, table_type FROM information_schema.tables WHERE table_schema = 'public';");

  } finally {
    await pool.end();
  }
}

audit();
