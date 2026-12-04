/**
 * What every resource method shares: the settings each call carries, turning
 * an answer into its data or an error, request checks, and paging.
 */
import type { z } from 'zod';

import type { PaginationMeta } from '../generated/models';
import { errorFromAnswer, OnSeasonError, RequestValidationError } from './errors';
import type { RequestContext, RequestOptions } from './request';

/** Options any single call can take. */
export interface CallOptions {
    /** Cancels the call. */
    signal?: AbortSignal;
    /** Overrides the client's timeout for this call. */
    timeoutMs?: number;
}

export class Core {
    constructor(
        private readonly context: RequestContext,
        private readonly validateRequests: boolean,
    ) {}

    /** The options a generated function takes. `idempotent`: safe to retry. */
    options(call: CallOptions | undefined, idempotent: boolean): RequestOptions {
        return {
            ...(call?.signal && { signal: call.signal }),
            context: {
                ...this.context,
                ...(call?.timeoutMs !== undefined && { timeoutMs: call.timeoutMs }),
                idempotent,
            },
        };
    }

    /** The data of a successful answer; an error for any other. */
    unwrap<T>(answer: { data: unknown; status: number }): T {
        if (answer.status >= 200 && answer.status < 300) {
            return answer.data as T;
        }
        throw errorFromAnswer(answer.status, answer.data);
    }

    /** Refuses a request body the spec says the API would reject. Nothing is sent. */
    check(schema: z.ZodType, value: unknown, what: string): void {
        if (!this.validateRequests) return;
        const result = schema.safeParse(value);
        if (!result.success) {
            const issues = result.error.issues.map(({ path, message }) => ({ path, message }));
            const first = issues[0];
            const where = first && first.path.length > 0 ? `${first.path.join('.')}: ` : '';
            throw new RequestValidationError(
                `Invalid ${what}: ${where}${first?.message ?? 'see issues'}`,
                issues,
            );
        }
    }
}

/**
 * An ID as one part of a URL path. A URL reads `/` as a new part and `..` as
 * the part above, so an ID such as `../reservation` would reach another route
 * with your key. Encoding keeps a `/` inside the ID; `.` and `..` (also when
 * encoded) are refused, since a URL moves up a level for them either way.
 */
export function segment(id: string, what: string): string {
    if (typeof id !== 'string' || id === '' || DOT_SEGMENT.test(id)) {
        throw new RequestValidationError(`Invalid ${what}: ${JSON.stringify(id)}`, [
            { path: [], message: `Not a ${what}` },
        ]);
    }
    return encodeURIComponent(id);
}

/** `.` or `..`, as is or percent-encoded: what a URL reads as this level or the one above. */
export const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;

/**
 * Every item of a paged list, page after page, until there is no next page.
 * `fetchPage` gets the page number to ask for.
 */
export async function* paginate<T>(
    fetchPage: (page: number) => Promise<{ items: T[]; meta: PaginationMeta }>,
    firstPage = 1,
): AsyncGenerator<T, void, undefined> {
    let page: number | undefined = firstPage;
    while (page !== undefined) {
        const { items, meta } = await fetchPage(page);
        yield* items;
        const next: number | undefined = meta.next;
        if (next !== undefined && next <= page) {
            throw new OnSeasonError(`Paging went back from page ${page} to ${next}`);
        }
        page = items.length > 0 ? next : undefined;
    }
}
