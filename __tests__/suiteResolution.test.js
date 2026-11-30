const { execFileSync } = require('node:child_process');
const path = require('node:path');

test('Android Metro resolves real onboarding and benchmark imports to validated configuration code', () => {
  // Use Metro outside Jest's resolver: Jest prefers TS, whereas Metro prefers JSON.
  expect(
    execFileSync(
      process.execPath,
      [path.resolve(__dirname, '../scripts/check-suite-resolution.cjs')],
      { encoding: 'utf8' },
    ),
  ).toContain('3 startup modules');
});
