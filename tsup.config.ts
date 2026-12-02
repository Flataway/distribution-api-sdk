import { defineConfig } from 'tsup';

export default defineConfig([
    // The library: ESM and CommonJS, with types.
    {
        entry: { index: 'src/index.ts', schemas: 'src/schemas.ts' },
        format: ['esm', 'cjs'],
        dts: true,
        sourcemap: true,
        splitting: false,
        treeshake: true,
        // Zod is a dependency: one instance shared with the partner's own code.
        external: ['zod'],
    },
    // The command line (npx @onseason/distribution-api-sdk setup): Node only.
    {
        entry: { cli: 'src/cli.ts' },
        format: ['esm'],
        platform: 'node',
        target: 'node22',
        banner: { js: '#!/usr/bin/env node' },
        splitting: false,
        external: ['zod'],
    },
]);
