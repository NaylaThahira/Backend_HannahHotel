'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async transaction => {
      const photos = {
        Room: 'painan-room.webp',
        'Meeting Room': 'painan-meeting room.webp',
        'Cafe Resto': 'painan-cafe.webp',
        'Swimming Pool': 'painan-swimming-pool.webp',
        'Fitness Centre': 'painan-fitness.webp',
      };
      for (const [name, filename] of Object.entries(photos)) {
        await queryInterface.bulkUpdate('Facilities', {
          imageUrl: `/uploads/facilities/${filename}`,
          updatedAt: new Date(),
        }, { location: 'painan', name }, { transaction });
      }
      await queryInterface.bulkDelete('Facilities', {
        location: 'painan', name: ['Free WiFi', 'Free Parking'],
      }, { transaction });
    });
  },

  async down() {
    // Previous photos and deleted facility records cannot be reconstructed.
  },
};
