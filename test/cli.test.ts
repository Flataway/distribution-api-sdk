import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { type EnvFile, envFile, withValues } from '../src/cli/env_file';
import { type Io, parseEvents, runCheck, runSetup } from '../src/cli/setup';

import { apiError, client, json } from './helpers';

const partner = { id: 'p-1', name: 'ACME', paymentMethod: 'LINK', channelCommissionPercentage: 5, maxChannelCommissionPercentage: 15 };
const app = { id: 'app-1', urls: ['https://old.example/hooks'], events: [], signature: { header: 'x-zepl-signature-webhook' } };
const ready = { ready: true, checks: [{ name: 'webhook', ok: true, detail: 'set' }] };

/** A fake API: answers by method and path, and records each call. */
function api(routes: Record<string, (body: unknown) => Response>) {
    const calls: string[] = [];
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const key = `${init?.method ?? 'GET'} ${new URL(String(input)).pathname.replace('/api/v1', '')}`;
        calls.push(key);
        const route = routes[key];
        if (!route) throw new Error(`no route for ${key}`);
        return route(init?.body ? JSON.parse(String(init.body)) : undefined);
    }) as typeof globalThis.fetch;
    return { fetch, calls };
}

/** An Io that answers from a script and keeps what was printed. */
function scripted(answers: string[] = []) {
    const printed: string[] = [];
    const io: Io = {
        print: (line = '') => printed.push(line),
        ask: async (_question, fallback) => answers.shift() || fallback || '',
        confirm: async (_question, fallback) => {
            const answer = answers.shift();
            return answer ? answer === 'y' : fallback;
        },
    };
    return { io, printed };
}

describe('setup from flags', () => {
    it('points the existing webhook at the URL, sets the commission and sends a test', async () => {
        const sent: unknown[] = [];
        const { fetch, calls } = api({
            'GET /channels': () => json(200, [partner]),
            'GET /outgoing-webhooks': () => json(200, app),
            'PATCH /outgoing-webhooks': (body) => (sent.push(body), json(200, { ...app, urls: ['https://new.example/hooks'] })),
            'PUT /channels': (body) => (sent.push(body), json(200, { ...partner, channelCommissionPercentage: 10 })),
            'POST /outgoing-webhooks/test': () => json(202, { id: 'evt-1', type: 'channel.test' }),
            'GET /channels/setup': () => json(200, ready),
        });
        const { io, printed } = scripted();

        const done = await runSetup(client(fetch), io, {
            interactive: false,
            flags: { webhookUrl: 'https://new.example/hooks', commission: 10, test: true },
        });

        expect(done).toBe(true);
        expect(sent).toEqual([{ urls: ['https://new.example/hooks'] }, { channelCommissionPercentage: 10 }]);
        expect(calls).toContain('POST /outgoing-webhooks/test');
        expect(printed.join('\n')).toMatch(/Setup complete\. Next: test your integration on staging/);
    });

    it('changes nothing it was not asked to', async () => {
        const { fetch, calls } = api({
            'GET /channels': () => json(200, [partner]),
            'GET /outgoing-webhooks': () => json(200, app),
            'GET /channels/setup': () => json(200, ready),
        });

        await runSetup(client(fetch), scripted().io, { interactive: false, flags: {} });

        expect(calls).toEqual(['GET /channels', 'GET /outgoing-webhooks', 'GET /channels/setup']);
    });
});

