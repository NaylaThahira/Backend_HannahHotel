'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.bulkDelete('Settings', {
        key: ['footer_show_newsletter', 'footer_show_newsletter_padang'],
      }, { transaction });

      const oldNames = ["Mushola Syari'ah", "Musholla Syari'ah", 'Mushola Syariah', 'Musholla Syariah'];
      const values = { updatedAt: new Date() };
      await queryInterface.bulkUpdate('Facilities', { ...values, name: 'Musholla' }, {
        name: oldNames,
      }, { transaction });
      await queryInterface.bulkUpdate('Galleries', { ...values, title: 'Musholla' }, {
        title: oldNames,
      }, { transaction });
    });
  },

  async down() {
    // Removed settings and original facility/gallery labels cannot be reconstructed.
  },
};
