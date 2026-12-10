// Run against a separate npm consumer after npm ci. Print only portable evidence.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const input = process.argv[2];
assert(input, 'Usage: node inspect-install.mjs <installed consumer directory>');
const root = realpathSync(input);
const bytes = (path) => readFileSync(path);
const json = (path) => JSON.parse(bytes(path).toString('utf8').replace(/^\uFEFF/, ''));
const digest = (data, alg = 'sha256', encoding = 'hex') =>
  createHash(alg).update(data).digest(encoding);
const lockPath = join(root, 'package-lock.json');
const { packages } = json(lockPath);
const packagesFound = [];
const catalog = {};

// Check the package-lock entries npm actually installed, including nested entries.
for (const [location, locked] of Object.entries(packages)) {
  const match = location.match(/(?:^|\/)node_modules\/(@victframework\/[^/]+)$/);
  if (!match) continue;
  const [, name] = match;
  assert(!locked.link, `Workspace link in lock for ${name}`);
  const dir = join(root, location);
  assert.equal(realpathSync(dir), dir, `Linked package path for ${name}`);
  const manifest = json(join(dir, 'package.json'));
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, locked.version, name);
  assert(locked.resolved?.startsWith('file:'), `Expected a local packed archive for ${name}`);
  const archive = bytes(resolve(root, decodeURIComponent(locked.resolved.slice(5))));
  const integrity = 'sha512-' + digest(archive, 'sha512', 'base64');
  assert.equal(locked.integrity, integrity, name);

  const publicTargets = [];
  function collect(value) {
    if (typeof value === 'string') publicTargets.push(value);
    else if (value) Object.values(value).forEach(collect);
  }
  collect(manifest.exports);
  for (const target of new Set(publicTargets)) {
    if (target.includes('*')) continue; // Only literal targets have a unique identity.
    const installed = realpathSync(resolve(dir, target));
    const subpath = relative(dir, installed);
    assert(subpath && subpath !== '..' && !subpath.startsWith('..' + sep) && !isAbsolute(subpath), target);
  }
  if (name === '@victframework/ui-svelte') {
    for (const path of ['catalog-coverage.json', 'src/catalog.css', 'src/styles.css']) {
      catalog[path] = digest(bytes(join(dir, path)));
    }
  }
  packagesFound.push({ name, location, version: manifest.version, integrity,
    archiveSha256: digest(archive), publicExports: Object.keys(manifest.exports ?? {}) });
}

assert(packagesFound.some(({ name }) => name === '@victframework/application'), 'Application compiler missing');
assert(Object.keys(catalog).length, 'Stock Svelte catalog missing');
console.log(JSON.stringify({ lockSha256: digest(bytes(lockPath)), installed: packagesFound, catalog }, null, 2));
