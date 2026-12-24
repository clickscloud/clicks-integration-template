/**
 * Pull request convention check, identical in every repository.
 *
 * The workflow runs this file from the default branch (pull_request_target); the
 * pull request head is only ever read as data, never executed.
 *
 * Title and description rules always fail the run. Commit and code rules fail it
 * too, except on production pull requests, or where the repository variable
 * CONVENTIONS_STRICT is "false" (forks that take upstream code).
 * Code rules only report lines the pull request adds. No branch name skips the
 * check: commits and files a long-lived branch already holds are what is exempt,
 * so promotions and resyncs pass without trusting their head name.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TITLE_LIMIT = 60;
const BODY_LINE_LIMIT = 2;
const CONVENTIONAL_TITLE = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert|release|promote|deploy|hotfix)(\([^()]+\))?!?: \S/i;
/** The title clicks' production image build sends until its `deploy:` title reaches the production branch. */
const GENERATED_DEPLOY_TITLE = /^Run clicks-core [0-9a-f]{7} on prod$/;
const PAGE_SIZE = 100;
const GIT_OUTPUT_LIMIT = 1 << 28;
const CHECKER_SOURCE_REPOSITORY = 'clickscloud/clicks';
const ESLINT_PACKAGES = ['eslint@9.39.1', 'typescript-eslint@8.46.4'];
const RUFF_VERSION = '0.14.5';
const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const HOSTED_RUNNER = /\b(ubuntu|windows|macos)-(latest|slim|\d+)/i;
const LONG_LIVED_BRANCHES = ['main', 'master', 'development', 'production'];
const ATTRIBUTION = /generated with \[?claude|co-authored-by:|claude\.ai\/code/i;
const SCRIPT_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const GENERATED_PATH = /(^|\/)(node_modules|dist|generated|__generated__|vendor|public|\.next)\/|\.min\.js$|\.d\.ts$/;
const CONSOLE_ALLOWED_PATH = /(^|\/)(scripts|bin|build|tools|e2e|tests?|__tests__|seeds?|\.github)\/|(^|\/)seed[^/]*$|\.(config|spec|test|e2e-spec)\.[a-z]+$/;
const UI_FILE = /\.(ts|tsx|js|jsx|vue)$/;
const REORDER_ARROWS = [
    /['"`>]\s*Move (?:(?!to )[^'"`<]){0,60}?\b(?:up|down)\s*['"`<]/i,
    /\b(?:on|handle)?[Mm]ove(?:Up|Down)(?:Icon)?\b/,
    /\bmove\w*\((?:\s*-?1\s*|[^()]*(?:,\s*-1|[\w\]]\s+[-+]\s+1)\s*)\)/,
];
const KEYBOARD_HANDLING = /Alt-Arrow|\.key\b|\bcase ['"]Arrow/;
const COMPONENT_FILE = /\.(tsx|jsx|vue)$/;
const UNIT_TEST_FILE = /(^|\/)(tests?|__tests__)\/|\.(spec|test)\.[a-z]+$/;
const BROWSER_TEST_FILE = /(^|\/)(e2e|playwright)\/|(^|\/)[^/]*e2e[^/]*\.(ts|js|mjs)$/;
const TOOL_DIRECTIVE =
    /^(\/\s*<(reference|amd)|eslint[- ]|globals? |@ts-(expect-error|ignore|nocheck|check)|prettier-ignore|biome-ignore|@vite-ignore|@(vitest|jest)-environment|(istanbul|c8|v8) ignore|[#@]__PURE__|[#@] ?sourceMappingURL|webpack[A-Z]|@jsx)/;

const repository = process.env.GITHUB_REPOSITORY;
const pullRequestNumber = process.env.PR_NUMBER;
let failureCount = 0;

/** Escapes text that comes from the pull request before it goes into a workflow command. */
function escapeCommand(text) {
    return String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

/** Emits a workflow annotation and counts it when it is an error. */
function report(level, message, file, line) {
    const location = file ? ` file=${escapeCommand(file).replace(/,/g, '%2C').replace(/:/g, '%3A')},line=${line}` : '';
    console.log(`::${level}${location}::${escapeCommand(message)}`);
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

/** True when the title reads `type(scope): subject`. */
export function isConventionalTitle(title) {
    return CONVENTIONAL_TITLE.test(title) || GENERATED_DEPLOY_TITLE.test(title);
}

function checkDescription(pullRequest) {
    const titleLength = [...pullRequest.title].length;
    if (titleLength > TITLE_LIMIT) report('error', `PR title is ${titleLength} characters; the limit is ${TITLE_LIMIT}.`);
    if (!isConventionalTitle(pullRequest.title)) {
        report('error', 'PR title is not conventional; use "type(scope): subject", for example "fix(cart): keep the saved quantity".');
    }
    const body = pullRequest.body ?? '';
    const bodyLines = body.split('\n').filter((text) => text.trim()).length;
    if (bodyLines > BODY_LINE_LIMIT) report('error', `PR description is ${bodyLines} lines; keep it empty or at most ${BODY_LINE_LIMIT}.`);
    if (ATTRIBUTION.test(body)) report('error', 'PR description carries a tool attribution or co-author line.');
}

/** True when a long-lived branch already contains the commit, so it was checked on the way in. */
async function isOnLongLivedBranch(sha) {
    for (const branch of LONG_LIVED_BRANCHES) {
        const response = await fetch(`https://api.github.com/repos/${repository}/compare/${branch}...${sha}?per_page=1`, {
            headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
        });
        if (response.status === 404) continue;
        if (!response.ok) throw new Error(`GitHub API ${response.status} comparing ${branch}...${sha}`);
        if (['behind', 'identical'].includes((await response.json()).status)) return true;
    }
    return false;
}

