const { prisma } = require('../src/prisma');

async function checkUser() {
  try {
    const user = await prisma.user.findUnique({
      where: { email: 'shreyaas509@gmail.com' }
    });
    console.log('USER_FOUND:', JSON.stringify(user, null, 2));
  } catch (err) {
    console.error('ERROR:', err.message);
  } finally {
    await prisma.$disconnect();
    process.exit(0);
  }
}

checkUser();
