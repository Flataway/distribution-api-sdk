// Fetches the Distribution API spec into spec/openapi.json, from a URL or a
// file: the argument, or else ONSEASON_SPEC_URL. Then run `pnpm generate`.
//
//     pnpm spec:pull https://…/openapi.json
//     pnpm spec:pull ./openapi.json
import { readFileSync, writeFileSync } from 'node:fs';

const source = process.argv[2] ?? process.env.ONSEASON_SPEC_URL;
if (!source) {
    console.error('Pass the spec URL or file (pnpm spec:pull <url-or-path>), or set ONSEASON_SPEC_URL');
    process.exit(1);
}

let text;
if (/^https?:\/\//.test(source)) {
    const response = await fetch(source);
    if (!response.ok) {
        console.error(`${source} answered ${response.status}`);
        process.exit(1);
    }
    text = await response.text();
} else {
    text = readFileSync(source, 'utf8');
}

const spec = JSON.parse(text);
if (!spec.openapi || !spec.paths) {
    console.error(`${source} is not an OpenAPI document`);
    process.exit(1);
}
// The same formatting every time, so a pull with no change leaves no diff.
writeFileSync('spec/openapi.json', `${JSON.stringify(spec, null, 2)}\n`);
console.log(`spec/openapi.json: ${spec.info?.title} ${spec.info?.version}, ${Object.keys(spec.paths).length} paths. Now run: pnpm generate`);
