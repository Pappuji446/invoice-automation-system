import * as fs from 'fs';
import * as path from 'path';

async function generatePDF(filename: string, po: string, amount: number) {
  const filePath = path.join(process.cwd(), filename);
  // Minimalist PDF content with dynamic data
  const pdfContent = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>endobj\n4 0 obj<</Length 100>>stream\nBT /F1 24 Tf 100 700 Td (Invoice for ${po}) Tj 0 -30 Td (Total Amount: ${amount}) Tj 0 -30 Td (PO Number: ${po}) Tj ET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f\n0000000009 00000 n\n0000000052 00000 n\n0000000101 00000 n\n0000000178 00000 n\ntrailer<</Size 5/Root 1 0 R>>\nstartxref\n278\n%%EOF`;
  fs.writeFileSync(filePath, pdfContent);
  return filePath;
}

async function upload(filePath: string) {
  const fileBuffer = fs.readFileSync(filePath);
  const blob = new Blob([fileBuffer], { type: 'application/pdf' });
  const formData = new FormData();
  formData.append('file', blob, path.basename(filePath));

  const res = await fetch(`${process.env.API_URL || 'http://localhost:3001'}/api/invoices/upload`, {
    method: 'POST',
    headers: { 'x-api-key': 'test123' },
    body: formData
  });
  
  const result = await res.json();
  console.log(`Uploaded ${path.basename(filePath)} -> Status: ${res.status}, ID: ${result.id}`);
}

async function main() {
  console.log('--- Generating Test Invoices ---');
  
  const tests = [
    { file: 'test-perfect.pdf', po: 'PO-PERFECT', amount: 1000 },
    { file: 'test-high.pdf',    po: 'PO-HIGH',    amount: 1200 },
    { file: 'test-low.pdf',     po: 'PO-LOW',     amount: 800  }
  ];

  for (const t of tests) {
    const path = await generatePDF(t.file, t.po, t.amount);
    await upload(path);
  }

  console.log('--- Test Run Complete ---');
  console.log('Wait 5-10 seconds for worker to process, then check DB.');
}

main().catch(console.error);
