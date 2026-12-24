/** Throw from `Product.changePlan` to refuse a plan change; Clicks gets a 422 and nothing is applied. */
export class RefusedChangeError extends Error {
  override readonly name = 'RefusedChangeError';
}
