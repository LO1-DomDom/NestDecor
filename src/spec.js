const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const yaml = require('js-yaml');

function loadSpec() {
  return yaml.load(readFileSync(join(__dirname, 'openapi.yaml'), 'utf8'));
}

module.exports = { loadSpec };