describe('guided setup', () => {
    it('creates a webhook for a partner without one, shows its secret once, and keeps the commission on Enter', async () => {
        const { fetch, calls } = api({
            'GET /channels': () => json(200, [partner]),
            'GET /outgoing-webhooks': () => apiError(404, 'This channel has no outgoing webhook app'),
            'POST /outgoing-webhooks': (body) =>
                json(201, { ...app, ...(body as object), signature: { ...app.signature, secret: 'whsec_shown_once' } }),
            'POST /outgoing-webhooks/test': () => json(202, { id: 'evt-1', type: 'channel.test' }),
            'GET /channels/setup': () => json(200, ready),
        });
        // The webhook URL; Enter for its events (all) and the commission; yes to the test delivery.
        const { io, printed } = scripted(['https://new.example/hooks', '', '', 'y']);

        await runSetup(client(fetch), io, { interactive: true, flags: {} });

        expect(calls).toEqual([
            'GET /channels',
            'GET /outgoing-webhooks',
            'POST /outgoing-webhooks',
            'POST /outgoing-webhooks/test',
            'GET /channels/setup',
        ]);
        expect(printed.filter((line) => line.includes('whsec_shown_once'))).toHaveLength(1);
    });

    it('uses the flags it was given without asking, and asks the rest', async () => {
        const sent: unknown[] = [];
        const { fetch, calls } = api({
            'GET /channels': () => json(200, [partner]),
            'GET /outgoing-webhooks': () => json(200, app),
            'PATCH /outgoing-webhooks': (body) => (sent.push(body), json(200, { ...app, urls: ['https://new.example/hooks'] })),
            'PUT /channels': (body) => (sent.push(body), json(200, { ...partner, channelCommissionPercentage: 10 })),
            'POST /outgoing-webhooks/test': () => json(202, { id: 'evt-1', type: 'channel.test' }),
            'GET /channels/setup': () => json(200, ready),
        });
        // Asked only: the events (Enter keeps them) and replacing the secret (no).
        const answers = ['', 'n'];
        const { io } = scripted(answers);

        await runSetup(client(fetch), io, {
            interactive: true,
            flags: { webhookUrl: 'https://new.example/hooks', commission: 10, test: true },
        });

        expect(answers).toEqual([]);
        expect(sent).toEqual([{ urls: ['https://new.example/hooks'] }, { channelCommissionPercentage: 10 }]);
        expect(calls).toContain('POST /outgoing-webhooks/test');
    });
});

/** An env file in memory. */
function memoryEnv(initial: Record<string, string> = {}, ignored: boolean | undefined = true) {
    const values = { ...initial };
    const writes: Record<string, string>[] = [];
    const env: EnvFile = {
        path: '.env',
        read: async () => ({ ...values }),
        write: async (changed) => {
            writes.push(changed);
            Object.assign(values, changed);
        },
        ignoredByGit: async () => ignored,
    };
    return { env, writes };
}

const connection = { ONSEASON_API_KEY: 'os_key', ONSEASON_ENVIRONMENT: 'STAGING' };

describe('webhook events', () => {
    it('sets the events the webhook receives from flags', async () => {
        const sent: unknown[] = [];
        const { fetch } = api({
            'GET /channels': () => json(200, [partner]),
            'GET /outgoing-webhooks': () => json(200, app),
            'PATCH /outgoing-webhooks': (body) => (sent.push(body), json(200, { ...app, ...(body as object) })),
            'GET /channels/setup': () => json(200, ready),
        });
        const { io, printed } = scripted();

        await runSetup(client(fetch), io, {
            interactive: false,
            flags: { events: ['CHANNEL_EVENT_CHECKOUT_COMPLETED', 'CHANNEL_EVENT_BOOKING_CANCELLED'] },
        });

        expect(sent).toEqual([{ events: ['CHANNEL_EVENT_CHECKOUT_COMPLETED', 'CHANNEL_EVENT_BOOKING_CANCELLED'] }]);
        expect(printed).toContain('✓ Your webhook now receives channel.checkout.completed, channel.booking.cancelled');
    });

    it('chooses events by number, asks again on an answer that is not one, and keeps them on Enter', async () => {
        const sent: unknown[] = [];
        let current = app;
        const { fetch, calls } = api({
            'GET /channels': () => json(200, [partner]),
            'GET /outgoing-webhooks': () => json(200, current),
            'PATCH /outgoing-webhooks': (body) => {
                sent.push(body);
                current = { ...current, ...(body as object) };
                return json(200, current);
            },
            'GET /channels/setup': () => json(200, ready),
        });
        // Enter to keep the URL; a wrong answer, then 1 and 5; no new secret; Enter for the commission; no test.
        const first = scripted(['', 'nine', '1, 5', 'n', '', 'n']);

        await runSetup(client(fetch), first.io, { interactive: true, flags: {} });

        expect(first.printed.some((line) => line.startsWith('✗ Not an event: nine'))).toBe(true);
        expect(sent).toEqual([{ events: ['CHANNEL_EVENT_CHECKOUT_COMPLETED', 'CHANNEL_EVENT_BOOKING_CANCELLED'] }]);

        // Run again, Enter on everything: nothing changes.
        calls.length = 0;
        await runSetup(client(fetch), scripted(['', '', 'n', '', 'n']).io, { interactive: true, flags: {} });
        expect(calls).not.toContain('PATCH /outgoing-webhooks');
    });

    it('reads numbers, event types with or without channel., and all', () => {
        expect(parseEvents('all')).toEqual([]);
        expect(parseEvents('')).toEqual([]);
        expect(parseEvents('2 6,2')).toEqual(['CHANNEL_EVENT_CHECKOUT_FAILED', 'CHANNEL_EVENT_PAYMENT_REFUNDED']);
        expect(parseEvents('checkout.expired, channel.booking.cancelled')).toEqual([
            'CHANNEL_EVENT_CHECKOUT_EXPIRED',
            'CHANNEL_EVENT_BOOKING_CANCELLED',
        ]);
        expect(() => parseEvents('7')).toThrow(/Not an event: 7/);
    });
});

