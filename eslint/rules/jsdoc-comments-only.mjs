/** Comments a compiler, bundler, test runner or linter reads. */
const TOOL_DIRECTIVE =
  /^(\/\s*<(reference|amd)|eslint[- ]|globals?\s|exported\s|@ts-(expect-error|ignore|nocheck|check)|prettier-ignore|biome-ignore|@vite-ignore|@(vitest|jest)-environment|(istanbul|c8|v8) ignore|[#@]__[A-Z_]+__|[#@] ?sourceMappingURL|[#@] ?sourceURL|webpack[A-Z]|turbopack[A-Z]|@jsx)/;

/** Licence and copyright headers that must travel with the code. */
const LICENCE_HEADER = /^!|@license|@preserve|@copyright|Copyright|SPDX-/i;

/** A TODO or FIXME that names the ticket tracking it, such as `OPS-12`. */
const TICKETED_TODO = /^\s*(TODO|FIXME)\b.*\b[A-Z][A-Z0-9]+-\d+\b/;

/** Directives that switch a check off and therefore have to say why. */
const DISABLE_WITHOUT_REASON = /^eslint-disable(?!.*\s--\s+\S)/s;
const EXPECT_ERROR_WITHOUT_REASON = /^@ts-(expect-error|ignore)\s*$/;

const WORD_CHARACTER = /[\w$]/;

/**
 * Names what is wrong with a comment, or nothing when it may stay.
 * @param {{ type: string, value: string }} comment The comment token.
 * @returns {'notJsdoc' | 'missingReason' | null}
 */
function problemWith(comment) {
  const text = comment.value.trim();
  if (comment.type === 'Shebang') {
    return null;
  }
  if (DISABLE_WITHOUT_REASON.test(text) || EXPECT_ERROR_WITHOUT_REASON.test(text)) {
    return 'missingReason';
  }
  const isJsdoc = comment.type === 'Block' && comment.value.startsWith('*');
  if (isJsdoc || TOOL_DIRECTIVE.test(text) || LICENCE_HEADER.test(comment.value) || TICKETED_TODO.test(comment.value)) {
    return null;
  }
  return 'notJsdoc';
}

/**
 * Widens a comment's range so that removing it leaves no blank line, no
 * trailing space and no empty JSX braces behind.
 * @param {import('eslint').SourceCode} sourceCode The file.
 * @param {[number, number]} range The comment's own range.
 * @returns {[number, number]} The range to delete.
 */
function removalRange(sourceCode, [start, end]) {
  const { text } = sourceCode;
  let from = start;
  let to = end;
  const node = sourceCode.getNodeByRangeIndex(start);
  if (node?.type === 'JSXEmptyExpression' && node.parent) {
    [from, to] = node.parent.range;
  } else if (node?.type === 'JSXExpressionContainer') {
    if (node.expression.type === 'JSXEmptyExpression') {
      [from, to] = node.range;
    }
  }
  const lineStart = text.lastIndexOf('\n', from - 1) + 1;
  const newline = text.indexOf('\n', to);
  const lineEnd = newline === -1 ? text.length : newline;
  const startsLine = text.slice(lineStart, from).trim() === '';
  const endsLine = text.slice(to, lineEnd).trim() === '';
  if (startsLine && endsLine) {
    return [lineStart, Math.min(lineEnd + 1, text.length)];
  }
  if (endsLine) {
    return [lineStart + text.slice(lineStart, from).trimEnd().length, to];
  }
  return [from, to + text.slice(to, lineEnd).match(/^[ \t]*/)[0].length];
}

/**
 * JSDoc is the only kind of comment in our code. Tool directives, licence
 * headers and TODOs that name a ticket stay; a directive that switches a
 * check off has to carry its reason.
 * @type {import('eslint').Rule.RuleModule}
 */
export const jsdocCommentsOnly = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Allow JSDoc and tool comments only.' },
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { fix: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    messages: {
      notJsdoc:
        'Only JSDoc comments are allowed. Say it in the code (a better name or a small helper) or in the JSDoc of the declaration.',
      missingReason: 'Say why this check is off: "eslint-disable… -- reason" or "@ts-expect-error reason".',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const [{ fix: removes = false } = {}] = context.options;

    /**
     * Builds the fix that deletes a script comment, when fixing is on.
     * @param {{ range: [number, number] }} comment The comment token.
     * @returns {import('eslint').Rule.ReportFixer | null}
     */
    function removal(comment) {
      if (!removes) {
        return null;
      }
      return (fixer) => {
        const range = removalRange(sourceCode, comment.range);
        const [from, to] = range;
        const before = sourceCode.text.charAt(from - 1);
        const after = sourceCode.text.charAt(to);
        if (WORD_CHARACTER.test(before) && WORD_CHARACTER.test(after)) {
          return fixer.replaceTextRange(range, ' ');
        }
        return fixer.removeRange(range);
      };
    }

    return {
      Program(program) {
        sourceCode.getAllComments().forEach((comment) => {
          const messageId = problemWith(comment);
          if (!messageId) {
            return;
          }
          let fix = null;
          if (messageId === 'notJsdoc') {
            fix = removal(comment);
          }
          context.report({ loc: comment.loc, messageId, fix });
        });
        program.templateBody?.comments
          .filter((comment) => comment.type === 'HTMLComment')
          .forEach((comment) => {
            context.report({ loc: comment.loc, messageId: 'notJsdoc' });
          });
      },
    };
  },
};
