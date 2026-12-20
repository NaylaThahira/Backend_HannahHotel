'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadEnvironment } = require('./environment');

function databaseConfig(environment) {
  const env = loadEnvironment(environment, { ...process.env });
  const isProduction = environment === 'production';

  const config = {
    username: env.DB_USER ?? (isProduction ? env.POSTGRES_USER : undefined),
    password: env.DB_PASSWORD ?? (isProduction ? env.POSTGRES_PASSWORD : undefined),
    database: environment === 'test'
      ? env.DB_NAME_TEST
      : env.DB_NAME ?? (isProduction ? env.POSTGRES_DB : undefined),
    host: env.DB_HOST ?? (isProduction ? env.POSTGRES_HOST : undefined),
    port: env.DB_PORT ?? (isProduction ? env.POSTGRES_PORT : undefined),
    dialect: 'postgres',
    logging: false,
    pool: {
      max: Number(env.DB_POOL_MAX || 10),
      min: 2,
      acquire: 30000,
      idle: 10000,
    },
  };

  if (isProduction) {
    const ca = env.DB_SSL_CA?.replace(/\\n/g, '\n').trim()
      || fs.readFileSync(path.resolve(__dirname, '../../prod-ca-2021.crt'), 'utf8');

    config.dialectOptions = {
      ssl: {
        require: true,
        rejectUnauthorized: true,
        ca,
      },
    };
  }

  return config;
}

module.exports = {
  get development() {
    return databaseConfig('development');
  },
  get test() {
    return databaseConfig('test');
  },
  get production() {
    return databaseConfig('production');
  },
};