async function checkCommits(level) {
    for (const { sha, commit, parents } of await githubList(`pulls/${pullRequestNumber}/commits`)) {
        if (parents.length > 1) continue;
        const [title] = commit.message.split('\n');
        const shortSha = sha.slice(0, 7);
        const problems = [];
        if ([...title].length > TITLE_LIMIT) problems.push(`Commit ${shortSha} title is over ${TITLE_LIMIT} characters: ${title}`);
        if (ATTRIBUTION.test(commit.message)) problems.push(`Commit ${shortSha} carries a tool attribution or co-author trailer.`);
        if (problems.length && !(await isOnLongLivedBranch(sha))) problems.forEach((problem) => report(level, problem));
    }
}

function git(...args) {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: GIT_OUTPUT_LIMIT });
}

/** Fetches the commits as data; nothing from them is checked out. */
function fetchCommits(...commits) {
    const depth = [];
    if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
        depth.push('--depth=1');
    }
    execFileSync('git', ['fetch', '--quiet', '--no-tags', ...depth, 'origin', ...commits], { stdio: 'inherit' });
}

/** Path to blob id for every file of each long-lived branch the repository has. */
function longLivedTrees() {
    const existing = git('ls-remote', '--heads', 'origin', ...LONG_LIVED_BRANCHES.map((branch) => `refs/heads/${branch}`))
        .split('\n')
        .filter(Boolean)
        .map((row) => row.split('\t')[0]);
    if (!existing.length) return [];
    fetchCommits(...new Set(existing));
    return existing.map(
        (commit) =>
            new Map(
                git('ls-tree', '-r', '-z', commit)
                    .split('\0')
                    .filter(Boolean)
                    .map((entry) => {
                        const [metadata, path] = entry.split('\t');
                        return [path, metadata.split(' ')[2]];
                    }),
            ),
    );
}

/**
 * Line numbers each changed file gains, keyed by path. Read from git rather than the files API,
 * which drops the patch of large diffs and stops at 3,000 files.
 */
export function parseAddedLines(diff) {
    const files = new Map();
    let path = null;
    for (const row of diff.split('\n')) {
        if (row.startsWith('diff --git ')) path = null;
        else if (row.startsWith('+++ b/')) path = row.slice('+++ b/'.length).replace(/\t$/, '');
        const hunk = path && row.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
        if (!hunk) continue;
        const [, first, count = '1'] = hunk;
        if (!Number(count)) continue;
        const added = files.get(path) ?? new Set();
        for (let offset = 0; offset < Number(count); offset += 1) added.add(Number(first) + offset);
        files.set(path, added);
    }
    return files;
}

async function addedLinesByFile(baseSha, headSha) {
    const { merge_base_commit: mergeBase } = await github(`compare/${baseSha}...${headSha}?per_page=1`);
    fetchCommits(mergeBase.sha, headSha);
    const files = parseAddedLines(git('diff', '--unified=0', '--no-color', '--find-renames', '--diff-filter=d', mergeBase.sha, headSha, '--'));
    const trees = longLivedTrees();
    for (const path of files.keys()) {
        const headBlob = git('rev-parse', `${headSha}:${path}`).trim();
        if (GENERATED_PATH.test(path) || trees.some((tree) => tree.get(path) === headBlob)) files.delete(path);
    }
    return files;
}

