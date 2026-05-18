import { prisma } from '../lib/prisma';
import fs from 'fs';
import path from 'path';

async function seed() {
  const datasetPath = path.join(__dirname, 'accuracy_dataset.json');
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));

  console.log('Seeding POs for accuracy tests...');

  for (const entry of dataset) {
    const { po } = entry;
    if (!po.poNumber) continue;

    await prisma.purchaseOrder.upsert({
      where: {
        tenantId_poNumber: {
          tenantId: 'demo@brex',
          poNumber: po.poNumber
        }
      },
      update: {
        vendor: po.vendor,
        amount: po.totalAmount,
      },
      create: {
        poNumber: po.poNumber,
        vendor: po.vendor,
        amount: po.totalAmount,
        tenantId: 'demo@brex',
      },
    });
    console.log(`Seeded PO: ${po.poNumber}`);
  }

  console.log('Accuracy PO seeding complete.');
}

seed()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
