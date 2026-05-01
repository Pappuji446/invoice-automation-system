import { prisma } from "./prisma";
import bcrypt from "bcryptjs";
import "dotenv/config";

async function main() {
  try {
    const email = "demo@brex.com";
    const password = "password123";
    const hashedPassword = await bcrypt.hash(password, 12);

    // 1. Create/Update Tenant
    const tenant = await prisma.tenant.upsert({
      where: { id: 'clxl_demo_tenant' },
      update: { name: 'Acme Global Operations' },
      create: { 
        id: 'clxl_demo_tenant',
        name: 'Acme Global Operations'
      }
    });
    console.log(`Synced tenant: ${tenant.name}`);

    // 2. Create/Update User
    const user = await prisma.user.upsert({
      where: { email },
      update: { password: hashedPassword, tenantId: tenant.id },
      create: {
        email,
        password: hashedPassword,
        tenantId: tenant.id
      }
    });
    console.log(`Synced User: ${user.email} (password: password123)`);

    // 3. Sync Contextual Data (POs and GRs)
    const pos = [
      { id: "po_1", poNumber: "PO-100", amount: 1500.00, vendor: "RELIANCE INDUSTRIES", tenantId: tenant.id },
      { id: "po_2", poNumber: "PO-102", amount: 750.00, vendor: "TATA CONSULTANCY", tenantId: tenant.id },
      { id: "po_3", poNumber: "PO-303", amount: 2500.00, vendor: "HardwareWorld", tenantId: tenant.id },
    ];

    for (const po of pos) {
      await prisma.purchaseOrder.upsert({
        where: { id_tenantId: { id: po.id, tenantId: tenant.id } },
        update: { poNumber: po.poNumber, amount: po.amount, vendor: po.vendor },
        create: po,
      });
    }

    await prisma.goodsReceipt.upsert({
      where: { id_tenantId: { id: "gr_1", tenantId: tenant.id } },
      update: { receivedAmount: 1500.00 },
      create: {
        id: "gr_1",
        grNumber: "GR-100",
        poNumber: "PO-100",
        tenantId: tenant.id,
        receivedAmount: 1500.00
      }
    });

    console.log("Finance context (POs/GRs) seeded for tenant.");
  } catch (e) {
    console.error('Seeding failed:', e);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
