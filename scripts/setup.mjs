import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// The official desktop and web targets have different native API bindings.
// Build the web target locally; do not patch the installed Electron application.
const commit = 'a9603c8f144de07ef2fad03102fe0ef648ff014e'; // v5.2.4
const sha256 = 'a950c5bd7f4d5fd9de077b02697006a9b658a0967baf9c0556a6d11301902a91';
const dest = resolve(import.meta.dirname, '../.runtime');
if (existsSync(dest)) throw Error('Runtime already exists: ' + dest);
const tmp = mkdtempSync(join(tmpdir(), 'blockbench-build-'));
try {
  let src = process.argv[2] ? resolve(process.argv[2]) : join(tmp, 'src');
  if (!process.argv[2]) {
    mkdirSync(src);
    const archive = join(tmp, 'source.tar.gz');
    execFileSync('curl', ['-fLsS', '--retry', '2', '-o', archive,
      'https://codeload.github.com/JannisX11/blockbench/tar.gz/' + commit], {stdio: 'inherit'});
    if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== sha256) {
      throw Error('Unexpected source checksum. Check the official release before rebuilding.');
    }
    execFileSync('tar', ['-xzf', archive, '--strip-components', '1', '-C', src]);
    const run = (...args) => execFileSync(process.execPath, args, {cwd: src, stdio: 'inherit'});
    run(process.env.npm_execpath, 'ci', '--ignore-scripts', '--no-fund', '--no-audit');
    run('build.js', '--target=web');
  }
  if (JSON.parse(readFileSync(join(src, 'package.json'))).version !== '5.2.4') {
    throw Error('Expected an official Blockbench 5.2.4 web build.');
  }
  const stage = mkdtempSync(dest + '-');
  function copy(name) {
    const file = join(src, name);
    if (statSync(file).isDirectory()) {
      for (const child of readdirSync(file)) copy(join(name, child));
    } else {
      mkdirSync(dirname(join(stage, name)), {recursive: true});
      copyFileSync(file, join(stage, name));
    }
  }
  try {
    for (const name of ['index.html', 'dist/bundle.js', 'assets', 'font', 'css', 'favicon.png',
                        'icon_full.png', 'manifest.webmanifest', 'lib/gif.worker.js', 'LICENSE.MD']) copy(name);
    renameSync(stage, dest);
  } catch (e) {
    rmSync(stage, {recursive: true, force: true});
    throw e;
  }
  console.log('Blockbench 5.2.4 web runtime: ' + dest);
} finally {
  rmSync(tmp, {recursive: true, force: true, maxRetries: 3});
}
