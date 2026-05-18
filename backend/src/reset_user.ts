const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function reset() {
  const email = "shreyaas509@gmail.com";
  const newPassword = "Valeron123!";
  const hash = await bcrypt.hash(newPassword, 12);
  
  await prisma.user.update({
    where: { email },
    data: { password: hash }
  });
  
  console.log(`Password reset for ${email} to: ${newPassword}`);
  process.exit(0);
}

reset();
