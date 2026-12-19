'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('News', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER,
      },
      location: {
        type: Sequelize.STRING(20),
        allowNull: false,
      },
      title: {
        type: Sequelize.STRING(200),
        allowNull: false,
      },
      slug: {
        type: Sequelize.STRING(220),
        allowNull: false,
      },
      category: {
        type: Sequelize.STRING(60),
        allowNull: false,
        defaultValue: 'Informasi',
      },
      excerpt: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      content: {
        type: Sequelize.TEXT,
        allowNull: false,
      },
      imageUrl: {
        type: Sequelize.STRING(500),
        allowNull: true,
      },
      author: {
        type: Sequelize.STRING(100),
        allowNull: false,
        defaultValue: 'Tim Redaksi Hannah',
      },
      isPublished: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      publishedAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE,
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE,
      },
    });

    await queryInterface.addIndex('News', ['location', 'slug'], {
      unique: true,
      name: 'news_location_slug_unique',
    });

    await queryInterface.addIndex('News', ['location', 'isPublished', 'publishedAt'], {
      name: 'news_location_published_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('News');
  },
};
