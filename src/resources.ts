/**
 * The SDK's methods, one class per area, over the generated functions. Each
 * method calls exactly one route: see the route in its comment.
 *
 * Only these classes call src/generated. Partners never import from it, so a
 * change of generator stays inside this file.
 */
import {
    createApiKey,
    deleteApiKey,
    listApiKeys,
} from './generated/endpoints/api-key/api-key';
import {
    getAvailableUnits,
    getListingAvailability,
} from './generated/endpoints/availability/availability';
import {
    abandonCheckout,
    createCheckout,
    getCheckoutStatus,
} from './generated/endpoints/checkout/checkout';
import {
    getListing,
    listListingLocations,
    listListings,
    listListingUnits,
} from './generated/endpoints/listing/listing';
import {
    createOutgoingWebhookApp,
    deleteOutgoingWebhookApp,
    getOutgoingWebhookApp,
    rotateOutgoingWebhookSecret,
    sendOutgoingWebhookTest,
    updateOutgoingWebhookApp,
} from './generated/endpoints/outgoing-webhooks/outgoing-webhooks';
import {
    getPartner,
    getPartnerLedger,
    getPartnerSetup,
    updatePartner,
} from './generated/endpoints/partner/partner';
import { createQuote } from './generated/endpoints/quote/quote';
import {
    cancelReservation,
    createReservation,
    getReservation,
    listReservations,
} from './generated/endpoints/reservation/reservation';
import { listListingReviews } from './generated/endpoints/reviews/reviews';
import { searchListings, searchListingsByIds } from './generated/endpoints/search/search';
import type * as Api from './generated/models';
import { CreateApiKeyBody } from './generated/zod/api-key/api-key.zod';
import { AbandonCheckoutBody, CreateCheckoutBody } from './generated/zod/checkout/checkout.zod';
import {
    CreateOutgoingWebhookAppBody,
    UpdateOutgoingWebhookAppBody,
} from './generated/zod/outgoing-webhooks/outgoing-webhooks.zod';
import { UpdatePartnerBody } from './generated/zod/partner/partner.zod';
import { CreateQuoteBody } from './generated/zod/quote/quote.zod';
import { CreateReservationBody } from './generated/zod/reservation/reservation.zod';
import { SearchListingsByIdsBody } from './generated/zod/search/search.zod';
import { type CallOptions, type Core, paginate, segment } from './core/call';
import { NotFoundError } from './core/errors';

/** The listings you can sell. */
export class Listings {
    constructor(private readonly core: Core) {}

    /** One page of your listings. GET /api/v1/listing */
    async list(
        params?: Api.ListListingsParams,
        options?: CallOptions,
    ): Promise<Api.PaginatedListingResponse> {
        return this.core.unwrap(await listListings(params, this.core.options(options, true)));
    }

    /**
     * Every listing, page after page: `for await (const listing of client.listings.iterate())`.
     * Sorted by name unless you pass `sort`: the API's default order puts a
     * listing updated during the walk first, which would skip or repeat one.
     */
    iterate(
        params?: Api.ListListingsParams,
        options?: CallOptions,
    ): AsyncGenerator<Api.ListingResponse, void, undefined> {
        return paginate(async (page) => {
            const { data, meta } = await this.list({ sort: 'name', ...params, page }, options);
            return { items: data, meta };
        }, params?.page);
    }

    /** One listing. GET /api/v1/listing/{id} */
    async get(
        id: string,
        params?: Api.GetListingParams,
        options?: CallOptions,
    ): Promise<Api.ListingResponse> {
        return this.core.unwrap(await getListing(segment(id, 'listing ID'), params, this.core.options(options, true)));
    }

    /** A multi-unit listing's units. GET /api/v1/listing/{id}/units */
    async units(
        id: string,
        params?: Api.ListListingUnitsParams,
        options?: CallOptions,
    ): Promise<Api.UnitResponse[]> {
        return this.core.unwrap(
            await listListingUnits(segment(id, 'listing ID'), params, this.core.options(options, true)),
        );
    }

    /** The places your listings are in. GET /api/v1/listing/locations */
    async locations(
        params?: Api.ListListingLocationsParams,
        options?: CallOptions,
    ): Promise<Api.SearchLocationResponse[]> {
        return this.core.unwrap(
            await listListingLocations(params, this.core.options(options, true)),
        );
    }
}

