/** Formatting shared by the pages: prices, dates, nights. Safe for server and browser. */

/** An amount in major units. `decimals`: as many as the currency has (2 for EUR, none for JPY); otherwise whole units. */
export function money(amount: number, currency: string, decimals = false): string {
    return new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
        ...(!decimals && { maximumFractionDigits: 0, minimumFractionDigits: 0 }),
    }).format(amount);
}

/** A `Cents` amount (minor units) in major units, by the currency's own decimal places: 48600 EUR is 486, 48600 JPY is 48600. */
export function fromCents(cents: number, currency: string): number {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
    return cents / 10 ** digits;
}

/** 2027-04-01 → Thu 1 Apr (2027). The API's dates are plain dates: no time zone to shift them. */
export function shortDate(date: string, withYear = false): string {
    const [year, month, day] = date.split('-').map(Number);
    return new Intl.DateTimeFormat('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        ...(withYear && { year: 'numeric' }),
        timeZone: 'UTC',
    })
        .format(new Date(Date.UTC(year!, month! - 1, day!)))
        .replace(',', '');
}

export function nights(checkInDate: string, checkOutDate: string): number {
    return Math.round((Date.parse(checkOutDate) - Date.parse(checkInDate)) / 86_400_000);
}

/** 15:00:00 → 15:00 */
export function clock(time: string | undefined): string | undefined {
    return time ? time.slice(0, 5) : undefined;
}

export function plural(count: number, one: string, many = `${one}s`): string {
    return `${count} ${count === 1 ? one : many}`;
}
