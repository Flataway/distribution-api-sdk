/** Formatting shared by the pages: prices, dates, nights. Safe for server and browser. */

export function money(amount: number, currency: string, decimals = false): string {
    return new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
        maximumFractionDigits: decimals ? 2 : 0,
        minimumFractionDigits: decimals ? 2 : 0,
    }).format(amount);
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
