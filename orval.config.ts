import { defineConfig } from 'orval';

/**
 * Everything under src/generated comes from spec/openapi.json (the
 * Distribution API spec, fetched by `pnpm spec:pull`). Never edit it by
 * hand: pull the spec again and run `pnpm generate`. The Update spec
 * workflow does both every day.
 */
export default defineConfig({
    // One typed function per route. Each one goes through onseasonFetch,
    // which adds the key, the base URL, retries and the timeout.
    client: {
        input: { target: './spec/openapi.json' },
        output: {
            mode: 'tags-split',
            client: 'fetch',
            target: 'src/generated/endpoints',
            schemas: 'src/generated/models',
            clean: true,
            override: {
                mutator: { path: './src/core/request.ts', name: 'onseasonFetch' },
                enumGenerationType: 'union',
            },
        },
    },
    // Zod schemas: per route (request bodies, params, answers) and per type.
    zod: {
        input: { target: './spec/openapi.json' },
        output: {
            mode: 'tags-split',
            client: 'zod',
            target: 'src/generated/zod',
            fileExtension: '.zod.ts',
            schemas: { path: 'src/generated/zod/models', type: 'zod' },
            clean: true,
            // Zod 4: .parse(), .safeParse(), .extend() and the rest, with
            // English messages. A bundler still drops every schema a
            // partner's code doesn't import.
            override: { zod: { version: 4 } },
        },
    },
});
