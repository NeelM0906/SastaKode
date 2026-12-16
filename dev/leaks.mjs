#!/usr/bin/env node
// Fails when a supplier's name or address could reach a person using Sastakode.
// Checks the sources that ship and the public pages, or any paths given.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const shipped = [
  'src',
  'ui',
  'package.json',
  'native/Main.swift',
  'native/Backend.swift',
  'native/Keychain.swift',
  'native/Info.plist',
  'cloud/public/index.html',
  'cloud/public/home.js',
  'cloud/public/download.html',
  'cloud/public/download.js',
  'cloud/public/admin.html',
];
// Our own sites until Sastakode has a domain.
const own = /(?<![\w.-])sastakode(-pilot)?\.vercel\.app(?![\w-]|\.\w)/g;
const patterns = [
  /openrouter/i,
  /vercel/i,
  /ai[-_ ]gateway/i,
  /sk-or-/i,
  // A maker's name is fine inside a model's name, not as an address or an ID.
  /\b(?:deepseek|alibaba|qwen|thinkingmachines|recursive)\/[a-z]/i,
  /\b(?:deepseek|alibabacloud|qwencloud|thinkingmachines)\.[a-z]{2,}\b/i,
  /\bbyok\b|\bbring your own\b/i,
  /\bmodel providers?\b|\bcustom endpoint\b|\bprovider HTTP\b/i,
];

export function leaks(paths = shipped.map((p) => join(root, p))) {
  const found = [];
  const visit = (path) => {
    if (statSync(path).isDirectory()) return readdirSync(path).forEach((name) => visit(join(path, name)));
    readFileSync(path, 'latin1')
      .split('\n')
      .forEach((line, i) => {
        const text = line.replace(own, '');
        const match = patterns.map((p) => text.match(p)?.[0]).find(Boolean);
        if (match) found.push(path.replace(root, '') + ':' + (i + 1) + ': ' + match);
      });
  };
  paths.forEach(visit);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = leaks(process.argv.length > 2 ? process.argv.slice(2) : undefined);
  if (found.length) {
    console.error('Supplier details would reach users:\n' + found.join('\n'));
    process.exitCode = 1;
  }
}
