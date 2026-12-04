import { Core } from './core/call';
import {
    ApiKeys,
    Availability,
    Checkouts,
    Listings,
    Partner,
    Quotes,
    Reservations,
    Reviews,
    Search,
    Webhooks,
} from './resources';

/** Which OnSeason API to call. Exactly these values. */
export type Environment = 'STAGING' | 'PRODUCTION';

/** The API's address in each environment. */
export const ENVIRONMENTS: Readonly<Record<Environment, string>> = Object.freeze({
    STAGING: 'https://zepl-staging.onseason.ai',
    PRODUCTION: 'https://zepl.onseason.ai',
});

export interface OnSeasonOptions {
    /** Your API key. Keep it on your server: it can book stays and manage your keys. */
    apiKey: string;
    /**
     * STAGING (the default) to build and test against, PRODUCTION for real
     * guests. Each environment has its own keys.
     */
    environment?: Environment;
    /**
     * Another address to call instead of an environment's, with or without the
     * trailing /api/v1. Pass this or `environment`, not both.
     */
    baseUrl?: string;
    /** How long one attempt may take. Default 60 000 ms. */
    timeoutMs?: number;
    /**
     * Retries for calls that are safe to repeat (reads, cancels, checkout
     * create), after a network failure, a 429 or a 5xx. Default 2.
     */
    maxRetries?: number;
    /** Checks request bodies against the API's spec before sending. Default true. */
    validateRequests?: boolean;
    /** A fetch to use instead of the global one. */
    fetch?: typeof globalThis.fetch;
    /**
     * Allows running in a browser, a web worker or a mobile app. Don't: the
     * key would be visible to anyone who opens the page or the app. Call the
     * API from your server instead.
     */
    dangerouslyAllowBrowser?: boolean;
}

/**
 * The OnSeason Distribution API.
 *
 *     const onseason = new OnSeason({ apiKey, environment: 'STAGING' });
 *     const quote = await onseason.quotes.create({ listingID, checkInDate, checkOutDate, guests: 2 });
 */
export class OnSeason {
    readonly listings: Listings;
    readonly availability: Availability;
    readonly search: Search;
    readonly quotes: Quotes;
    readonly checkouts: Checkouts;
    readonly reservations: Reservations;
    readonly reviews: Reviews;
    readonly partner: Partner;
    readonly webhooks: Webhooks;
    readonly apiKeys: ApiKeys;

    constructor(options: OnSeasonOptions) {
        if (!options?.apiKey) {
            throw new TypeError('new OnSeason() needs an apiKey');
        }
        if (isClientSide() && !options.dangerouslyAllowBrowser) {
            throw new TypeError(
                'The OnSeason SDK runs on your server: in a browser or an app your API key would be visible to anyone. Call the API from your backend, or pass dangerouslyAllowBrowser: true if you know what you are doing.',
            );
        }
        const fetchImpl = options.fetch ?? globalThis.fetch;
        if (typeof fetchImpl !== 'function') {
            throw new TypeError('No fetch available: use Node 22+ or pass options.fetch');
        }
        const core = new Core(
            {
                baseUrl: resolveBaseUrl(options),
                apiKey: options.apiKey,
                timeoutMs: options.timeoutMs ?? 60_000,
                maxRetries: options.maxRetries ?? 2,
                fetch: fetchImpl.bind(globalThis),
            },
            options.validateRequests ?? true,
        );
        this.listings = new Listings(core);
        this.availability = new Availability(core);
        this.search = new Search(core);
        this.quotes = new Quotes(core);
        this.checkouts = new Checkouts(core);
        this.reservations = new Reservations(core);
        this.reviews = new Reviews(core);
        this.partner = new Partner(core);
        this.webhooks = new Webhooks(core);
        this.apiKeys = new ApiKeys(core);
    }
}

/** The environment's address, or the custom baseUrl. */
function resolveBaseUrl({ environment, baseUrl }: OnSeasonOptions): string {
    if (baseUrl !== undefined && environment !== undefined) {
        throw new TypeError('Pass environment or baseUrl to new OnSeason(), not both');
    }
    if (baseUrl !== undefined) {
        return normalizeBaseUrl(baseUrl);
    }
    const chosen = environment ?? 'STAGING';
    if (!Object.hasOwn(ENVIRONMENTS, chosen)) {
        throw new TypeError(
            `environment must be 'STAGING' or 'PRODUCTION', not ${JSON.stringify(environment)}`,
        );
    }
    return ENVIRONMENTS[chosen];
}

/** The host, without a trailing slash or /api/v1: the generated paths start with /api/v1. */
function normalizeBaseUrl(baseUrl: string): string {
    if (!baseUrl) {
        throw new TypeError('baseUrl is empty: leave it out to use an environment');
    }
    let url: URL;
    try {
        url = new URL(baseUrl);
    } catch {
        throw new TypeError(`baseUrl is not a URL: ${baseUrl}`);
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new TypeError(`baseUrl must be http(s): ${baseUrl}`);
    }
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
}

interface Scope {
    process?: { versions?: { node?: unknown } };
    Deno?: unknown;
    Bun?: unknown;
    EdgeRuntime?: unknown;
    navigator?: { userAgent?: unknown; product?: unknown };
    window?: unknown;
    document?: unknown;
    WorkerGlobalScope?: unknown;
}

/**
 * Whether this runs where its users can read the key: a browser page, a web
 * worker, or a React Native app. A known server runtime never counts, even
 * with a DOM (jsdom in tests); an unknown one without browser signs doesn't
 * either. Exported for tests only.
 */
export function isClientSide(scope: Scope = globalThis as Scope): boolean {
    const server =
        typeof scope.process?.versions?.node === 'string' || // Node, and Bun and Deno with Node compatibility
        scope.Deno !== undefined ||
        scope.Bun !== undefined ||
        typeof scope.EdgeRuntime === 'string' || // Vercel Edge, Next.js middleware
        scope.navigator?.userAgent === 'Cloudflare-Workers';
    if (server) return false;
    return (
        (scope.window !== undefined && scope.document !== undefined) ||
        scope.WorkerGlobalScope !== undefined ||
        scope.navigator?.product === 'ReactNative'
    );
}
