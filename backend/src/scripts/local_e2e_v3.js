const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const FormData = require('form-data');

const http = require('http');
const BASE_URL = 'http://localhost:3001';
const BENCHMARK_DIR = path.join(process.cwd(), 'backend', 'benchmark invoices');

function httpRequest(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? require('https') : http;
    const req = client.request(url, { method, headers }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(data) }); }
        catch (e) { resolve({ status: res.statusCode, data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  console.log('Starting local E2E v3...');

  const testEmail = `test-e2e-${Date.now()}@example.com`;
  console.log('Registering: ' + testEmail);
  const registerRes = await httpRequest('POST', BASE_URL + '/api/auth/register', {
    'Content-Type': 'application/json'
  }, JSON.stringify({ email: testEmail, password: 'TestPassword123!', name: 'E2E Runner' }));

  console.log('Register response:', registerRes.status, registerRes.data);

  let accessToken = null;
  if (registerRes.status === 201) {
    accessToken = registerRes.data.accessToken;
  } else if (registerRes.status === 400 && registerRes.data && registerRes.data.error && registerRes.data.error.includes && registerRes.data.error.includes('already')) {
    console.log('User already exists! Logging in...');
    const loginRes = await httpRequest('POST', BASE_URL + '/api/auth/login', {
      'Content-Type': 'application/json'
    }, JSON.stringify({ email: testEmail, password: 'TestPassword123!' }));
    console.log('Login response:', loginRes.status, loginRes.data);
    accessToken = loginRes.data.accessToken;
  }

  if (!accessToken) {
    console.error('Failed to get access token');
    process.exit(1);
  }

  const files = fs.readdirSync(BENCHMARK_DIR).filter(f => f.endsWith('.pdf'));
  if (files.length === 0) {
    console.error('No benchmark PDFs found');
    process.exit(1);
  }
  console.log('Found ' + files.length + ' benchmark PDFs');

  let invoiceId = null;
  for (const file of files) {
    console.log('Trying upload: ' + file);
    try {
      const form = new FormData();
      form.append('file', fs.createReadStream(path.join(BENCHMARK_DIR, file)), file);
      const res = await require('axios').post(BASE_URL + '/api/invoices/upload', form, {
        headers: {
          ...form.getHeaders(),
          Authorization: 'Bearer ' + accessToken
        },
        timeout: 120000,
      });
      console.log('Upload success:', res.status, res.data);
      if (res.status === 201) {
        invoiceId = res.data.invoiceId;
        break;
      }
    } catch (err) {
      console.log('  Upload err for ' + file + ':', err.response && err.response.status, err.response && err.response.data ? err.response.data : err.message);
    }
  }

  if (!invoiceId) {
    console.error('Failed to upload any invoice');
    process.exit(1);
  }
  console.log('Got invoiceId: ' + invoiceId);

  console.log('Starting worker...');
  const worker = cp.spawn('node', ['dist/worker.js'], {
    cwd: path.join(process.cwd(), 'backend'),
    stdio: 'pipe',
    detached: true,
  });
  let workerLogs = '';
  if (worker.stdout) worker.stdout.on('data', d => { workerLogs += d.toString(); });
  if (worker.stderr) worker.stderr.on('data', d => { workerLogs += d.toString(); });
  worker.unref();

  console.log('Polling invoice status...');
  const startTime = Date.now();
  const maxPollMs = 10 * 60 * 1000;
  let lastStatus = 'PROCESSING';
  while (Date.now() - startTime < maxPollMs) {
    await sleep(5000);
    try {
      const poll = await require('axios').get(BASE_URL + '/api/invoices/' + invoiceId, {
        headers: { Authorization: 'Bearer ' + accessToken },
        timeout: 10000,
      });
      lastStatus = poll.data && poll.data.status ? poll.data.status : (poll.data && poll.data.data ? poll.data.data.status : 'unknown');
      console.log('  Status: ' + lastStatus + ' (elapsed: ' + Math.round((Date.now() - startTime)/1000) + 's)');
      if (lastStatus !== 'PROCESSING' && lastStatus !== 'PENDING') {
        console.log('Processing complete!');
        console.log('Final data:', JSON.stringify(poll.data, null, 2));
        break;
      }
    } catch (err) {
      console.log('  Poll error:', err.response && err.response.status, err.response && err.response.data && err.response.data.error ? err.response.data.error : err.message);
    }
  }

  try { process.kill(worker.pid); } catch(e) {}

  if (lastStatus === 'PROCESSING' || lastStatus === 'PENDING') {
    console.error('FAILED: Invoice still processing after max poll time');
    console.error('Worker logs:', workerLogs.slice(-3000));
    process.exit(1);
  }

  console.log('\n=== SUCCESS ===\nInvoice ' + invoiceId + ' finished with status: ' + lastStatus + '\n');
  process.exit(0);
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
