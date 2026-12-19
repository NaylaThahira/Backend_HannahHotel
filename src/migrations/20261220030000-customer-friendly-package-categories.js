'use strict';

const CATEGORY_MAP = {
  'Meeting & MICE': 'Ruang Rapat & Seminar',
  'Arisan & Gathering': 'Arisan & Kumpul Keluarga',
  'Sport & Wellness': 'Olahraga & Kebugaran',
  'Wedding & Event': 'Pernikahan & Acara',
  'Menginap & Honeymoon': 'Paket Menginap & Keluarga',
  'Kafe & Resto': 'Makan & Kafe',
};

const REVERSE_MAP = Object.fromEntries(
  Object.entries(CATEGORY_MAP).map(([oldName, newName]) => [newName, oldName])
);

async function remapCategories(queryInterface, mapping) {
  for (const [fromName, toName] of Object.entries(mapping)) {
    await queryInterface.sequelize.query(
      'UPDATE "Packages" SET "category" = :toName, "updatedAt" = NOW() WHERE "category" = :fromName',
      { replacements: { fromName, toName } }
    );
  }

  for (const settingKey of ['package_category_copy_json', 'package_category_copy_padang_json']) {
    const [rows] = await queryInterface.sequelize.query(
      'SELECT "value" FROM "Settings" WHERE "key" = :key',
      { replacements: { key: settingKey } }
    );
    if (!rows || rows.length === 0 || !rows[0].value) continue;

    try {
      const parsed = JSON.parse(rows[0].value);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      let changed = false;
      const next = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (mapping[k]) {
          next[mapping[k]] = v;
          changed = true;
        } else {
          next[k] = v;
        }
      }
      if (changed) {
        await queryInterface.sequelize.query(
          'UPDATE "Settings" SET "value" = :value, "updatedAt" = NOW() WHERE "key" = :key',
          { replacements: { key: settingKey, value: JSON.stringify(next) } }
        );
      }
    } catch {
      // Ignore non-JSON values
    }
  }
}

module.exports = {
  async up(queryInterface) {
    await remapCategories(queryInterface, CATEGORY_MAP);
  },

  async down(queryInterface) {
    await remapCategories(queryInterface, REVERSE_MAP);
  },
};
