'use strict';

const path = require('node:path');
const dotenv = require('dotenv');

function loadEnvironment(environment = process.env.NODE_ENV || 'development', variables = process.env) {
  const filename = environment === 'production' ? '.env.production' : '.env';
  const result = dotenv.config({
    path: path.resolve(__dirname, '../../', filename),
    processEnv: variables,
    quiet: true,
  });

  if (result.error && result.error.code !== 'ENOENT') {
    throw result.error;
  }

  return variables;
}

module.exports = { loadEnvironment };
