
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function check() {
  try {
    const count = await prisma.invoice.count();
    console.log('TOTAL INVOICES:', count);

    const last10 = await prisma.invoice.findMany({
      where: {
        createdAt: {
          gte: new Date(Date.now() - 10 * 60 * 1000)
        }
      },
      select: {
        invoiceNumber: true,
        status: true,
        fileUrl: true,
        createdAt: true
      }
    });

    console.log('LAST 10 MINS COUNT:', last10.length);
    console.log(JSON.stringify(last10, null, 2));
  } catch (e) {
    console.error(e);
  } finally {
    await prisma.$disconnect();
  }
}

check();
