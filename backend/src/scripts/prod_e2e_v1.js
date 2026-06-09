const fs = require('fs');
const path = require('path');
const FormData = require('form-data');
const axios = require('axios');

const BASE_URL = 'https://invoice-automation-system-0pat.onrender.com';
const BENCHMARK_DIR = path.join(process.cwd(), 'backend', 'benchmark invoices');

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  console.log('Starting production E2E v1...');

  const testEmail = 'prod-test-' + Date.now() + '@example.com';
  console.log('Registering: ' + testEmail);
  const registerRes = await axios.post(BASE_URL + '/api/auth/register', {
    email: testEmail,
    password: 'TestPassword123!',
    name: 'Production Test'
  });
  console.log('Register response:', registerRes.status, registerRes.data);
  const accessToken = registerRes.data.accessToken;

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
      const res = await axios.post(BASE_URL + '/api/invoices/upload', form, {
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

  console.log('Waiting for production worker...');
  const startTime = Date.now();
  const maxPollMs = 30 * 60 * 1000;
  let lastStatus = 'PROCESSING';
  while (Date.now() - startTime < maxPollMs) {
    await sleep(5000);
    try {
      const poll = await axios.get(BASE_URL + '/api/invoices/' + invoiceId, {
        headers: { Authorization: 'Bearer ' + accessToken },
        timeout: 10000,
      });
      lastStatus = poll.data && poll.data.status ? poll.data.status : 'unknown';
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

  if (lastStatus === 'PROCESSING' || lastStatus === 'PENDING') {
    console.error('FAILED: Invoice still processing after max poll time');
    process.exit(1);
  }

  console.log('\n=== SUCCESS ===\nInvoice ' + invoiceId + ' finished with status: ' + lastStatus + '\n');
  process.exit(0);
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});