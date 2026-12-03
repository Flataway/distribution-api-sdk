/**
 * A partner's setup and the go-live check, behind `npx
 * @onseason/distribution-api-sdk setup`. The steps talk to the user through
 * `Io`, so the same code runs guided in a terminal, from flags in CI, and in
 * tests. Running it again is safe: each step shows what is set now, and
 * Enter keeps it.
 */
import type { OnSeason } from '../client';
import { NotFoundError } from '../core/errors';
import type { CreateOutgoingWebhookAppDtoEventsItem } from '../generated/models';
import type { EnvFile } from './env_file';

export interface Io {
    print(line?: string): void;
    /** Asks a question; Enter gives `fallback`. */
    ask(question: string, fallback?: string): Promise<string>;
    /** Asks yes or no; Enter gives `fallback`. */
    confirm(question: string, fallback: boolean): Promise<boolean>;
}

export type WebhookEventName = CreateOutgoingWebhookAppDtoEventsItem;

/** What to change without asking: the flags. A flag given skips its question; one left out is asked about in a terminal. */
export interface SetupFlags {
    webhookUrl?: string;
    /** The events the webhook receives; empty: every one, ones added later included. */
    events?: WebhookEventName[];
    commission?: number;
    rotateSecret?: boolean;
    test?: boolean;
    /** Save your key, environment and any new webhook secret to the env file. */
    saveEnv?: boolean;
}

export interface SetupOptions {
    /** Ask about each step its flag doesn't answer, what is set now as the default. Otherwise: apply the flags only. */
    interactive: boolean;
    flags: SetupFlags;
    /** Where to save your key and secret; without one, the setup saves nothing. */
    env?: EnvFile;
    /** What the setup was run with, to save: ONSEASON_API_KEY, and ONSEASON_ENVIRONMENT or ONSEASON_BASE_URL. */
    connection?: Record<string, string>;
    /** Whether this is PRODUCTION: only there does a passing check mean ready to go live. */
    production?: boolean;
}

/** Where a partner reads what going live takes beyond the check. */
export const GO_LIVE_URL = 'https://developers.onseason.ai/docs/guides/go-live';

export const mark = {
    ok: (text: string) => `✓ ${text}`,
    bad: (text: string) => `✗ ${text}`,
};

/**
 * The events a webhook can receive, as sent (`type`), and when. Typed
 * against the API's own list, so a new event fails the build until it is
 * described here.
 */
export const WEBHOOK_EVENTS = {
    CHANNEL_EVENT_CHECKOUT_COMPLETED: { type: 'channel.checkout.completed', when: 'the guest paid: the stay is booked' },
    CHANNEL_EVENT_CHECKOUT_FAILED: { type: 'channel.checkout.failed', when: 'the stay could not be booked; the guest was not charged' },
    CHANNEL_EVENT_CHECKOUT_EXPIRED: { type: 'channel.checkout.expired', when: 'the guest did not pay in time' },
    CHANNEL_EVENT_CHECKOUT_CANCELLED: { type: 'channel.checkout.cancelled', when: 'the checkout was abandoned before paying' },
    CHANNEL_EVENT_BOOKING_CANCELLED: { type: 'channel.booking.cancelled', when: 'one of your bookings was cancelled, by anyone' },
    CHANNEL_EVENT_PAYMENT_REFUNDED: { type: 'channel.payment.refunded', when: 'a refund reached the guest' },
} as const satisfies Record<WebhookEventName, { type: string; when: string }>;

const EVENT_NAMES = Object.keys(WEBHOOK_EVENTS) as WebhookEventName[];

/**
 * Events from what a person types: `all` (or nothing) for every event, or a
 * list of numbers from the menu or event types, with or without `channel.`:
 * `1,5`, `checkout.completed booking.cancelled`.
 */
