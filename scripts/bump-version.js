#!/usr/bin/env node
// scripts/bump-version.js
// Bumps VERSION, synchronizes package.json, prepends CHANGELOG.md, and optionally commits + tags.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
    parseSemVer,
    bumpSemVer,
    normalizeReleaseType,
    inferReleaseType,
    prependChangelogEntry,
} = require('./version-utils');

function printUsage() {
    console.error('Usage: node scripts/bump-version.js <fix|minor|major|patch|X.Y.Z> -m "Release narrative" [--commit] [--tag]');
}

const args = process.argv.slice(2);
let part = null;
let narrative = null;
let doCommit = false;
let doTag = false;

for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--commit') {
        doCommit = true;
    } else if (arg === '--tag') {
        doTag = true;
    } else if (arg === '-m' || arg === '--narrative') {
        if (i + 1 >= args.length) {
            console.error(`Error: ${arg} requires a narrative string.`);
            process.exit(1);
        }
        narrative = args[++i];
    } else if (arg.startsWith('--narrative=')) {
        narrative = arg.slice('--narrative='.length);
    } else if (arg === '-h' || arg === '--help') {
        printUsage();
        process.exit(0);
    } else if (arg.startsWith('-')) {
        console.error(`Unknown option: ${arg}`);
        process.exit(1);
    } else if (part === null) {
        part = arg;
    }
}

if (!part || !narrative || narrative.trim() === '') {
    printUsage();
    process.exit(1);
}

const rootDir = path.resolve(__dirname, '..');
const versionPath = path.join(rootDir, 'VERSION');
const packagePath = path.join(rootDir, 'package.json');
const changelogPath = path.join(rootDir, 'CHANGELOG.md');

const currentVersion = fs.existsSync(versionPath)
    ? fs.readFileSync(versionPath, 'utf8').trim()
    : '';

if (!parseSemVer(currentVersion)) {
    console.error('Error: VERSION file missing or invalid.');
    process.exit(1);
}

let nextVersion;
try {
    nextVersion = bumpSemVer(currentVersion, part);
} catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
}

const releaseType = normalizeReleaseType(part) || inferReleaseType(currentVersion, nextVersion);
const cleanNarrative = narrative.trim();

fs.writeFileSync(versionPath, `${nextVersion}\n`, 'utf8');

if (fs.existsSync(packagePath)) {
    let pkg;
    try {
        pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
    } catch (err) {
        console.error(`Error: Failed to parse package.json (${err.message}).`);
        process.exit(1);
    }
    pkg.version = nextVersion;
    fs.writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

const existingChangelog = fs.existsSync(changelogPath)
    ? fs.readFileSync(changelogPath, 'utf8')
    : '';
const updatedChangelog = prependChangelogEntry(existingChangelog, nextVersion, releaseType, cleanNarrative);
fs.writeFileSync(changelogPath, updatedChangelog, 'utf8');

console.log(`Version bumped: ${currentVersion} -> ${nextVersion} (${releaseType})`);
console.log('Updated VERSION, package.json, and CHANGELOG.md');

if (doCommit) {
    execFileSync('git', ['add', 'VERSION', 'package.json', 'CHANGELOG.md'], { cwd: rootDir, stdio: 'inherit' });
    const firstLine = cleanNarrative.split(/\r?\n/)[0];
    const commitMsg = `Release v${nextVersion} (${releaseType}): ${firstLine}`;
    execFileSync('git', ['commit', '--no-verify', '-m', commitMsg], { cwd: rootDir, stdio: 'inherit' });
    console.log(`Committed release: ${commitMsg}`);
}

if (doTag) {
    const tagName = `v${nextVersion}`;
    const tagMsg = `${releaseType}: ${cleanNarrative}`;
    execFileSync('git', ['tag', '-a', tagName, '-m', tagMsg], { cwd: rootDir, stdio: 'inherit' });
    console.log(`Created annotated tag: ${tagName}`);
}
