import { OnSeason, type OnSeasonOptions } from '../src';

export interface RecordedCall {
    url: string;
    init: RequestInit & { headers: Headers };
}

type Answer = Response | Error | ((call: RecordedCall) => Response | Promise<Response>);

/** A fetch that answers from a list, one answer per call, and records each call. */
export function fakeFetch(...answers: Answer[]) {
    const calls: RecordedCall[] = [];
    const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const call = { url: String(input), init: { ...init, headers: new Headers(init?.headers) } };
        calls.push(call);
        const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
        if (answer === undefined) throw new Error('fakeFetch has no answer');
        if (answer instanceof Error) throw answer;
        return typeof answer === 'function' ? answer(call) : answer.clone();
    };
    return { fetch: fetch as typeof globalThis.fetch, calls };
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers },
    });
}

/** The API's error body. */
export function apiError(
    status: number,
    message: string,
    extra: Record<string, unknown> = {},
    headers: Record<string, string> = {},
) {
    return json(
        status,
        { message, details: [], timestamp: '2026-12-02T12:00:00.000Z', path: '/api/v1/x', ...extra },
        headers,
    );
}

export function client(fetch: typeof globalThis.fetch, options: Partial<OnSeasonOptions> = {}) {
    return new OnSeason({ apiKey: 'test-key', baseUrl: 'https://api.example.com', fetch, ...options });
}

/** A page of a paged list, the way the API answers it. */
export function page<T>(data: T[], current: number, totalPages: number, limit = data.length || 1) {
    return {
        data,
        meta: {
            total: totalPages * limit,
            limit,
            totalPages,
            current,
            ...(current > 1 && { previous: current - 1 }),
            ...(current < totalPages && { next: current + 1 }),
        },
    };
}