describe('saving to the env file', () => {
    const rotating = () =>
        api({
            'GET /channels': () => json(200, [partner]),
            'GET /outgoing-webhooks': () => json(200, app),
            'POST /outgoing-webhooks/secret': () => json(200, { signature: { ...app.signature, secret: 'whsec_new' } }),
            'GET /channels/setup': () => json(200, ready),
        });

    it('saves the key and a new secret, and then does not print the secret', async () => {
        const { env, writes } = memoryEnv();
        const { io, printed } = scripted();

        await runSetup(client(rotating().fetch), io, {
            interactive: false,
            flags: { rotateSecret: true, saveEnv: true },
            env,
            connection,
        });

        expect(writes).toEqual([{ ...connection, ONSEASON_WEBHOOK_SECRET: 'whsec_new' }]);
        expect(printed).toContain('✓ Saved your API key, the environment and your webhook secret to .env');
        expect(printed.join('\n')).not.toContain('whsec_new');
    });

    it('shows the secret when told not to save it, and warns when git would commit the file', async () => {
        const declined = memoryEnv();
        // Enter for the URL and events; yes to a new secret, no to saving it; Enter for the commission; no test.
        const first = scripted(['', '', 'y', 'n', '', 'n']);
        await runSetup(client(rotating().fetch), first.io, { interactive: true, flags: {}, env: declined.env, connection });
        expect(declined.writes).toEqual([]);
        expect(first.printed.filter((line) => line.includes('whsec_new'))).toHaveLength(1);

        const tracked = memoryEnv({}, false);
        const second = scripted();
        await runSetup(client(rotating().fetch), second.io, {
            interactive: false,
            flags: { saveEnv: true },
            env: tracked.env,
            connection,
        });
        expect(second.printed).toContain("✗ git doesn't ignore .env: add it to .gitignore, or your key could be committed");
    });

    it('does not offer to save what the file already has', async () => {
        const { env, writes } = memoryEnv(connection);
        const asked: string[] = [];
        const { io } = scripted(['', '', 'n', '', 'n']);
        const confirm = io.confirm;
        io.confirm = (question, fallback) => (asked.push(question), confirm(question, fallback));

        await runSetup(client(rotating().fetch), io, { interactive: true, flags: {}, env, connection });

        expect(writes).toEqual([]);
        expect(asked.some((question) => question.startsWith('Save'))).toBe(false);
    });
});

describe('the env file', () => {
    it('changes a key on its own line, adds new ones at the end, and keeps the rest', () => {
        const before = '# OnSeason\nexport ONSEASON_API_KEY=old\nOTHER=1\n\n';
        expect(withValues(before, { ONSEASON_API_KEY: 'new', ONSEASON_WEBHOOK_SECRET: 'whsec_a b' })).toBe(
            '# OnSeason\nONSEASON_API_KEY=new\nOTHER=1\nONSEASON_WEBHOOK_SECRET="whsec_a b"\n',
        );
    });

    it('creates the file readable by you only, and reads back what it wrote', async () => {
        const path = join(await mkdtemp(join(tmpdir(), 'onseason-env-')), '.env');
        const file = envFile(path);

        await file.write({ ONSEASON_API_KEY: 'os_key' });
        await writeFile(path, `${await readFile(path, 'utf8')}# kept\n`);
        await file.write({ ONSEASON_WEBHOOK_SECRET: 'whsec_x' });

        expect((await stat(path)).mode & 0o777).toBe(0o600);
        expect(await file.read()).toEqual({ ONSEASON_API_KEY: 'os_key', ONSEASON_WEBHOOK_SECRET: 'whsec_x' });
        expect(await readFile(path, 'utf8')).toContain('# kept');
    });
});

describe('check', () => {
    it('lists each check and says when the partner is not ready', async () => {
        const { fetch } = api({
            'GET /channels/setup': () =>
                json(200, { ready: false, checks: [{ name: 'webhook', ok: false, detail: 'No webhook app yet' }] }),
        });
        const { io, printed } = scripted();

        await expect(runCheck(client(fetch), io)).resolves.toBe(false);
        expect(printed).toContain('✗ webhook: No webhook app yet');
        expect(printed.join('\n')).toMatch(/Not ready yet/);
    });
});
