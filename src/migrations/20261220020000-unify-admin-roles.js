'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `UPDATE "Admins" SET role = 'admin', "updatedAt" = NOW() WHERE role IS NULL OR role <> 'admin'`,
        { transaction }
      );
      await queryInterface.changeColumn(
        'Admins',
        'role',
        {
          type: Sequelize.STRING,
          allowNull: false,
          defaultValue: 'admin',
        },
        { transaction }
      );
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn('Admins', 'role', {
      type: Sequelize.STRING,
      allowNull: true,
    });
  },
};
