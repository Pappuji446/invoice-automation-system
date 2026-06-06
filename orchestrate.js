const { spawn } = require('child_process');
const path = require('path');

const backendDir = path.join(__dirname, 'backend');

async function execWithStdio(cmd, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: options.cwd || backendDir,
      env: { ...process.env, ...(options.env || {}) },
      shell: true,
      stdio: 'inherit'
    });
    child.on('close', (code) => {
      resolve(code);
    });
  });
}

async function waitForApi(maxAttempts = 30) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetch('http://localhost:3008/health');
      if (res.ok) return;
    } catch (e) {}
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error('API failed to start within 60 seconds');
}

async function main() {
  console.log('=== Building backend ===');
  const buildCode = await execWithStdio('npm', ['run', 'build']);
  if (buildCode !== 0) {
    console.error('Build failed with code', buildCode);
    process.exit(1);
  }
  
  console.log('=== Starting API and Worker ===');
  const api = spawn('node', ['dist/index.js'], {
    cwd: backendDir,
    env: { ...process.env, PORT: '3008', DEBUG_MOCK_AI: 'true', STORAGE_MODE: 'local' },
    stdio: 'pipe'
  });
  api.stdout.on('data', (data) => process.stdout.write(data));
  api.stderr.on('data', (data) => process.stderr.write(data));
  
  const worker = spawn('node', ['dist/worker.js'], {
    cwd: backendDir,
    env: { ...process.env, PORT: '3008', DEBUG_MOCK_AI: 'true', STORAGE_MODE: 'local' },
    stdio: 'pipe'
  });
  worker.stdout.on('data', (data) => process.stdout.write(data));
  worker.stderr.on('data', (data) => process.stderr.write(data));
  
  try {
    console.log('=== Waiting for API to be healthy ===');
    await waitForApi();
    console.log('API is ready');
  } catch (e) {
    console.error(e.message);
    api.kill();
    worker.kill();
    process.exit(1);
  }
  
  console.log('=== Running E2E tests ===');
  const testCode = await execWithStdio('npx', ['ts-node', '--transpile-only', 'src/e2e_pipeline_test.ts'], {
    env: { ...process.env, API_URL: 'http://localhost:3008', DEBUG_MOCK_AI: 'true' }
  });
  
  console.log('=== Shutting down ===');
  api.kill();
  worker.kill();
  
  process.exit(testCode);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