/** Day by day availability and prices. */
export class Availability {
    constructor(private readonly core: Core) {}

    /** One page of a listing's calendar. GET /api/v1/availability/{listingID} */
    async get(
        listingID: string,
        params?: Api.GetListingAvailabilityParams,
        options?: CallOptions,
    ): Promise<Api.PaginatedAvailabilityResponse> {
        return this.core.unwrap(
            await getListingAvailability(segment(listingID, 'listing ID'), params, this.core.options(options, true)),
        );
    }

    /** Every day of a listing's calendar, page after page. */
    iterate(
        listingID: string,
        params?: Api.GetListingAvailabilityParams,
        options?: CallOptions,
    ): AsyncGenerator<Api.AvailabilityResponse, void, undefined> {
        return paginate(async (page) => {
            const { data, meta } = await this.get(listingID, { ...params, page }, options);
            return { items: data, meta };
        }, params?.page);
    }

    /** The units of a multi-unit listing free for a stay. GET /api/v1/availability/{listingID}/available-units */
    async units(
        listingID: string,
        params: Api.GetAvailableUnitsParams,
        options?: CallOptions,
    ): Promise<Api.AvailableUnitsResponse> {
        return this.core.unwrap(
            await getAvailableUnits(segment(listingID, 'listing ID'), params, this.core.options(options, true)),
        );
    }
}

/** Search across the listings you can sell. */
export class Search {
    constructor(private readonly core: Core) {}

    /** One page of results. GET /api/v1/search */
    async query(
        params?: Api.SearchListingsParams,
        options?: CallOptions,
    ): Promise<Api.SearchResponse> {
        return this.core.unwrap(await searchListings(params, this.core.options(options, true)));
    }

    /** Every result, page after page. */
    iterate(
        params?: Api.SearchListingsParams,
        options?: CallOptions,
    ): AsyncGenerator<Api.ListingSearchResult, void, undefined> {
        return paginate(async (page) => {
            const { listings, meta } = await this.query({ ...params, page }, options);
            return { items: listings, meta };
        }, params?.page);
    }

    /** Search within listings you name. POST /api/v1/search/ids (reads only, so safe to retry) */
    async byIds(body: Api.SearchByIdsBody, options?: CallOptions): Promise<Api.SearchResponse> {
        this.core.check(SearchListingsByIdsBody, body, 'search');
        return this.core.unwrap(await searchListingsByIds(body, this.core.options(options, true)));
    }
}

/** The price of a stay, and the token that books it. */
export class Quotes {
    constructor(private readonly core: Core) {}

    /** Prices a stay. Book it with the quote's `quoteToken`. POST /api/v1/quote */
    async create(
        body: Api.CreateQuoteInput,
        params?: Api.CreateQuoteParams,
        options?: CallOptions,
    ): Promise<Api.CreateQuoteResponse> {
        this.core.check(CreateQuoteBody, body, 'quote request');
        return this.core.unwrap(await createQuote(body, params, this.core.options(options, false)));
    }
}

/**
 * Checkout: how a guest pays OnSeason for a stay (payment method LINK). Send
 * the guest to `payment.url`; the booking is made when they pay.
 */
export class Checkouts {
    constructor(private readonly core: Core) {}

    /**
     * Starts a checkout for a quote. Sending the same `reference`, or the same
     * quote and guest, again returns the checkout you already have while it is
     * open or booked, so this is retried like a read. POST /api/v1/checkout
     */
    async create(
        body: Api.CreateCheckoutInput,
        options?: CallOptions,
    ): Promise<Api.CheckoutResponse> {
        this.core.check(CreateCheckoutBody, body, 'checkout');
        return this.core.unwrap(await createCheckout(body, this.core.options(options, true)));
    }

    /** Where a checkout stands. GET /api/v1/checkout/{id} */
    async get(id: string, options?: CallOptions): Promise<Api.CheckoutStatusResponse> {
        return this.core.unwrap(await getCheckoutStatus(segment(id, 'checkout ID'), this.core.options(options, true)));
    }

