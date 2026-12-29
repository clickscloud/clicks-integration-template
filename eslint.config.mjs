import jsdoc from 'eslint-plugin-jsdoc';
import tseslint from 'typescript-eslint';
import { clicksStyle } from './eslint/clicks-style.mjs';

const strictTypeRules = Object.assign({}, ...tseslint.configs.strictTypeChecked.map((config) => config.rules));
const stylisticTypeRules = Object.assign({}, ...tseslint.configs.stylisticTypeChecked.map((config) => config.rules));

export default [
  ...clicksStyle({
    tsconfigRootDir: import.meta.dirname,
    featureRoots: ['src'],
    ignores: ['.github/conventions/**'],
  }),
  {
    rules: {
      'n/no-unsupported-features/node-builtins': ['error', { ignores: ['crypto', 'import.meta.dirname'] }],
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      ...strictTypeRules,
      ...stylisticTypeRules,
      'import-x/extensions': 'off',
      'import-x/no-useless-path-segments': ['error', { noUselessIndex: false }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'off',
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'id-length': ['error', { min: 2, exceptions: ['_', 'i', 'x', 'z'], properties: 'never' }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@clickscloud/*/src/*', '@clickscloud/*/dist/*'],
              message: 'Import from the package entry points.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.test-d.ts'],
    plugins: { jsdoc },
    rules: {
      'jsdoc/require-jsdoc': [
        'error',
        {
          publicOnly: true,
          require: { FunctionDeclaration: true, ClassDeclaration: true, MethodDefinition: true },
          contexts: [
            'TSInterfaceDeclaration',
            'TSTypeAliasDeclaration',
            'TSPropertySignature',
            'TSMethodSignature',
            'ExportNamedDeclaration > VariableDeclaration',
          ],
          checkConstructors: false,
        },
      ],
      'jsdoc/check-param-names': 'error',
      'jsdoc/require-param': ['error', { checkDestructured: false }],
      'jsdoc/require-returns': ['error', { publicOnly: true, checkGetters: false }],
      'jsdoc/convert-to-jsdoc-comments': ['error', { enforceJsdocLineStyle: 'single' }],
      'no-inline-comments': 'error',
    },
  },
  {
    files: ['**/*.test.ts', '**/*.test-d.ts'],
    rules: {
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-extraneous-class': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
    },
  },
  {
    files: ['test/**/*.ts'],
    rules: { 'clicks/barrel-imports': 'off' },
  },
  {
    files: ['**/*.controller.ts', 'src/store/memory-store.ts'],
    rules: { 'class-methods-use-this': 'off' },
  },
  {
    files: ['src/**/*.module.ts'],
    rules: { '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }] },
  },
  {
    files: ['eslint.config.mjs', 'eslint/**/*.mjs'],
    rules: {
      'import-x/extensions': ['error', 'ignorePackages'],
      'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
    },
  },
];
