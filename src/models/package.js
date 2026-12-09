'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
    class Package extends Model { }

    Package.init({
        name: DataTypes.STRING,
        category: {
            type: DataTypes.STRING,
            allowNull: false,
            defaultValue: 'Paket Lainnya',
        },
        location: DataTypes.STRING,
        price: DataTypes.STRING,
        description: DataTypes.TEXT,
        included: DataTypes.JSON,
        imageUrl: DataTypes.STRING
    }, {
        sequelize,
        modelName: 'Package',
    });

    return Package;
};
