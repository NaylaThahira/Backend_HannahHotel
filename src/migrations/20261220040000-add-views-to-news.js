'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('News');
    if (!table.views) {
      await queryInterface.addColumn('News', 'views', {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      });
    }
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable('News');
    if (table.views) {
      await queryInterface.removeColumn('News', 'views');
    }
  },
};
