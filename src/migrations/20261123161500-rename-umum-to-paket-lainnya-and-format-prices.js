'use strict';

function formatToIndonesianRupiah(rawPrice) {
  const trimmed = String(rawPrice || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^(?:(?:rp\.?|idr)\s*)?([\d.,]+)(?:\s*(.*))?$/i);
  if (!match) return trimmed;
  const digits = (match[1] || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return trimmed;
  const formattedDigits = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const unit = (match[2] || '').trim();
  return unit ? `Rp${formattedDigits} ${unit}` : `Rp${formattedDigits}`;
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('Packages');
    if (table.category) {
      await queryInterface.changeColumn('Packages', 'category', {
        type: Sequelize.STRING(80),
        allowNull: false,
        defaultValue: 'Paket Lainnya',
      });
    }

    await queryInterface.sequelize.query(
      `UPDATE "Packages" SET "category" = 'Paket Lainnya' WHERE "category" IS NULL OR TRIM("category") = '' OR "category" = 'Umum'`
    );

    const [rows] = await queryInterface.sequelize.query(
      `SELECT "id", "price" FROM "Packages" WHERE "price" IS NOT NULL AND TRIM("price") <> ''`
    );
    for (const row of rows) {
      const formatted = formatToIndonesianRupiah(row.price);
      if (formatted !== row.price) {
        await queryInterface.sequelize.query(
          `UPDATE "Packages" SET "price" = :price WHERE "id" = :id`,
          { replacements: { price: formatted, id: row.id } }
        );
      }
    }
  },

  async down(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('Packages');
    if (table.category) {
      await queryInterface.changeColumn('Packages', 'category', {
        type: Sequelize.STRING(80),
        allowNull: false,
        defaultValue: 'Umum',
      });
    }
    await queryInterface.sequelize.query(
      `UPDATE "Packages" SET "category" = 'Umum' WHERE "category" = 'Paket Lainnya'`
    );
  },
};
