'use strict';

const reviewUrl = 'https://forms.gle/M9Bpz3ByhfaYNzxr5';

module.exports = {
  async up(queryInterface) {
    const now = new Date();
    await queryInterface.sequelize.query(
      `INSERT INTO "Settings" (key, value, "createdAt", "updatedAt")
       VALUES (:key, :value, :now, :now)
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, "updatedAt" = EXCLUDED."updatedAt"
       WHERE "Settings".value IS NULL OR BTRIM("Settings".value) = ''`,
      { replacements: { key: 'home_review_url_padang', value: reviewUrl, now } },
    );
  },

  async down() {
    // Preserve the review URL, which admins may edit after seeding.
  },
};
