import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../catalog';
import { ParameterValidator } from './parameter-validator';

const [plan] = buildCatalog('https://app.example.com', 'example-app').services[0]?.plans ?? [];

describe('ParameterValidator', () => {
  const validator = new ParameterValidator();

  it('accepts valid parameters and plans without schemas', () => {
    if (!plan) throw new Error('no plan');
    expect(validator.validate(plan, 'create', { workspace_name: 'Shop' })).toBeNull();
    expect(validator.validate({ ...plan, schemas: {} }, 'create', { anything: 1 })).toBeNull();
  });

  it('names the problem', () => {
    if (!plan) throw new Error('no plan');
    expect(validator.validate(plan, 'create', { other: 1 })).toBe('Unknown parameter "other"');
    expect(validator.validate(plan, 'create', { workspace_name: '' })).toBe(
      'workspace_name must NOT have fewer than 1 characters',
    );
    expect(validator.validate(plan, 'binding', {})).toBe("parameters must have required property 'app'");
  });
});
