import { Ajv } from 'ajv';
import addFormats from 'ajv-formats';

/** Ajv set up for catalogue schemas (draft-07, `x-clicks-*` annotations). */
export function createAjv(): Ajv {
  const ajv = new Ajv({ allErrors: false, strict: true });
  ajv.addKeyword('x-clicks-autofill');
  addFormats(ajv);
  return ajv;
}
