'use server';

import { OnSeasonError } from '@onseason/distribution-api-sdk';
import { revalidatePath } from 'next/cache';

import { refreshOrder } from '@/lib/bookings';
import { onseason } from '@/lib/onseason';
import { getOrder, type OrderStatus, updateOrder } from '@/lib/store';

/** Where the order is now, read from OnSeason: the page polls this while a paid booking is being confirmed. */
export async function bookingStatus(orderId: string): Promise<OrderStatus | undefined> {
    return (await refreshOrder(orderId))?.status;
}

/**
 * The guest cancels a booked stay. The terms it was booked under decide the refund.
 *
 * CHECK THE GUEST IS SIGNED IN AND THE ORDER IS THEIRS before you ship this.
 * A server action is a public endpoint: as it stands, anyone who has an order
 * ID can cancel that booking.
 */
export async function cancelBooking(orderId: string): Promise<{ error?: string }> {
    const order = getOrder(orderId);
    if (order?.status !== 'booked') return { error: 'This booking can’t be cancelled.' };
    try {
        for (const reservation of order.reservations) {
            await onseason().reservations.cancel(reservation.id, { reason: 'Cancelled by the guest' });
        }
        updateOrder(order.id, { status: 'cancelled' });
    } catch (error) {
        if (error instanceof OnSeasonError) return { error: 'That didn’t go through. Try again in a moment.' };
        throw error;
    }
    revalidatePath(`/booking/${orderId}`);
    return {};
}
