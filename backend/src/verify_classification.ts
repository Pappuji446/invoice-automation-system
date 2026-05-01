import * as fs from 'fs';
import * as path from 'path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Document, Packer, Paragraph, TextRun } from 'docx';

async function generatePDF(filename: string, content: string) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([600, 400]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  page.drawText(content, { x: 50, y: 300, size: 20, font });
  const pdfBytes = await pdfDoc.save({ useObjectStreams: false });
  const filePath = path.join(process.cwd(), filename);
  fs.writeFileSync(filePath, pdfBytes);
  return filePath;
}

async function generateDOCX(filename: string, content: string) {
  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            children: [new TextRun(content)],
          }),
        ],
      },
    ],
  });
  const buffer = await Packer.toBuffer(doc);
  const filePath = path.join(process.cwd(), filename);
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

async function upload(filePath: string) {
  const fileBuffer = fs.readFileSync(filePath);
  const mimetype = filePath.endsWith(".pdf")
    ? "application/pdf"
    : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const blob = new Blob([fileBuffer], { type: mimetype });
  const formData = new FormData();

  // Note: Node fetch/FormData needs the object, not just blob for file
  formData.append("file", blob, path.basename(filePath));

  const res = await fetch(`${process.env.API_URL || "http://localhost:3001"}/api/invoices/upload`, {
    method: "POST",
    headers: { "x-api-key": "test123" },
    body: formData,
  });

  const result: any = await res.json();
  console.log(
    `FILE: ${path.basename(filePath)} | STATUS: ${res.status} | MSG: ${
      result.message || result.error
    }`
  );
}

async function main() {
  console.log('--- Starting Multi-Format Verification ---');

  const files = [
    { type: 'pdf', name: 'valid_invoice.pdf', content: 'INVOICE: #12345 TOTAL: $500' },
    { type: 'pdf', name: 'invalid_doc.pdf',   content: 'This is a personal letter about my vacation.' },
    { type: 'docx', name: 'valid_invoice.docx', content: 'INV NUMBER: 999 TOTAL AMOUNT: $1000' },
    { type: 'docx', name: 'invalid_doc.docx',   content: 'Meeting minutes for the team building event.' }
  ];

  for (const f of files) {
    let filePath = '';
    if (f.type === 'pdf') {
      filePath = await generatePDF(f.name, f.content);
    } else {
      filePath = await generateDOCX(f.name, f.content);
    }
    await upload(filePath);
  }

  console.log('--- Verification Complete ---');
}

main().catch(console.error);
