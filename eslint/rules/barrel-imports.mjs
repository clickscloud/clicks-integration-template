import path from 'node:path';

/**
 * Turns an import specifier into an absolute path, for relative specifiers
 * and the configured path aliases. Returns null for package imports.
 * @param {string} specifier The text inside the import's quotes.
 * @param {string} importerDir The directory of the importing file.
 * @param {string} rootDir The repo or package root the aliases are relative to.
 * @param {Record<string, string>} aliases Alias prefix to root-relative folder.
 * @returns {string | null}
 */
export function resolveSpecifier(specifier, importerDir, rootDir, aliases) {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    return path.resolve(importerDir, specifier);
  }
  const alias = Object.keys(aliases).find((prefix) => specifier.startsWith(prefix));
  if (alias === undefined) {
    return null;
  }
  return path.resolve(rootDir, aliases[alias], specifier.slice(alias.length));
}

/**
 * Finds the feature folder a path belongs to: the first folder below one of
 * the feature roots. Returns null when the path is outside every root.
 * @param {string} absolutePath The file or folder to place.
 * @param {string[]} absoluteRoots The feature roots as absolute paths.
 * @returns {string | null}
 */
export function featureFolderOf(absolutePath, absoluteRoots) {
  const root = absoluteRoots.find((candidate) => absolutePath.startsWith(`${candidate}${path.sep}`));
  if (root === undefined) {
    return null;
  }
  const [featureName] = path.relative(root, absolutePath).split(path.sep);
  return path.join(root, featureName);
}

/**
 * Removes a script extension and a trailing `/index`, so `feature/index.ts`
 * and `feature` compare equal.
 * @param {string} absolutePath The resolved import target.
 * @returns {string}
 */
function withoutIndex(absolutePath) {
  const withoutExtension = absolutePath.replace(/\.(?:[cm]?[jt]sx?|vue)$/, '');
  if (path.basename(withoutExtension) === 'index') {
    return path.dirname(withoutExtension);
  }
  return withoutExtension;
}

/**
 * Code outside a feature folder imports the feature through its barrel
 * (`index.ts`), never a file inside it.
 * @type {import('eslint').Rule.RuleModule}
 */
export const barrelImports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Import a feature through its index.ts barrel, not a file inside it.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          featureRoots: { type: 'array', items: { type: 'string' } },
          aliases: { type: 'object', additionalProperties: { type: 'string' } },
          rootDir: { type: 'string' },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      deepImport: 'Import "{{feature}}" through its barrel ({{barrel}}), not "{{specifier}}".',
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const rootDir = options.rootDir ?? context.cwd;
    const aliases = options.aliases ?? { '@/': 'src/' };
    const absoluteRoots = (options.featureRoots ?? []).map((root) => path.resolve(rootDir, root));
    const importerDir = path.dirname(context.filename);
    const importerFeature = featureFolderOf(context.filename, absoluteRoots);

    /**
     * Reports the import when it reaches into another feature's files.
     * @param {import('estree').Node | null | undefined} source The import's string literal.
     */
    function check(source) {
      if (!source || source.type !== 'Literal' || typeof source.value !== 'string') {
        return;
      }
      const target = resolveSpecifier(source.value, importerDir, rootDir, aliases);
      if (target === null) {
        return;
      }
      const targetFeature = featureFolderOf(target, absoluteRoots);
      if (targetFeature === null || targetFeature === importerFeature) {
        return;
      }
      if (withoutIndex(target) === targetFeature) {
        return;
      }
      context.report({
        node: source,
        messageId: 'deepImport',
        data: {
          feature: path.basename(targetFeature),
          barrel: path.relative(rootDir, path.join(targetFeature, 'index.ts')),
          specifier: source.value,
        },
      });
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
};
