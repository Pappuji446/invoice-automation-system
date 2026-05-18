const { execSync } = require("child_process");

try {
  console.log("Triggering PO Sync via ts-node...");
  const result = execSync("npx ts-node -e \"import { syncAllPOSources } from './src/services/poSync'; syncAllPOSources().then(() => console.log('Sync Complete')).catch(console.error)\"", {
    cwd: process.cwd(),
    encoding: "utf8"
  });
  console.log(result);
} catch (err) {
  console.error("Sync Trigger Failed:");
  console.error(err.stdout || err.message);
}
