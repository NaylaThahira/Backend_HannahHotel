'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    // Superseded by 20261210010000-seed-complete-admin-snapshot.js (real Gallery uploads for Painan & Padang).
    const [existing] = await queryInterface.sequelize.query('SELECT COUNT(*)::int AS count FROM "Galleries"');
    if (existing[0] && existing[0].count > 0) return;
  },

  async down() {
    // Managed by 20261210010000-seed-complete-admin-snapshot.js
  },
};
