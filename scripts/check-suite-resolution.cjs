/* Metro tries JSON before TypeScript; configuration code must have a unique name. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolve } = require('metro-resolver');

function checkSuiteResolution() {
  const root = path.resolve(__dirname, '..');
  const resolver = require('../metro.config').resolver;
  const entries = [
    'src/participant/consent.ts',
    'src/participant/defaults.ts',
    'src/reference/tripMlab.ts',
  ];
  for (const entry of entries) {
    const originModulePath = path.join(root, entry);
    const specifier = fs
      .readFileSync(originModulePath, 'utf8')
      .match(/from ['"]([^'"]+\/config\/suite[^'"]*)['"]/)[1];
    const result = resolve(
      {
        ...resolver,
        mainFields: resolver.resolverMainFields,
        assetExts: new Set(resolver.assetExts),
        originModulePath,
        preferNativePlatform: true,
        getPackageForModule: () => null,
        fileSystemLookup(file) {
          try {
            const stat = fs.statSync(file);
            return {
              exists: true,
              type: stat.isDirectory() ? 'd' : 'f',
              realPath: fs.realpathSync(file),
            };
          } catch {
            return { exists: false };
          }
        },
      },
      specifier,
      'android',
    );
    assert.equal(result.type, 'sourceFile');
    assert.equal(
      result.filePath,
      path.join(root, 'src/config/suiteConfig.ts'),
      `${entry} must load the validated module, never the raw JSON`,
    );
  }
  return entries.length;
}
module.exports = { checkSuiteResolution };
if (require.main === module) {
  console.log(
    `Metro suite resolution verified for ${checkSuiteResolution()} startup modules.`,
  );
}
