
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function check() {
  try {
    const total = await prisma.invoice.count();
    const messy = await prisma.invoice.findMany({
      where: {
        invoiceNumber: { startsWith: "INV-MESSY-" }
      },
      select: {
        invoiceNumber: true,
        status: true,
        reason: true,
        createdAt: true
      }
    });

    const statusCounts = await prisma.invoice.groupBy({
      by: ['status'],
      where: {
        invoiceNumber: { startsWith: "INV-MESSY-" }
      },
      _count: true
    });

    console.log('--- SIMULATION STATUS REPORT ---');
    console.log('Total Invoices in DB:', total);
    console.log('Total Messy Documents:', messy.length);
    console.log('Status Breakdown:', JSON.stringify(statusCounts, null, 2));
    
    const errors = messy.filter(m => m.status === 'ERROR');
    if (errors.length > 0) {
      console.log('Errors detected:', errors.length);
    }

    const processing = messy.filter(m => m.status === 'PROCESSING');
    if (processing.length > 0) {
      console.log('Still Processing:', processing.length);
    }

  } catch (e) {
    console.error(e);
  } finally {
    await prisma.$disconnect();
  }
}

check();
