// After `changeset version` bumps package.json, writes the same version into
// src/core/version.ts, which the SDK sends in its user-agent.
import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const file = 'src/core/version.ts';
const before = readFileSync(file, 'utf8');
const after = before.replace(/export const VERSION = '[^']*';/, `export const VERSION = '${version}';`);
if (after === before && !before.includes(`'${version}'`)) {
    console.error(`Could not find the VERSION line in ${file}`);
    process.exit(1);
}
writeFileSync(file, after);
console.log(`${file}: ${version}`);
