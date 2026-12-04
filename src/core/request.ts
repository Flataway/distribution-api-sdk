/**
 * The one place every API call goes through. The generated functions
 * (src/generated/endpoints) call onseasonFetch with their path and request;
 * the client (src/client.ts) passes its settings along as `context`.
 *
 * It adds the base URL and the key, enforces the timeout (reading the answer
 * included), and retries a call that is safe to repeat (`idempotent`) after a
 * network failure, a timeout, or a 408, 429, 500, 502, 503 or 504. It never
 * throws for an answer: it returns { data, status, headers },
 * the shape the generated types describe, and the client turns an error
 * status into an error.
 */
import { DOT_SEGMENT } from './call';
import { ConnectionError, RequestValidationError } from './errors';
import { VERSION } from './version';

export interface RequestContext {
    baseUrl: string;
    apiKey: string;
    timeoutMs: number;
    maxRetries: number;
    fetch: typeof globalThis.fetch;
    /** Safe to send twice: GETs, and cancelling a reservation. */
    idempotent?: boolean;
}

export type RequestOptions = RequestInit & { context?: RequestContext };

/** Retried when the call is safe to repeat. */
const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const MAX_RETRY_DELAY_MS = 30_000;

export async function onseasonFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { context, ...init } = options;
    if (!context) {
        throw new TypeError('onseasonFetch needs a context: call the API through new OnSeason()');
    }
    // Each method encodes its IDs; this also stops any path that would leave its route.
    if (path.split('?')[0]!.split('/').some((part) => DOT_SEGMENT.test(part))) {
        throw new RequestValidationError(`Refused a path that leaves its route: ${path}`, [
            { path: [], message: 'A path part is . or ..' },
        ]);
    }
    const url = `${context.baseUrl}${path}`;
    const headers = new Headers(init.headers);
    headers.set('x-calry-api-key', context.apiKey);
    headers.set('accept', 'application/json');
    headers.set('user-agent', `onseason-distribution-api-sdk/${VERSION}`);

    for (let attempt = 0; ; attempt++) {
        const timeout = AbortSignal.timeout(context.timeoutMs);
        const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
        let response: Response | undefined;
        let data: unknown;
        try {
            response = await context.fetch(url, { ...init, headers, signal });
            if (
                context.idempotent &&
                RETRY_STATUSES.has(response.status) &&
                attempt < context.maxRetries
            ) {
                // Drop the body without waiting: a cancel can wait on other readers of the stream.
                response.body?.cancel().catch(() => undefined);
                await sleep(retryAfter(response) ?? backoff(attempt), init.signal);
                continue;
            }
            // Inside the try: the timeout covers reading the answer, and an
            // answer cut off midway fails like a dropped connection.
            data = await readBody(response);
        } catch (error) {
            // The caller's own abort is not ours to retry.
            if (init.signal?.aborted) throw error;
            if (context.idempotent && attempt < context.maxRetries) {
                await sleep(backoff(attempt), init.signal);
                continue;
            }
            const message = timeout.aborted
                ? `No answer from ${url} within ${context.timeoutMs} ms`
                : response
                  ? `The answer from ${url} was cut off`
                  : `Could not reach ${url}`;
            throw new ConnectionError(message, { cause: error });
        }
        return { data, status: response.status, headers: response.headers } as T;
    }
}

async function readBody(response: Response): Promise<unknown> {
    if ([204, 205, 304].includes(response.status)) return undefined;
    const text = await response.text();
    if (!text) return undefined;
    const type = response.headers.get('content-type') ?? '';
    if (type.includes('json')) {
        try {
            return JSON.parse(text);
        } catch {
            return text;
        }
    }
    return text;
}

/** 0.5 s, 1 s, 2 s, ... with jitter, at most 8 s. */
function backoff(attempt: number): number {
    const base = Math.min(500 * 2 ** attempt, 8_000);
    return base / 2 + Math.random() * (base / 2);
}

/** What the API's Retry-After asks for, in ms, when it sends one. */
function retryAfter(response: Response): number | undefined {
    const value = response.headers.get('retry-after');
    if (!value) return undefined;
    const seconds = Number(value);
    const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
    return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, MAX_RETRY_DELAY_MS) : undefined;
}

/** Waits, or stops at once with the abort's reason when the caller cancels. */
function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        const onAbort = () => {
            clearTimeout(timer);
            reject(signal?.reason);
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}
