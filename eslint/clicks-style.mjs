import { configs, plugins } from 'eslint-config-airbnb-extended';
import prettierConfig from 'eslint-config-prettier';
import checkFile from 'eslint-plugin-check-file';
import { barrelImports } from './rules/barrel-imports.mjs';
import { jsdocCommentsOnly } from './rules/jsdoc-comments-only.mjs';

/** The rules this config adds on top of Airbnb, as an ESLint plugin. */
const clicksPlugin = {
  meta: { name: 'clicks-style' },
  rules: {
    'barrel-imports': barrelImports,
    'jsdoc-comments-only': jsdocCommentsOnly,
  },
};

/** Airbnb's restricted syntax plus the Clicks additions. */
const RESTRICTED_SYNTAX = [
  {
    selector: 'ForInStatement',
    message: 'for..in walks the prototype chain. Use Object.keys/values/entries and an array method.',
  },
  {
    selector: 'ForOfStatement',
    message: 'Prefer array methods (map, filter, reduce, some, every, forEach) over for..of loops.',
  },
  {
    selector: 'LabeledStatement',
    message: 'Labels are a form of GOTO and make code hard to follow.',
  },
  {
    selector: 'WithStatement',
    message: '`with` is not allowed in strict mode.',
  },
  {
    selector: 'MemberExpression[computed=true] > ConditionalExpression.property',
    message: 'Do not pick a property name with a ternary. Use if/else or a small named helper.',
  },
  {
    selector: 'Property[computed=true] > ConditionalExpression.key',
    message: 'Do not pick a property name with a ternary. Use if/else or a small named helper.',
  },
];

/** Airbnb's own `max-len` options; eslint-config-airbnb-extended keeps only the length and tab width. */
const AIRBNB_MAX_LEN = {
  code: 100,
  tabWidth: 2,
  ignoreUrls: true,
  ignoreComments: false,
  ignoreRegExpLiterals: true,
  ignoreStrings: true,
  ignoreTemplateLiterals: true,
};

/** Folders that hold build output or generated code. */
const DEFAULT_IGNORES = ['**/node_modules/**', '**/dist/**', '**/coverage/**'];

/** Script sources the naming rules apply to. */
const SOURCE_FILES = ['**/*.{js,mjs,cjs,ts,mts,cts}'];

/** Lower-case words joined by hyphens; a leading digit is allowed. */
const KEBAB_FILE_NAME = '+([a-z0-9])*(-+([a-z0-9]))';

/** Folder names test runners expect. */
const TOOL_FOLDER_NAMES = ['__tests__', '__mocks__', '__snapshots__', '__fixtures__'];

/**
 * Builds the Clicks style for a Node.js TypeScript service: the Airbnb JavaScript style guide
 * (eslint-config-airbnb-extended) with its Node and TypeScript layers, type-aware rules,
 * barrel imports, JSDoc-only comments and kebab-case file names. Formatting is left to Prettier.
 * @param {object} options
 * @param {string} options.tsconfigRootDir Folder the TypeScript project service starts from.
 * @param {string[]} [options.featureRoots] Folders whose sub-folders are features exposed through an `index.ts` barrel.
 * @param {string[]} [options.ignores] Extra globs ESLint skips entirely.
 * @returns {import('eslint').Linter.Config[]}
 */
export function clicksStyle(options) {
  const rootDir = options.tsconfigRootDir;
  return [
    { name: 'clicks/ignores', ignores: [...DEFAULT_IGNORES, ...(options.ignores ?? [])] },
    plugins.stylistic,
    plugins.importX,
    plugins.typescriptEslint,
    ...configs.base.recommended,
    plugins.node,
    ...configs.node.recommended,
    ...configs.base.typescript,
    {
      name: 'clicks/typescript-project',
      files: ['**/*.{ts,mts,cts}'],
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: rootDir } },
    },
    {
      name: 'clicks/rules',
      files: SOURCE_FILES,
      plugins: { clicks: clicksPlugin, 'import-x': plugins.importX.plugins['import-x'] },
      rules: {
        'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX],
        'no-nested-ternary': 'error',
        '@stylistic/max-len': ['error', AIRBNB_MAX_LEN],
        'clicks/jsdoc-comments-only': 'error',
        'import-x/prefer-default-export': 'off',
        'import-x/no-cycle': ['error', { maxDepth: Infinity, ignoreExternal: true }],
        'clicks/barrel-imports': [
          'error',
          { featureRoots: options.featureRoots ?? [], aliases: { '@/': 'src/' }, rootDir },
        ],
      },
    },
    {
      name: 'clicks/typescript-checked',
      files: ['**/*.{ts,mts,cts}'],
      rules: { 'no-undef': 'off', 'import-x/no-unresolved': 'off' },
    },
    {
      name: 'clicks/naming',
      files: SOURCE_FILES,
      plugins: { 'check-file': checkFile },
      rules: {
        'check-file/filename-naming-convention': [
          'error',
          { '**/*.{js,mjs,cjs,ts,mts,cts}': KEBAB_FILE_NAME },
          { ignoreMiddleExtensions: true },
        ],
        'check-file/folder-naming-convention': [
          'error',
          { '**/': 'NEXT_JS_APP_ROUTER_CASE' },
          { ignoreWords: TOOL_FOLDER_NAMES },
        ],
      },
    },
    { name: 'clicks/prettier', ...prettierConfig },
  ];
}
