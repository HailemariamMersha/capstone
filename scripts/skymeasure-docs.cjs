const fs = require('node:fs');
const path = require('node:path');
const repository =
  'https://github.com/HailemariamMersha/capstone/blob/feature/configurable-rounds/';

// The dashboard serves measurement guides, not the whole repository. Keep
// sibling guide links local and send source/history links to their repo files.
function measurementLinks(markdown) {
  return markdown.replace(/(\]\()([^\s)]+)(\))/g, (match, open, href, close) => {
    if (/^(?:[a-z]+:|\/|#)/i.test(href)) return match;
    const [file, fragment] = href.split('#');
    const target = path.posix.normalize(`docs/measurements/${file}`);
    if (target.startsWith('docs/measurements/')) return match;
    const destination =
      target === 'scripts/measurements/columns.json'
        ? '/measurements/columns.json'
        : repository + target;
    return open + destination + (fragment ? `#${fragment}` : '') + close;
  });
}
fs.mkdirSync('dashboard/public/measurements', { recursive: true });
fs.cpSync('docs/measurements/audits', 'dashboard/public/measurements/audits', {
  recursive: true,
});
for (const name of fs.readdirSync('docs/measurements')) {
  if (name.endsWith('.md'))
    fs.writeFileSync(
      `dashboard/public/measurements/${name}`,
      measurementLinks(fs.readFileSync(`docs/measurements/${name}`, 'utf8')),
    );
}
fs.copyFileSync(
  'scripts/measurements/columns.json',
  'dashboard/public/measurements/columns.json',
);
fs.writeFileSync(
  'dashboard/public/measurement-guide.md',
  fs
    .readFileSync('docs/skymeasure/combined-csv.md', 'utf8')
    .replaceAll('(../measurements/', '(/measurements/')
    .replaceAll('(../../scripts/measurements/', '(/measurements/')
    .replaceAll('(dashboard-filters.md)', '(/dashboard-filters.md)'),
);
fs.writeFileSync(
  'dashboard/public/dashboard-filters.md',
  fs
    .readFileSync('docs/skymeasure/dashboard-filters.md', 'utf8')
    .replaceAll('(../measurements/', '(/measurements/')
    .replaceAll('(combined-csv.md)', '(/measurement-guide.md)')
    .replaceAll(
      '(trip-workspace.md)',
      '(https://github.com/HailemariamMersha/capstone/blob/feature/configurable-rounds/docs/skymeasure/trip-workspace.md)',
    ),
);
console.log(
  'Dashboard measurement documentation refreshed from the repository dictionary.',
);
