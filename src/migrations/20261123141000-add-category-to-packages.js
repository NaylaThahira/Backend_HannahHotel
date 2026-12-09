'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('Packages');
    if (!table.category) {
      await queryInterface.addColumn('Packages', 'category', {
        type: Sequelize.STRING(80),
        allowNull: false,
        defaultValue: 'Umum',
      });
    }

    const indexes = await queryInterface.showIndex('Packages');
    const hasIndex = indexes.some((idx) => idx.name === 'packages_location_category_idx');
    if (!hasIndex) {
      await queryInterface.addIndex('Packages', ['location', 'category'], {
        name: 'packages_location_category_idx',
      });
    }
  },

  async down(queryInterface) {
    const indexes = await queryInterface.showIndex('Packages');
    const hasIndex = indexes.some((idx) => idx.name === 'packages_location_category_idx');
    if (hasIndex) {
      await queryInterface.removeIndex('Packages', 'packages_location_category_idx');
    }

    const table = await queryInterface.describeTable('Packages');
    if (table.category) {
      await queryInterface.removeColumn('Packages', 'category');
    }
  },
};
