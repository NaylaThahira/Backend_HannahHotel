'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const facilityCols = await queryInterface.describeTable('Facilities');
    if (facilityCols.price) {
      await queryInterface.removeColumn('Facilities', 'price');
    }

    const packageCols = await queryInterface.describeTable('Packages');
    if (!packageCols.price) {
      await queryInterface.addColumn('Packages', 'price', {
        type: Sequelize.STRING,
        allowNull: true,
        defaultValue: '',
      });
    }
  },

  async down(queryInterface, Sequelize) {
    const facilityCols = await queryInterface.describeTable('Facilities');
    if (!facilityCols.price) {
      await queryInterface.addColumn('Facilities', 'price', {
        type: Sequelize.STRING,
        allowNull: true,
      });
    }

    const packageCols = await queryInterface.describeTable('Packages');
    if (packageCols.price) {
      await queryInterface.removeColumn('Packages', 'price');
    }
  },
};
