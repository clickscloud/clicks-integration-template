import { Injectable } from '@nestjs/common';
import type { Plan } from '@clickscloud/integration-sdk';
import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';

/** Which of a plan's parameter schemas to apply. */
export type ParameterKind = 'create' | 'update' | 'binding';

/** Validates request parameters against the plan's JSON Schemas (draft-07, `x-clicks-*` annotations). */
@Injectable()
export class ParameterValidator {
  private readonly ajv = new Ajv({ allErrors: false, strict: true });

  private readonly compiled = new Map<string, ValidateFunction>();

  constructor() {
    this.ajv.addKeyword('x-clicks-autofill');
    addFormats(this.ajv);
  }

  /**
   * Validates parameters for one operation.
   * @param plan - The catalogue plan.
   * @param kind - Provision, update or binding.
   * @param parameters - The request's parameters.
   * @returns A message for the merchant, or `null` when valid.
   */
  validate(plan: Plan, kind: ParameterKind, parameters: unknown): string | null {
    const schema =
      kind === 'binding'
        ? plan.schemas?.service_binding?.create?.parameters
        : plan.schemas?.service_instance?.[kind]?.parameters;
    if (!schema) return null;
    const cacheKey = `${plan.id}/${kind}`;
    let validate = this.compiled.get(cacheKey);
    if (!validate) {
      validate = this.ajv.compile(schema);
      this.compiled.set(cacheKey, validate);
    }
    if (validate(parameters ?? {})) return null;
    const [issue] = validate.errors ?? [];
    if (issue?.keyword === 'additionalProperties')
      return `Unknown parameter "${String(issue.params.additionalProperty)}"`;
    const field = issue?.instancePath ? issue.instancePath.slice(1).replace(/\//g, '.') : 'parameters';
    return `${field} ${issue?.message ?? 'is invalid'}`;
  }
}