    /** Gives up a checkout the guest hasn't paid. POST /api/v1/checkout/{id}/abandon */
    async abandon(
        id: string,
        body: Api.AbandonCheckoutInput = {},
        options?: CallOptions,
    ): Promise<Api.CheckoutStatusResponse> {
        this.core.check(AbandonCheckoutBody, body, 'abandon request');
        return this.core.unwrap(await abandonCheckout(segment(id, 'checkout ID'), body, this.core.options(options, false)));
    }
}

/** Your bookings. */
export class Reservations {
    constructor(private readonly core: Core) {}

    /**
     * Books a stay directly. Only for partners that collect the money
     * themselves (payment method EXTERNAL); others book through
     * `client.checkouts`. Not retried: check `list()` before sending again.
     * POST /api/v1/reservation
     */
    async create(
        body: Api.CreateReservationRequest,
        params?: Api.CreateReservationParams,
        options?: CallOptions,
    ): Promise<Api.CreateReservationResponse> {
        this.core.check(CreateReservationBody, body, 'reservation');
        return this.core.unwrap(
            await createReservation(body, params, this.core.options(options, false)),
        );
    }

    /** One page of your bookings, newest first. GET /api/v1/reservation */
    async list(
        params?: Api.ListReservationsParams,
        options?: CallOptions,
    ): Promise<Api.PaginatedReservationResponse> {
        return this.core.unwrap(await listReservations(params, this.core.options(options, true)));
    }

    /** Every booking, page after page, newest first. */
    iterate(
        params?: Api.ListReservationsParams,
        options?: CallOptions,
    ): AsyncGenerator<Api.CreateReservationResponse, void, undefined> {
        return paginate(async (page) => {
            const { data, meta } = await this.list({ ...params, page }, options);
            return { items: data, meta };
        }, params?.page);
    }

    /** One booking. GET /api/v1/reservation/{id} */
    async get(
        id: string,
        params?: Api.GetReservationParams,
        options?: CallOptions,
    ): Promise<Api.CreateReservationResponse> {
        return this.core.unwrap(await getReservation(segment(id, 'reservation ID'), params, this.core.options(options, true)));
    }

    /**
     * Cancels a booking. Cancelling it again answers the same cancellation and
     * refund, so this is retried like a read. DELETE /api/v1/reservation/{id}
     */
    async cancel(
        id: string,
        params?: Api.CancelReservationParams,
        options?: CallOptions,
    ): Promise<Api.CancelReservationResponse> {
        return this.core.unwrap(
            await cancelReservation(segment(id, 'reservation ID'), params, this.core.options(options, true)),
        );
    }
}

/** Guests' reviews of a listing. */
export class Reviews {
    constructor(private readonly core: Core) {}

    /** One page of a listing's reviews. GET /api/v1/reviews/listing/{listingId} */
    async list(
        listingId: string,
        params?: Api.ListListingReviewsParams,
        options?: CallOptions,
    ): Promise<Api.GetReviewsByListingResponse> {
        return this.core.unwrap(
            await listListingReviews(segment(listingId, 'listing ID'), params, this.core.options(options, true)),
        );
    }

    /** Every review of a listing, page after page. */
    iterate(
        listingId: string,
        params?: Api.ListListingReviewsParams,
        options?: CallOptions,
    ): AsyncGenerator<Api.ReviewResponse, void, undefined> {
        return paginate(async (page) => {
            const { data, meta } = await this.list(listingId, { ...params, page }, options);
            return { items: data, meta };
        }, params?.page);
    }
}

/** Your own settings as a distribution partner. */
export class Partner {
    constructor(private readonly core: Core) {}

    /** Your payment method, your commission and the most you may set. GET /api/v1/channels */
    async get(options?: CallOptions): Promise<Api.PartnerResponse> {
        const [partner] = this.core.unwrap<Api.PartnerResponse[]>(
            await getPartner(this.core.options(options, true)),
        );
        if (!partner) {
            throw new NotFoundError('The API answered no partner settings for this key');
        }
        return partner;
    }

    /** Sets your commission. PUT /api/v1/channels */
    async update(body: Api.UpdatePartnerInput, options?: CallOptions): Promise<Api.PartnerResponse> {
        this.core.check(UpdatePartnerBody, body, 'partner update');
        return this.core.unwrap(await updatePartner(body, this.core.options(options, true)));
    }

