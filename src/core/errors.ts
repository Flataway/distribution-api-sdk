import type { ErrorResponse } from '../generated/models';

/** Every error the SDK throws. `status` is the HTTP status, when the API answered. */
export class OnSeasonError extends Error {
    override readonly name: string = 'OnSeasonError';
    readonly status: number | undefined;
    /** A machine-readable reason, only for refusals you show your own copy for. New codes can appear. */
    readonly errorCode: string | undefined;
    /** The fields that failed validation; empty for any other error. */
    readonly details: ErrorResponse['details'];
    /** The body the API answered with, as sent. */
    readonly body: unknown;

    constructor(
        message: string,
        options: { status?: number; body?: unknown; cause?: unknown } = {},
    ) {
        super(message, { cause: options.cause });
        this.status = options.status;
        this.body = options.body;
        const answer = isErrorResponse(options.body) ? options.body : undefined;
        this.errorCode = answer?.errorCode;
        this.details = answer?.details ?? [];
    }
}

/** 400: the request didn't pass the API's validation. See `details`. */
export class BadRequestError extends OnSeasonError {
    override readonly name = 'BadRequestError';
}

/** 401: the API key is missing, wrong or expired. */
export class AuthenticationError extends OnSeasonError {
    override readonly name = 'AuthenticationError';
}

/** 403: the key may not do this, or the listing isn't one you can sell. */
export class PermissionError extends OnSeasonError {
    override readonly name = 'PermissionError';
}

/** 404: no such resource, or not one of yours. */
export class NotFoundError extends OnSeasonError {
    override readonly name = 'NotFoundError';
}

/** 409: the request clashes with the current state, e.g. the stay is no longer available. */
export class ConflictError extends OnSeasonError {
    override readonly name = 'ConflictError';
}

/** 429: too many requests. Retried for you on calls that are safe to repeat. */
export class RateLimitError extends OnSeasonError {
    override readonly name = 'RateLimitError';
}

/** 5xx: the API failed. A 500, 502, 503 or 504 is retried for you on calls that are safe to repeat. */
export class ServerError extends OnSeasonError {
    override readonly name = 'ServerError';
}

/** No answer: the network failed, or the call took longer than `timeoutMs`. */
export class ConnectionError extends OnSeasonError {
    override readonly name = 'ConnectionError';
}

/** The SDK refused to send a request that doesn't match the API's spec. Nothing was sent. */
export class RequestValidationError extends OnSeasonError {
    override readonly name = 'RequestValidationError';
    readonly issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>;

    constructor(message: string, issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) {
        super(message);
        this.issues = issues;
    }
}

/** A webhook delivery whose signature is missing, wrong or too old. */
export class WebhookVerificationError extends OnSeasonError {
    override readonly name = 'WebhookVerificationError';
}

function isErrorResponse(body: unknown): body is ErrorResponse {
    return typeof body === 'object' && body !== null && 'message' in body;
}

/** The error to throw for an answer with this status. */
export function errorFromAnswer(status: number, body: unknown): OnSeasonError {
    const message = isErrorResponse(body) && typeof body.message === 'string'
        ? body.message
        : `The API answered ${status}`;
    const options = { status, body };
    if (status === 400) return new BadRequestError(message, options);
    if (status === 401) return new AuthenticationError(message, options);
    if (status === 403) return new PermissionError(message, options);
    if (status === 404) return new NotFoundError(message, options);
    if (status === 409) return new ConflictError(message, options);
    if (status === 429) return new RateLimitError(message, options);
    if (status >= 500) return new ServerError(message, options);
    return new OnSeasonError(message, options);
}
