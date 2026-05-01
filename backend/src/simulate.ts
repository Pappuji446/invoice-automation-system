import * as fs from 'fs';
import * as path from 'path';

async function simulate() {
  const filePath = path.join(process.cwd(), 'simulated-invoice.pdf');
  
  // 1. Create dummy PDF if it doesn't exist
  if (!fs.existsSync(filePath)) {
    const pdfContent = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>endobj\n4 0 obj<</Length 50>>stream\nBT /F1 24 Tf 100 700 Td (Invoice #SIM-001) Tj 0 -30 Td (Total: $500.00) Tj 0 -30 Td (PO #PO-999) Tj ET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f\n0000000009 00000 n\n0000000052 00000 n\n0000000101 00000 n\n0000000178 00000 n\ntrailer<</Size 5/Root 1 0 R>>\nstartxref\n278\n%%EOF';
    fs.writeFileSync(filePath, pdfContent);
    console.log('Created dummy PDF at:', filePath);
  }

  const formData = new FormData();
  const fileBuffer = fs.readFileSync(filePath);
  const fileBlob = new Blob([fileBuffer], { type: 'application/pdf' });
  formData.append('file', fileBlob, 'simulated-invoice.pdf');

  try {
    console.log(`Uploading to ${process.env.API_URL || 'http://localhost:3001'}/api/invoices/upload...`);
    const response = await fetch(`${process.env.API_URL || 'http://localhost:3001'}/api/invoices/upload`, {
      method: 'POST',
      headers: {
        'x-api-key': 'test123'
      },
      body: formData
    });

    const result = await response.json();
    console.log('Status:', response.status);
    console.log('Result:', JSON.stringify(result, null, 2));

    if (response.ok) {
      console.log('\n--- Pipeline Triggered ---');
      console.log('1. Check your worker console for processing logs.');
      console.log('2. The worker will extract "SIM-001" and amount "500".');
    }
  } catch (error: any) {
    console.error('Upload failed:', error.message);
  }
}

simulate();
