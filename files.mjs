import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { link, lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';

export const root = resolve(process.env.BB_MODELS_DIR || join(homedir(), 'Documents', 'Blockbench-MCP'));
const maxSize = 32 * 1024 ** 2;
const digest = data => createHash('sha256').update(data).digest('hex');

export function local(name, suffix) {
  if (!/^[\p{L}\p{N}_-][\p{L}\p{N} ._-]{0,179}$/u.test(name) ||
      /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*\./i.test(name) ||
      !name.toLowerCase().endsWith('.' + suffix)) {
    throw Error('Use a plain .' + suffix + ' filename under ' + root + ', without subfolders.');
  }
  return join(root, name);
}

export async function listProjects() {
  await mkdir(root, {recursive: true});
  return (await readdir(root, {withFileTypes: true})).filter(f => f.isFile() && /\.bbmodel$/i.test(f.name))
    .map(f => f.name).sort();
}

async function read(name, ext) {
  const path = local(name, ext);
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxSize) {
    throw Error('Only regular local files up to 32 MiB are supported: ' + name);
  }
  return readFile(path);
}

export async function loadProject(name) {
  const bytes = await read(name, 'bbmodel');
  const model = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''), (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw Error('Invalid project key.');
    return value;
  });
  if (!['free', 'bedrock', 'java_block'].includes(model?.meta?.model_format) ||
      !Array.isArray(model.elements) || !Array.isArray(model.outliner) ||
      !/^(?:[1-4]\.\d+|5\.0)(?:\.\d+)?$/.test(model.meta.format_version)) {
    throw Error('Expected uncompressed .bbmodel (format up to 5.0: free, java_block or bedrock).');
  }
  if (model.textures?.some(t => !t.source?.startsWith('data:image/png;base64,'))) {
    throw Error('Embed all PNG textures before opening in the offline engine.');
  }
  delete model.editor_state;
  delete model.history;
  return {model, hash: digest(bytes)};
}

export async function loadPNG(name) {
  const data = await read(name, 'png');
  if (data.length < 24 || data.length > 4194304 || data.toString('hex', 0, 8) !== '89504e470d0a1a0a'
      || data.readUInt32BE(16) > 4096 || data.readUInt32BE(20) > 4096) {
    throw Error('Expected a PNG up to 4096 x 4096 and 4 MiB.');
  }
  return {name, data: 'data:image/png;base64,' + data.toString('base64')};
}

export async function save(name, ext, bytes, overwrite, expectedHash) {
  if (!bytes.length || bytes.length > maxSize) throw Error('Output empty or larger than 32 MiB.');
  const path = local(name, ext);
  await mkdir(root, {recursive: true});
  const temp = join(root, '.' + randomUUID() + '.tmp');
  await writeFile(temp, bytes, {flag: 'wx'});
  try {
    if (overwrite) {
      if (expectedHash && digest(await read(name, ext)) !== expectedHash) throw Error('Project changed. Inspect it again.');
      await rename(temp, path);
    } else {
      // Atomic create-if-absent: never truncate an existing model.
      await link(temp, path);
    }
  } catch (e) {
    if (e.code === 'EEXIST') throw Error(name + ' exists; use another filename or explicitly set overwrite=true.');
    throw e;
  } finally {
    await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; });
  }
  return {file: name, path, bytes: bytes.length, sha256: digest(bytes)};
}
