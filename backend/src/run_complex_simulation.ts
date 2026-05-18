import * as fs from 'fs';
import * as path from 'path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { prisma } from './prisma';

async function generateProfessionalPDF(filename: string, po: string, amount: number) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([600, 400]);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  page.drawText('OFFICIAL INVOICE', { x: 50, y: 350, size: 30, font, color: rgb(0, 0, 0) });
  page.drawText(`Invoice Number: INV-${Math.floor(Math.random() * 10000)}`, { x: 50, y: 300, size: 15 });
  page.drawText(`Purchase Order: ${po}`, { x: 50, y: 270, size: 15 });
  page.drawText(`TOTAL AMOUNT: $${amount.toFixed(2)}`, { x: 50, y: 240, size: 20, font });
  page.drawText(`Generated at: ${new Date().toLocaleString()}`, { x: 50, y: 50, size: 10 });

  const pdfBytes = await pdfDoc.save({ useObjectStreams: false });
  const filePath = path.join(process.cwd(), filename);
  fs.writeFileSync(filePath, pdfBytes);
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
  console.log('--- Initializing Validation Data ---');
  const TENANT_ID = 'clxl_demo_tenant';
  const tenant = await prisma.tenant.upsert({
    where: { id: TENANT_ID },
    update: {},
    create: { id: TENANT_ID, name: 'Validation Corp' }
  });

  const cases = [
    { file: 'invoice-perfect.pdf', po: 'PO-100', invAmount: 1000, poAmount: 1000 },
    { file: 'invoice-high.pdf',    po: 'PO-200', invAmount: 1250, poAmount: 1000 },
    { file: 'invoice-low.pdf',     po: 'PO-300', invAmount: 750,  poAmount: 1000 }
  ];

  for (const c of cases) {
    // Seed PO and GR
    await prisma.purchaseOrder.upsert({
      where: { tenantId_poNumber: { poNumber: c.po, tenantId: tenant.id } },
      update: { amount: c.poAmount },
      create: { poNumber: c.po, amount: c.poAmount, vendor: 'Test Vendor', tenantId: tenant.id }
    });
    await prisma.goodsReceipt.upsert({
      where: { grNumber_tenantId: { grNumber: `GR-${c.po}`, tenantId: tenant.id } },
      update: { receivedAmount: c.poAmount },
      create: { grNumber: `GR-${c.po}`, poNumber: c.po, receivedAmount: c.poAmount, tenantId: tenant.id }
    });

    // Generate and Upload PDF
    const filePath = await generateProfessionalPDF(c.file, c.po, c.invAmount);
    await upload(filePath);
    console.log(`Scenario ${c.po}: Seeded and Uploaded.`);
  }

  console.log('\n--- Simulation Complete ---');
  console.log('Worker is processing... Check the DB for statuses: VALID, AMOUNT_MISMATCH.');
}

main().catch(console.error);
