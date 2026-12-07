module.exports = {
  root: true,
  ignorePatterns: [
    'build/**',
    'output/**',
    'exports/**',
    'datasets/**',
    'private-data/**',
    '**/.venv/**',
    'android/**/build/**',
    'android/**/.cxx/**',
    'dashboard/**',
  ],
  extends: '@react-native',
  // Explicitly mark intentionally detached promises; their handlers stay intact.
  rules: { 'no-void': ['warn', { allowAsStatement: true }] },
};