    /** Whether you're ready to go live: key, webhook, listings, payment method. GET /api/v1/channels/setup */
    async setup(options?: CallOptions): Promise<Api.PartnerSetupResponse> {
        return this.core.unwrap(await getPartnerSetup(this.core.options(options, true)));
    }

    /** One page of your commission ledger, with what you're owed. GET /api/v1/channels/ledger */
    async ledger(
        params?: Api.GetPartnerLedgerParams,
        options?: CallOptions,
    ): Promise<Api.PartnerLedgerPage> {
        return this.core.unwrap(await getPartnerLedger(params, this.core.options(options, true)));
    }
}

/** Your webhook: where OnSeason sends your events. Check deliveries with `verifyWebhook`. */
export class Webhooks {
    constructor(private readonly core: Core) {}

    /** Your webhook app. GET /api/v1/outgoing-webhooks */
    async get(options?: CallOptions): Promise<Api.OutgoingWebhookAppResponse> {
        return this.core.unwrap(await getOutgoingWebhookApp(this.core.options(options, true)));
    }

    /** Creates your webhook app. The answer shows the signing secret once: store it. POST /api/v1/outgoing-webhooks */
    async create(
        body: Api.CreateOutgoingWebhookAppDto,
        options?: CallOptions,
    ): Promise<Api.OutgoingWebhookAppResponse> {
        this.core.check(CreateOutgoingWebhookAppBody, body, 'webhook app');
        return this.core.unwrap(
            await createOutgoingWebhookApp(body, this.core.options(options, false)),
        );
    }

    /** Changes its URL or events. PATCH /api/v1/outgoing-webhooks */
    async update(
        body: Api.UpdateOutgoingWebhookAppDto,
        options?: CallOptions,
    ): Promise<Api.OutgoingWebhookAppResponse> {
        this.core.check(UpdateOutgoingWebhookAppBody, body, 'webhook app update');
        return this.core.unwrap(
            await updateOutgoingWebhookApp(body, this.core.options(options, true)),
        );
    }

    /** Deletes it; events not delivered yet are dropped. DELETE /api/v1/outgoing-webhooks */
    async delete(options?: CallOptions): Promise<void> {
        this.core.unwrap(await deleteOutgoingWebhookApp(this.core.options(options, false)));
    }

    /**
     * A new signing secret. New deliveries are signed with it at once; retries
     * of deliveries sent before, for up to about a day, keep the old signature,
     * so pass both secrets to `verifyWebhook` until then.
     * POST /api/v1/outgoing-webhooks/secret
     */
    async rotateSecret(options?: CallOptions): Promise<Api.OutgoingWebhookSecretResponse> {
        return this.core.unwrap(await rotateOutgoingWebhookSecret(this.core.options(options, false)));
    }

    /** Sends a signed channel.test event to your URL. POST /api/v1/outgoing-webhooks/test */
    async sendTest(options?: CallOptions): Promise<Api.OutgoingWebhookTestResponse> {
        return this.core.unwrap(await sendOutgoingWebhookTest(this.core.options(options, false)));
    }
}

/** Your API keys. */
export class ApiKeys {
    constructor(private readonly core: Core) {}

    /** A new key for you. The answer shows its secret once. POST /api/v1/api-key */
    async create(
        body: Api.CreateApiKeyInput,
        options?: CallOptions,
    ): Promise<Api.CreateApiKeyResponse> {
        this.core.check(CreateApiKeyBody, body, 'API key');
        return this.core.unwrap(await createApiKey(body, this.core.options(options, false)));
    }

    /** Your keys, without their secrets. GET /api/v1/api-key */
    async list(options?: CallOptions): Promise<Api.ApiKeySummary[]> {
        return this.core.unwrap(await listApiKeys(this.core.options(options, true)));
    }

    /** Deletes a key. A key can't delete itself. DELETE /api/v1/api-key/{id} */
    async delete(id: string, options?: CallOptions): Promise<void> {
        this.core.unwrap(await deleteApiKey(segment(id, 'API key ID'), this.core.options(options, false)));
    }
}
