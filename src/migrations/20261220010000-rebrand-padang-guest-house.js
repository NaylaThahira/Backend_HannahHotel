'use strict';

module.exports = {
  async up(queryInterface) {
    const now = new Date();
    await queryInterface.sequelize.transaction(async (transaction) => {
      const [rows] = await queryInterface.sequelize.query(
        'SELECT key, value FROM "Settings" WHERE key IN (:keys)',
        {
          replacements: {
            keys: ['branch_info_padang', 'home_hero_title_padang', 'contact_padang_hotel_name'],
          },
          transaction,
        }
      );

      const byKey = Object.fromEntries(rows.map((r) => [r.key, r.value]));

      if (byKey.branch_info_padang) {
        try {
          const parsed = JSON.parse(byKey.branch_info_padang);
          if (parsed && typeof parsed.title === 'string' && /hannah\s+hotel/i.test(parsed.title)) {
            parsed.title = "Hannah Guest House Syari'ah";
            if (typeof parsed.description === 'string') {
              parsed.description = parsed.description.replace(/Hannah Hotel(?:\s+Syari['’]?ah)?\s+Padang/gi, "Hannah Guest House Syari'ah");
            }
            await queryInterface.bulkUpdate(
              'Settings',
              { value: JSON.stringify(parsed), updatedAt: now },
              { key: 'branch_info_padang' },
              { transaction }
            );
          }
        } catch {}
      }

      if (byKey.home_hero_title_padang && /hannah\s+hotel/i.test(byKey.home_hero_title_padang)) {
        await queryInterface.bulkUpdate(
          'Settings',
          { value: "Hannah Guest House Syari'ah", updatedAt: now },
          { key: 'home_hero_title_padang' },
          { transaction }
        );
      }

      if (byKey.contact_padang_hotel_name && /hannah\s+hotel/i.test(byKey.contact_padang_hotel_name)) {
        await queryInterface.bulkUpdate(
          'Settings',
          { value: "Hannah Guest House Syari'ah", updatedAt: now },
          { key: 'contact_padang_hotel_name' },
          { transaction }
        );
      }
    });
  },

  async down() {
    // Non-destructive branding migration
  },
};
