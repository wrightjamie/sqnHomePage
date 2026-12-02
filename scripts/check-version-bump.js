#!/usr/bin/env node
// scripts/check-version-bump.js
// Validates VERSION, package.json, and CHANGELOG.md on master/main commits, merges, and pushes.
'use strict';

const { execFileSync } = require('child_process');
const { extractChangelogEntry, isValidVersionBump } = require('./version-utils');

function parseArgs(argv) {
    const opts = { mode: 'staged', base: '', head: 'HEAD', json: false };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--json') {
            opts.json = true;
        } else if (arg.startsWith('--mode=')) {
            opts.mode = arg.slice('--mode='.length);
        } else if (arg === '--mode' && i + 1 < argv.length) {
            opts.mode = argv[++i];
        } else if (arg.startsWith('--base=')) {
            opts.base = arg.slice('--base='.length);
        } else if (arg === '--base' && i + 1 < argv.length) {
            opts.base = argv[++i];
        } else if (arg.startsWith('--head=')) {
            opts.head = arg.slice('--head='.length);
        } else if (arg === '--head' && i + 1 < argv.length) {
            opts.head = argv[++i];
        }
    }
    return opts;
}

function gitShowObject(spec) {
    try {
        return execFileSync('git', ['show', spec], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (_) {
        return null;
    }
}

function gitDiffIsEmpty(base, head) {
    try {
        execFileSync('git', ['diff', '--quiet', base, head], { stdio: 'ignore' });
        return true;
    } catch (_) {
        return false;
    }
}

function extractPackageVersion(jsonContent) {
    if (jsonContent === null) return null;
    try {
        const parsed = JSON.parse(jsonContent);
        return parsed && typeof parsed.version === 'string' ? parsed.version.trim() : null;
    } catch (_) {
        return null;
    }
}

const opts = parseArgs(process.argv.slice(2));

if (opts.mode === 'print-notes') {
    const head = (opts.head || 'HEAD').trim();
    const verRaw = gitShowObject(`${head}:VERSION`);
    const chgRaw = gitShowObject(`${head}:CHANGELOG.md`);

    if (verRaw === null || chgRaw === null) {
        console.error(`Missing VERSION or CHANGELOG.md at ${head}.`);
        process.exit(1);
    }

    const ver = verRaw.trim();
    const entry = extractChangelogEntry(chgRaw, ver);
    if (!entry) {
        console.error(`No CHANGELOG.md entry found for version ${ver} at ${head}.`);
        process.exit(1);
    }

    if (opts.json) {
        console.log(JSON.stringify(entry));
    } else {
        console.log(entry.narrative);
    }
    process.exit(0);
}

let baseVersion = null;
let newVersion = null;
let pkgVersion = null;
let changelogRaw = null;

if (opts.mode === 'staged') {
    const newRaw = gitShowObject(':VERSION');
    const pkgRaw = gitShowObject(':package.json');
    changelogRaw = gitShowObject(':CHANGELOG.md');

    if (newRaw === null) {
        console.error('Version check failed: VERSION is missing from the staged index.');
        console.error('Run: node scripts/bump-version.js fix -m "Summary of changes" && git add VERSION package.json CHANGELOG.md');
        process.exit(1);
    }

    newVersion = newRaw.trim();
    pkgVersion = extractPackageVersion(pkgRaw);

    const headRaw = gitShowObject('HEAD:VERSION');
    if (headRaw !== null) {
        baseVersion = headRaw.trim();
    }
} else if (opts.mode === 'range') {
    const base = (opts.base || '').trim();
    const head = (opts.head || 'HEAD').trim();
    const isZeroBase = base === '' || /^0+$/.test(base);

    if (!isZeroBase) {
        if (gitDiffIsEmpty(base, head)) {
            process.exit(0);
        }
        const baseRaw = gitShowObject(`${base}:VERSION`);
        if (baseRaw !== null) {
            baseVersion = baseRaw.trim();
        }
    }

    const newRaw = gitShowObject(`${head}:VERSION`);
    if (newRaw === null) {
        console.error(`Version check failed: VERSION file is missing at ${head}.`);
        process.exit(1);
    }

    newVersion = newRaw.trim();
    pkgVersion = extractPackageVersion(gitShowObject(`${head}:package.json`));
    changelogRaw = gitShowObject(`${head}:CHANGELOG.md`);
} else {
    console.error(`Unknown mode '${opts.mode}'. Use --mode=staged, --mode=range, or --mode=print-notes.`);
    process.exit(1);
}

const bumpCheck = isValidVersionBump(baseVersion, newVersion);
if (!bumpCheck.ok) {
    console.error(`Version check failed: ${bumpCheck.error}`);
    console.error('When committing, merging, or pushing to master/main, bump the version and record a narrative first:');
    console.error('  node scripts/bump-version.js fix -m "Summary of changes" --commit --tag');
    process.exit(1);
}

if (pkgVersion !== null && pkgVersion !== newVersion) {
    console.error(`Version check failed: VERSION (${newVersion}) does not match package.json (${pkgVersion}).`);
    console.error(`Run: node scripts/bump-version.js ${newVersion} -m "Sync package version"`);
    process.exit(1);
}

if (changelogRaw === null || !extractChangelogEntry(changelogRaw, newVersion)) {
    console.error(`Version check failed: CHANGELOG.md is missing an entry with a narrative for v${newVersion}.`);
    console.error(`Expected heading format: ## [${newVersion}] - YYYY-MM-DD (Fix|Minor|Major)`);
    console.error('Or run: node scripts/bump-version.js fix -m "Summary of changes" --commit --tag');
    process.exit(1);
}

console.log(`Version check passed: ${baseVersion ? `${baseVersion} -> ` : ''}${newVersion}`);
process.exit(0);
