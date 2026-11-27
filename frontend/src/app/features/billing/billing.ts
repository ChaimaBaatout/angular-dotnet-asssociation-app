import { PaymentStatus } from '../../core/models';

/** Today in the browser's time zone, as the API's yyyy-mm-dd date. */
export function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** The status chip colour for a payment status. */
export function paymentClass(status: PaymentStatus): string {
  return status === 'Paid' ? 'active' : status === 'PartiallyPaid' ? 'low' : 'warn';
}