export function parseEvents(text: string): WebhookEventName[] {
    const words = text
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);
    if (words.length === 0 || (words.length === 1 && words[0] === 'all')) return [];
    const chosen = words.map((word) => {
        const byNumber = /^\d+$/.test(word) ? EVENT_NAMES[Number(word) - 1] : undefined;
        const byType = EVENT_NAMES.find((name) => {
            const { type } = WEBHOOK_EVENTS[name];
            return type === word || type === `channel.${word}`;
        });
        const name = byNumber ?? byType;
        if (!name) throw new Error(`Not an event: ${word}. Use numbers 1 to ${EVENT_NAMES.length}, event types, or "all".`);
        return name;
    });
    return [...new Set(chosen)];
}

function sameEvents(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((name) => b.includes(name));
}

function describeEvents(events: readonly string[]): string {
    return events.length === 0
        ? 'every event'
        : events.map((name) => WEBHOOK_EVENTS[name as WebhookEventName]?.type ?? name).join(', ');
}

/** The menu's numbers for these events, or "all". */
function asNumbers(events: readonly string[]): string {
    return events.length === 0 ? 'all' : events.map((name) => EVENT_NAMES.indexOf(name as WebhookEventName) + 1).join(',');
}

const SAVED_AS: Record<string, string> = {
    ONSEASON_API_KEY: 'your API key',
    ONSEASON_ENVIRONMENT: 'the environment',
    ONSEASON_BASE_URL: 'the API address',
    ONSEASON_WEBHOOK_SECRET: 'your webhook secret',
};

function inWords(keys: string[]): string {
    const words = keys.map((key) => SAVED_AS[key] ?? key);
    return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '');
}

function showSecret(io: Io, secret: string): void {
    io.print();
    io.print('  Your webhook secret. It is shown this once: store it where your server reads it,');
    io.print('  for example as ONSEASON_WEBHOOK_SECRET, and check every delivery with verifyWebhook().');
    io.print(`  ${secret}`);
    io.print();
}

/** The events question, asked again until the answer is one. */
async function askEvents(io: Io, current: readonly string[]): Promise<WebhookEventName[]> {
    io.print();
    io.print('What your webhook receives:');
    EVENT_NAMES.forEach((name, index) => {
        const { type, when } = WEBHOOK_EVENTS[name];
        io.print(`  ${index + 1}. ${type.padEnd(28)} ${when}`);
    });
    for (;;) {
        const answer = await io.ask('Events: numbers like 1,5, or "all" for every one, ones added later included', asNumbers(current));
        try {
            return parseEvents(answer);
        } catch (error) {
            io.print(mark.bad((error as Error).message));
        }
    }
}