/** Copies each changed file, as the pull request head has it, into a scratch directory. */
function materialiseHead(headSha, paths) {
    const directory = join(process.env.RUNNER_TEMP ?? tmpdir(), 'conventions-head');
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(directory, { recursive: true });
    const contents = new Map();
    for (const path of paths) {
        if (!SCRIPT_FILE.test(path) && !UI_FILE.test(path) && !path.endsWith('.py')) continue;
        const content = git('show', `${headSha}:${path}`);
        mkdirSync(dirname(join(directory, path)), { recursive: true });
        writeFileSync(join(directory, path), content);
        contents.set(path, content);
    }
    return { directory, contents };
}

/** A warning, not yet a failure: components changed without any browser test changing with them. */
export function lacksBrowserTest(paths) {
    const changesComponents = paths.some((path) => COMPONENT_FILE.test(path) && !UNIT_TEST_FILE.test(path) && !BROWSER_TEST_FILE.test(path));
    return changesComponents && !paths.some((path) => BROWSER_TEST_FILE.test(path));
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

/** Line numbers of a workflow that name a GitHub-hosted runner, comment lines aside. */
export function hostedRunnerLines(content) {
    return content.split('\n').flatMap((text, index) => {
        const isComment = text.trim().startsWith('#');
        if (isComment || !HOSTED_RUNNER.test(text)) {
            return [];
        }
        return [index + 1];
    });
}

/** Fails on production and forks too: hosted minutes are billed whatever the branch. */
function lintHostedRunners(files, headSha) {
    [...files]
        .filter(([path]) => WORKFLOW_FILE.test(path))
        .forEach(([path, addedLines]) => {
            hostedRunnerLines(git('show', `${headSha}:${path}`))
                .filter((line) => addedLines.has(line))
                .forEach((line) => report('error', 'GitHub-hosted runners are not allowed; use a self-hosted label.', path, line));
        });
}

/** Reordering is done by dragging (SortableList in Clicks UI), never with up and down buttons. */
function lintReorderArrows(files, head, level) {
    for (const [path, content] of head.contents) {
        if (!UI_FILE.test(path) || CONSOLE_ALLOWED_PATH.test(path)) continue;
        content.split('\n').forEach((text, index) => {
            if (!files.get(path).has(index + 1) || KEYBOARD_HANDLING.test(text)) return;
            if (REORDER_ARROWS.some((pattern) => pattern.test(text)))
                report(level, 'Reorder by drag and drop, not move up and down buttons.', path, index + 1);
        });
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

/**
 * This file is copied into every repository from clicks. A warning, because the copy that runs is
 * the default branch's: failing would also block the pull request that brings it up to date.
 */
async function checkCheckerCopy() {
    const token = process.env.COPY_SOURCE_TOKEN;
    if (!token || repository === CHECKER_SOURCE_REPOSITORY) return;
    const response = await fetch(`https://api.github.com/repos/${CHECKER_SOURCE_REPOSITORY}/contents/.github/conventions/check.mjs?ref=main`, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github.raw+json' },
    });
    if (!response.ok) throw new Error(`GitHub API ${response.status} reading the checker source`);
    if ((await response.text()) !== readFileSync(fileURLToPath(import.meta.url), 'utf8')) {
        report('warning', `check.mjs differs from ${CHECKER_SOURCE_REPOSITORY} main; copy it over.`);
    }
}

async function main() {
    await checkCheckerCopy();
    const pullRequest = await github(`pulls/${pullRequestNumber}`);
    if (pullRequest.user.type !== 'Bot') {
        checkDescription(pullRequest);
        const strict = process.env.CONVENTIONS_STRICT !== 'false' && pullRequest.base.ref !== 'production';
        const level = strict ? 'error' : 'warning';
        await checkCommits(level);
        const files = await addedLinesByFile(pullRequest.base.sha, pullRequest.head.sha);
        const head = materialiseHead(pullRequest.head.sha, [...files.keys()]);
        await lintScripts(files, head, level);
        await lintPython(files, head, level);
        lintReorderArrows(files, head, level);
        lintHostedRunners(files, pullRequest.head.sha);
        if (lacksBrowserTest([...files.keys()])) report('warning', 'Components changed without a Playwright spec; add or update one under e2e/.');
    }
    if (failureCount) {
        console.log(`${failureCount} convention error(s).`);
        process.exit(1);
    }
    console.log('Conventions check passed.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
