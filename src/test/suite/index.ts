// Runs inside the test VS Code: every *.test.js in this folder, with Mocha.
import * as fs from 'node:fs';
import * as path from 'node:path';
import Mocha = require('mocha');

export function run(): Promise<void> {
  const grep = process.env.IZZY_TEST_GREP;
  const mocha = new Mocha({ ui: 'tdd', timeout: 180_000, color: true, ...(grep ? { grep } : {}) });
  for (const f of fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).sort()) { mocha.addFile(path.join(__dirname, f)); }
  return new Promise((resolve, reject) => {
    mocha.run((failures) => (failures ? reject(new Error(`${failures} ${failures === 1 ? 'test' : 'tests'} failed.`)) : resolve()));
  });
}
