'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    // Superseded by 20261210010000-seed-complete-admin-snapshot.js (real Admin data for Painan & Padang).
    // Kept as a safe no-op when Rooms already exist so `db:seed:all` stays idempotent.
    const [existing] = await queryInterface.sequelize.query('SELECT COUNT(*)::int AS count FROM "Rooms"');
    if (existing[0] && existing[0].count > 0) return;
  },

  async down() {
    // Managed by 20261210010000-seed-complete-admin-snapshot.js
  },
};
