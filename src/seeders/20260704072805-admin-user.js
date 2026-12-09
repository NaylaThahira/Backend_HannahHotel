'use strict';
const bcrypt = require('bcryptjs');

module.exports = {
  async up(queryInterface) {
    const columns = await queryInterface.describeTable('Admins');
    const password = await bcrypt.hash('12345', 10);
    const now = new Date();

    // Remove legacy unused account if present
    await queryInterface.bulkDelete('Admins', { email: 'admin@hannahhotel.com' });

    for (const location of ['painan', 'padang']) {
      const email = `admin@hannahhotel${location}.com`;
      const [existing] = await queryInterface.sequelize.query(
        'SELECT id FROM "Admins" WHERE email = :email',
        { replacements: { email } }
      );
      if (!existing.length) {
        await queryInterface.bulkInsert('Admins', [
          {
            name: `Admin ${location === 'padang' ? 'Padang' : 'Painan'}`,
            email,
            ...(columns.username ? { username: `admin${location}` } : {}),
            password,
            role: location === 'painan' ? 'superadmin' : 'admin',
            ...(columns.location ? { location } : {}),
            createdAt: now,
            updatedAt: now,
          },
        ]);
      }
    }
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('Admins', {
      email: ['admin@hannahhotelpainan.com', 'admin@hannahhotelpadang.com'],
    });
  },
};
