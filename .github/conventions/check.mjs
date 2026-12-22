/**
 * Pull request convention check, identical in every repository.
 *
 * Title and description rules always fail the run. Commit and code rules fail it
 * too, except on promotion or production pull requests, or where the repository
 * variable CONVENTIONS_STRICT is "false" (forks that take upstream code).
 * Code rules only report lines the pull request adds.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const TITLE_LIMIT = 60;
const BODY_LINE_LIMIT = 2;
const PAGE_SIZE = 100;
const ESLINT_PACKAGES = ['eslint@9.39.1', 'typescript-eslint@8.46.4'];
const RUFF_VERSION = '0.14.5';
const LONG_LIVED_BRANCHES = ['main', 'master', 'development', 'production'];
const ATTRIBUTION = /generated with \[?claude|co-authored-by:|claude\.ai\/code/i;
const SCRIPT_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const GENERATED_PATH = /(^|\/)(node_modules|dist|generated|__generated__|vendor|public|\.next)\/|\.min\.js$|\.d\.ts$/;
const CONSOLE_ALLOWED_PATH = /(^|\/)(scripts|bin|build|tools|e2e|tests?|__tests__|seeds?|\.github)\/|(^|\/)seed[^/]*$|\.(config|spec|test|e2e-spec)\.[a-z]+$/;
const TOOL_DIRECTIVE =
    /^(\/\s*<(reference|amd)|eslint[- ]|globals? |@ts-(expect-error|ignore|nocheck|check)|prettier-ignore|biome-ignore|@vite-ignore|@(vitest|jest)-environment|(istanbul|c8|v8) ignore|[#@]__PURE__|[#@] ?sourceMappingURL|webpack[A-Z]|@jsx)/;

const repository = process.env.GITHUB_REPOSITORY;
const pullRequestNumber = process.env.PR_NUMBER;
let failureCount = 0;

/** Emits a workflow annotation and counts it when it is an error. */
function report(level, message, file, line) {
    const location = file ? ` file=${file},line=${line}` : '';
    console.log(`::${level}${location}::${message.replace(/\r?\n/g, ' ')}`);
    if (level === 'error') failureCount += 1;
}

async function github(path) {
    const response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
        headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
    });
    if (!response.ok) throw new Error(`GitHub API ${response.status} for ${path}`);
    return response.json();
}

async function githubList(path) {
    const items = [];
    for (let page = 1; ; page += 1) {
        const batch = await github(`${path}?per_page=${PAGE_SIZE}&page=${page}`);
        items.push(...batch);
        if (batch.length < PAGE_SIZE) return items;
    }
}

function checkDescription(pullRequest) {
    const titleLength = [...pullRequest.title].length;
    if (titleLength > TITLE_LIMIT) report('error', `PR title is ${titleLength} characters; the limit is ${TITLE_LIMIT}.`);
    const body = pullRequest.body ?? '';
    const bodyLines = body.split('\n').filter((text) => text.trim()).length;
    if (bodyLines > BODY_LINE_LIMIT) report('error', `PR description is ${bodyLines} lines; keep it empty or at most ${BODY_LINE_LIMIT}.`);
    if (ATTRIBUTION.test(body)) report('error', 'PR description carries a tool attribution or co-author line.');
}

async function checkCommits(level) {
    for (const { sha, commit, parents } of await githubList(`pulls/${pullRequestNumber}/commits`)) {
        if (parents.length > 1) continue;
        const [title] = commit.message.split('\n');
        const shortSha = sha.slice(0, 7);
        if ([...title].length > TITLE_LIMIT) report(level, `Commit ${shortSha} title is over ${TITLE_LIMIT} characters: ${title}`);
        if (ATTRIBUTION.test(commit.message)) report(level, `Commit ${shortSha} carries a tool attribution or co-author trailer.`);
    }
}

/** Line numbers each changed file gains, keyed by path. */
async function addedLinesByFile() {
    const files = new Map();
    for (const { filename, status, patch } of await githubList(`pulls/${pullRequestNumber}/files`)) {
        if (status === 'removed' || GENERATED_PATH.test(filename)) continue;
        const added = new Set();
        let lineNumber = 0;
        for (const text of patch?.split('\n') ?? []) {
            const hunk = text.match(/^@@ -\S+ \+(\d+)/);
            if (hunk) lineNumber = Number(hunk[1]);
            else if (text.startsWith('+')) added.add(lineNumber++);
            else if (text.startsWith(' ')) lineNumber += 1;
        }
        if (added.size) files.set(filename, added);
    }
    return files;
}

