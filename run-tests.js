const { spawn } = require('child_process');
const path = require('path');

const backendDir = path.join(__dirname, 'backend');

async function execWithStdio(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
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

async function execWithStreams(cmd, args, options = {}) {
  const child = spawn(cmd, args, {
    cwd: options.cwd || backendDir,
    env: { ...process.env, ...(options.env || {}) },
    stdio: 'pipe'
  });
  child.stdout.on('data', (data) => process.stdout.write(data));
  child.stderr.on('data', (data) => process.stderr.write(data));
  return child;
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
  
  console.log('=== Starting API server ===');
  const api = await execWithStreams('node', ['dist/index.js'], {
    env: { ...process.env, PORT: '3008', DEBUG_MOCK_AI: 'true', NODE_ENV: 'test' }
  });
  
  console.log('=== Starting worker ===');
  const worker = await execWithStreams('node', ['dist/worker.js'], {
    env: { ...process.env, PORT: '3008', DEBUG_MOCK_AI: 'true', NODE_ENV: 'test' }
  });
  
  console.log('=== Waiting for API to be ready ===');
  try {
    await waitForApi();
  } catch (e) {
    console.error(e.message);
    api.kill();
    worker.kill();
    process.exit(1);
  }
  console.log('API is ready...');
  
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