/** Sets up what can be, then runs the go-live check. True when ready. */
export async function runSetup(onseason: OnSeason, io: Io, options: SetupOptions): Promise<boolean> {
    const { interactive, flags, env, connection = {} } = options;

    // 1. Who you are to OnSeason.
    let partner = await onseason.partner.get();
    io.print(`Setting up ${partner.name}.`);
    io.print();

    // 2. Your webhook: where it goes, and what it receives.
    let app = await onseason.webhooks.get().catch((error: unknown) => {
        if (error instanceof NotFoundError) return undefined;
        throw error;
    });
    let url = flags.webhookUrl === app?.urls[0] ? undefined : flags.webhookUrl;
    if (interactive && flags.webhookUrl === undefined) {
        io.print(app
            ? `Your webhook: ${app.urls[0]}, receiving ${describeEvents(app.events)}`
            : 'You have no webhook yet. OnSeason sends it each checkout paid, failed or expired, and each cancellation and refund.');
        const answer = await io.ask(
            app ? 'Webhook URL (Enter to keep it)' : 'Webhook URL, https (Enter to skip for now)',
            app?.urls[0] ?? '',
        );
        url = answer && answer !== app?.urls[0] ? answer : undefined;
    }
    let events = flags.events;
    if (interactive && flags.events === undefined && (app || url)) {
        const chosen = await askEvents(io, app?.events ?? []);
        events = sameEvents(chosen, app?.events ?? []) ? undefined : chosen;
    }
    let newSecret: string | undefined;
    if (app && (url || events)) {
        app = await onseason.webhooks.update({ ...(url && { urls: [url] }), ...(events && { events }) });
        if (url) io.print(mark.ok(`Your webhook now goes to ${url}`));
        if (events) io.print(mark.ok(`Your webhook now receives ${describeEvents(app.events)}`));
    } else if (url) {
        app = await onseason.webhooks.create({ urls: [url], ...(events && { events }) });
        io.print(mark.ok(`Webhook created: ${url}, receiving ${describeEvents(app.events)}`));
        newSecret = app.signature?.secret;
    } else if (events) {
        io.print(mark.bad('No webhook yet, so no events to choose: set its URL too'));
    }

    // 3. Its secret, for one that leaked or was lost.
    let rotate = Boolean(flags.rotateSecret);
    if (interactive && flags.rotateSecret === undefined && app && !newSecret) {
        rotate = await io.confirm('Replace your webhook secret? The old one stops working at once', false);
    }
    if (rotate) {
        if (!app) {
            io.print(mark.bad('No webhook yet, so no secret to replace'));
        } else {
            const { signature } = await onseason.webhooks.rotateSecret();
            io.print(mark.ok('New webhook secret: the old one no longer works'));
            newSecret = signature.secret;
        }
    }

    // 4. Your key and secret, saved where your server reads them; a secret not saved is shown, once.
    let saved = false;
    if (env) {
        const values = { ...connection, ...(newSecret && { ONSEASON_WEBHOOK_SECRET: newSecret }) };
        const current = await env.read();
        const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => current[key] !== value));
        const keys = Object.keys(changed);
        if (keys.length > 0) {
            io.print();
            const save = flags.saveEnv || (interactive && (await io.confirm(`Save ${inWords(keys)} to ${env.path}?`, true)));
            if (save) {
                await env.write(changed);
                saved = true;
                io.print(mark.ok(`Saved ${inWords(keys)} to ${env.path}`));
                if ((await env.ignoredByGit()) === false) {
                    io.print(mark.bad(`git doesn't ignore ${env.path}: add it to .gitignore, or your key could be committed`));
                }
            }
        }
    }
    if (newSecret && !saved) showSecret(io, newSecret);

    // 5. Your commission.
    let commission = flags.commission;
    if (interactive && flags.commission === undefined) {
        io.print();
        const answer = await io.ask(
            `Your commission, in percent of what the guest pays less taxes, at most ${partner.maxChannelCommissionPercentage}`,
            String(partner.channelCommissionPercentage),
        );
        const value = Number(answer);
        commission = Number.isFinite(value) && value !== partner.channelCommissionPercentage ? value : undefined;
    }
    if (commission !== undefined) {
        partner = await onseason.partner.update({ channelCommissionPercentage: commission });
        io.print(mark.ok(`Commission set to ${partner.channelCommissionPercentage}%: quotes from now on use it`));
    }

    // 6. A signed test delivery.
    let test = Boolean(flags.test);
    if (interactive && flags.test === undefined && app) {
        test = await io.confirm('Send a signed test delivery to your webhook?', true);
    }
    if (test) {
        if (!app) {
            io.print(mark.bad('No webhook yet, so nowhere to send a test'));
        } else {
            const { id } = await onseason.webhooks.sendTest();
            io.print(mark.ok(`Test delivery ${id} is on its way (event type channel.test)`));
        }
    }

    io.print();
    return runCheck(onseason, io, options.production);
}

/**
 * The go-live check. True when ready. It checks the settings only: on
 * staging, testing and certification still come before going live.
 */
export async function runCheck(onseason: OnSeason, io: Io, production = false): Promise<boolean> {
    const setup = await onseason.partner.setup();
    for (const check of setup.checks) {
        io.print(check.ok ? mark.ok(`${check.name}: ${check.detail}`) : mark.bad(`${check.name}: ${check.detail}`));
    }
    io.print();
    if (!setup.ready) {
        io.print('Not ready yet: fix the ✗ above.');
    } else if (production) {
        io.print('Ready to go live.');
    } else {
        io.print(`Setup complete. Next: test your integration on staging, then get certified: ${GO_LIVE_URL}`);
    }
    return setup.ready;
}