/** Copies each changed file, as the pull request head has it, into a scratch directory. */
function materialiseHead(headSha, paths) {
    const directory = join(process.env.RUNNER_TEMP ?? tmpdir(), 'conventions-head');
    rmSync(directory, { recursive: true, force: true });
    execFileSync('git', ['fetch', '--quiet', '--no-tags', '--depth=1', 'origin', headSha], { stdio: 'inherit' });
    const contents = new Map();
    for (const path of paths) {
        if (!SCRIPT_FILE.test(path) && !path.endsWith('.py')) continue;
        const content = execFileSync('git', ['show', `${headSha}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
        mkdirSync(dirname(join(directory, path)), { recursive: true });
        writeFileSync(join(directory, path), content);
        contents.set(path, content);
    }
    return { directory, contents };
}

const jsdocCommentsOnly = {
    create(context) {
        return {
            Program() {
                for (const comment of context.sourceCode.getAllComments()) {
                    const isJsdoc = comment.type === 'Block' && comment.value.startsWith('*');
                    if (isJsdoc || comment.type === 'Shebang' || TOOL_DIRECTIVE.test(comment.value.trim())) continue;
                    context.report({ loc: comment.loc, message: 'Only JSDoc comments are allowed.' });
                }
            },
        };
    },
};

function eslintConfig(typescript) {
    const skippedTests = [
        {
            selector: 'CallExpression > MemberExpression.callee[property.name="skip"][object.name=/^(it|test|describe|suite)$/]',
            message: 'Do not commit skipped tests.',
        },
        {
            selector: 'CallExpression > MemberExpression.callee[property.name="skip"][object.property.name="describe"]',
            message: 'Do not commit skipped tests.',
        },
        { selector: 'CallExpression[callee.name=/^(xit|xdescribe|xtest)$/]', message: 'Do not commit skipped tests.' },
    ];
    return [
        {
            files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
            languageOptions: { parser: typescript.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
            linterOptions: { reportUnusedDisableDirectives: 'off' },
            plugins: { '@typescript-eslint': typescript.plugin, conventions: { rules: { 'jsdoc-only': jsdocCommentsOnly } } },
            rules: {
                'conventions/jsdoc-only': 'error',
                '@typescript-eslint/no-explicit-any': 'error',
                'no-console': ['error', { allow: ['warn', 'error'] }],
                'no-restricted-syntax': ['error', ...skippedTests],
            },
        },
    ];
}

async function lintScripts(files, head, level) {
    const paths = [...files.keys()].filter((path) => SCRIPT_FILE.test(path));
    if (!paths.length) return;
    const toolDirectory = join(process.env.RUNNER_TEMP ?? tmpdir(), 'conventions-eslint');
    execFileSync('npm', ['install', '--prefix', toolDirectory, '--no-audit', '--no-fund', '--silent', ...ESLINT_PACKAGES], {
        stdio: 'inherit',
        cwd: tmpdir(),
    });
    const load = createRequire(join(toolDirectory, 'package.json'));
    const { ESLint } = load('eslint');
    const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: eslintConfig(load('typescript-eslint')), ignore: false });
    const ownRules = ['conventions/jsdoc-only', '@typescript-eslint/no-explicit-any', 'no-console', 'no-restricted-syntax'];
    for (const path of paths) {
        const [result] = await eslint.lintText(head.contents.get(path), { filePath: path });
        for (const message of result?.messages ?? []) {
            if (message.fatal) report('warning', `Not linted: ${message.message}`, path, message.line ?? 1);
            if (!ownRules.includes(message.ruleId)) continue;
            if (message.ruleId === 'no-console' && CONSOLE_ALLOWED_PATH.test(path)) continue;
            const touched = [...files.get(path)].some((line) => line >= message.line && line <= (message.endLine ?? message.line));
            const firstLineOnly = message.ruleId === 'no-restricted-syntax';
            if (firstLineOnly ? files.get(path).has(message.line) : touched) report(level, `${message.ruleId}: ${message.message}`, path, message.line);
        }
    }
}

async function installRuff() {
    const directory = process.env.RUNNER_TEMP ?? tmpdir();
    const target = `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-unknown-linux-gnu`;
    const url = `https://github.com/astral-sh/ruff/releases/download/${RUFF_VERSION}/ruff-${target}.tar.gz`;
    const [archive, checksum] = await Promise.all(
        [url, `${url}.sha256`].map(async (address) => {
            const response = await fetch(address);
            if (!response.ok) throw new Error(`Download failed (${response.status}): ${address}`);
            return Buffer.from(await response.arrayBuffer());
        }),
    );
    if (createHash('sha256').update(archive).digest('hex') !== checksum.toString().split(/\s/)[0]) throw new Error('Ruff checksum mismatch');
    const archivePath = join(directory, 'ruff.tar.gz');
    writeFileSync(archivePath, archive);
    execFileSync('tar', ['-xzf', archivePath, '-C', directory, '--strip-components=1']);
    chmodSync(join(directory, 'ruff'), 0o755);
    return join(directory, 'ruff');
}

async function lintPython(files, head, level) {
    const paths = [...files.keys()].filter((path) => path.endsWith('.py'));
    if (!paths.length) return;
    const output = execFileSync(
        await installRuff(),
        ['check', '--isolated', '--no-cache', '--exit-zero', '--output-format=json', '--select=T201,T203,E722,ERA001', '--', ...paths],
        { encoding: 'utf8', maxBuffer: 1 << 26, cwd: head.directory },
    );
    for (const { filename, location, code, message } of JSON.parse(output)) {
        const path = paths.find((candidate) => filename.endsWith(`/${candidate}`));
        const printAllowed = code?.startsWith('T20') && CONSOLE_ALLOWED_PATH.test(path);
        if (files.get(path)?.has(location.row) && !printAllowed) report(level, `${code}: ${message}`, path, location.row);
    }
}

const pullRequest = await github(`pulls/${pullRequestNumber}`);
if (pullRequest.user.type !== 'Bot') {
    checkDescription(pullRequest);
    const { ref } = pullRequest.head;
    const isPromotion = pullRequest.head.repo?.full_name === repository && (LONG_LIVED_BRANCHES.includes(ref) || ref.startsWith('sync/'));
    if (!isPromotion) {
        const strict = process.env.CONVENTIONS_STRICT !== 'false' && pullRequest.base.ref !== 'production';
        const level = strict ? 'error' : 'warning';
        await checkCommits(level);
        const files = await addedLinesByFile();
        const head = materialiseHead(pullRequest.head.sha, [...files.keys()]);
        await lintScripts(files, head, level);
        await lintPython(files, head, level);
    }
}
if (failureCount) {
    console.log(`${failureCount} convention error(s).`);
    process.exit(1);
}
console.log('Conventions check passed.');
