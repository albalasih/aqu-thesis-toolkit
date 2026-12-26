#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const slugArg = process.argv[2]?.trim();
const versionArg = process.argv[3]?.trim(); // Optional semantic version e.g. "1.0.1" or "v1.0.1"
const branch = process.env.GITHUB_CONFIG_BRANCH?.trim() || 'main';

if (!slugArg || !slugArg.includes('/')) {
  console.error('Usage: npm run set-github -- <github-owner>/<github-repo> [optional-version]');
  console.error('Example: npm run set-github -- alquds-university/aqu-thesis-toolkit');
  process.exit(1);
}

const [owner, repo] = slugArg.split('/');
const safeRe = /^[A-Za-z0-9_.-]+$/;
if (!owner || !repo || !safeRe.test(owner) || !safeRe.test(repo)) {
  console.error(`Invalid GitHub repository slug: "${slugArg}"`);
  process.exit(1);
}

// 1. Update public/config/update-source.json
const updateSourcePath = path.join(ROOT, 'public', 'config', 'update-source.json');
const updateSource = {
  enabled: true,
  githubOwner: owner,
  githubRepo: repo,
  branch
};
fs.writeFileSync(updateSourcePath, JSON.stringify(updateSource, null, 2) + '\n', 'utf-8');

// 2. Update src-tauri/tauri.conf.json updater endpoint (+ optional version bump)
const tauriConfPath = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf-8'));
const endpointUrl = `https://github.com/${owner}/${repo}/releases/latest/download/latest.json`;
tauriConf.plugins = tauriConf.plugins || {};
tauriConf.plugins.updater = tauriConf.plugins.updater || {};
tauriConf.plugins.updater.endpoints = [endpointUrl];

const cleanVersion = versionArg ? versionArg.replace(/^v/i, '') : '';
if (cleanVersion && /^\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?$/.test(cleanVersion)) {
  tauriConf.version = cleanVersion;

  const pkgPath = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
  pkg.version = cleanVersion;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');

  const cargoPath = path.join(ROOT, 'src-tauri', 'Cargo.toml');
  const cargoToml = fs
    .readFileSync(cargoPath, 'utf-8')
    .replace(/^version\s*=\s*"[^"]+"/m, `version = "${cleanVersion}"`);
  fs.writeFileSync(cargoPath, cargoToml, 'utf-8');
}

fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n', 'utf-8');

console.log(`Configured GitHub auto-update target: ${owner}/${repo} (branch: ${branch})`);
console.log(`  - Live Config URL : https://raw.githubusercontent.com/${owner}/${repo}/${branch}/public/config/`);
console.log(`  - Exe Updater URL : ${endpointUrl}`);
if (cleanVersion) {
  console.log(`  - Stamped Version : ${cleanVersion}`);
}
