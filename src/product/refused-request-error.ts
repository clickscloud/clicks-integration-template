/** Throw from `Product.createTenant` to refuse a request; the merchant sees the message (400). */
export class RefusedRequestError extends Error {
  override readonly name = 'RefusedRequestError';
}
