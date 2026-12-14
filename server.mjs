import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { withBlockbench, shutdown } from './engine.mjs';
import { modelOperation } from './model.mjs';
import { local, root, loadProject, loadPNG, listProjects, save } from './files.mjs';

const server = new McpServer({name: 'blockbench', version: '1.0.0'}, {
  instructions: 'Offline, headless Blockbench. Use status to locate the models folder; pass filenames only. ' +
    'Each call reopens a saved .bbmodel in a separate tab, not the desktop window. ' +
    'Create or edit in batches. Inspect before editing; prefer output to overwrite. Preview returns a PNG.'
});
const name = z.string().trim().min(1).max(128);
const file = z.string().max(180).describe('Filename including .bbmodel (no folders)');
const overwrite = z.boolean().default(false).describe('Explicit permission to replace the output file');
const coord = z.number().min(-8192).max(8192);
const vector = z.array(coord).length(3).describe('[x,y,z], rotations in degrees');
const transform = {parent: name.optional().describe('Parent group UUID or unique name'),
  origin: vector.optional(), rotation: vector.optional()};
const fields = {
  name, from: vector, to: vector, ...transform, visibility: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('Solid #RRGGBB embedded PNG; Bedrock shares a single texture'),
  texture: name.optional().describe('Texture name including .png, or UUID; alternative to color'),
  uv: z.array(coord).length(4).optional().describe('[u1,v1,u2,v2] on all six faces')
};
const batch = {
  textures: z.array(name).max(8).optional().describe('Local .png filenames in models folder to embed'),
  groups: z.array(z.strictObject({name, ...transform})).max(128).optional().describe('Parent groups first'),
  cubes: z.array(z.strictObject(fields)).max(512).optional().describe('New cubes; from < to on each axis')
};
function register(action, description, schema, handler, readOnlyHint = false) {
  server.registerTool(action, {
    description, inputSchema: z.strictObject(schema),
    annotations: {readOnlyHint, destructiveHint: !readOnlyHint, openWorldHint: false}
  }, async args => {
    try {
      const {png, ...data} = await handler(args);
      const content = [{type: 'text', text: JSON.stringify(data)}];
      if (png) content.push({type: 'image', mimeType: 'image/png', data: png});
      return {content, structuredContent: data};
    } catch (e) {
      return {isError: true, content: [{type: 'text', text: String(e.message).split('\n')[0]}]};
    }
  });
}

async function invoke(action, args) {
  const source = !args.file || action === 'create_project' ? {} : await loadProject(args.file);
  if (args.expected_sha256 && args.expected_sha256 !== source.hash) throw Error('Project changed. Inspect it again.');
  const images = await Promise.all((args.textures ?? []).map(loadPNG));
  const result = await withBlockbench(modelOperation, {action, args, model: source.model, images});
  return {...result, sourceHash: source.hash};
}

async function writeProject(action, args) {
  const target = args.output || args.file;
  local(args.file, 'bbmodel');
  local(target, 'bbmodel');
  const editing = action === 'edit_project';
  const inPlace = editing && target.toLowerCase() === args.file.toLowerCase();
  if (inPlace && !args.overwrite) throw Error('Set a new output filename or overwrite=true to edit in place.');
  if (editing && !['groups', 'cubes', 'textures', 'update', 'remove'].some(k => args[k]?.length)) {
    throw Error('No edits supplied.');
  }
  const {info, content, sourceHash} = await invoke(action, args);
  const parsed = JSON.parse(content);
  if (parsed.elements.length !== info.elements) throw Error('Element count mismatch after compile.');
  return {info, ...await save(target, 'bbmodel', Buffer.from(content), args.overwrite, inPlace && sourceHash)};
}

register('status', 'Start the local headless engine and check Blockbench version, WebGL, formats and models folder.', {},
  async () => ({...await invoke('status', {}), models_dir: root}), true);

register('list_projects', 'List .bbmodel projects in the local models folder.', {},
  async () => ({models_dir: root, files: await listProjects()}), true);

register('create_project', 'Create and save a Blockbench project, optionally with nested groups and textured cubes.', {
  file, format: z.enum(['free', 'java_block', 'bedrock']).default('free'),
  identifier: z.string().regex(/^[a-zA-Z0-9_.-]{1,100}$/).optional(),
  texture_size: z.number().int().min(1).max(4096).default(16),
  ...batch, overwrite
}, args => writeProject('create_project', args));

register('inspect_project', 'Open a .bbmodel in Blockbench. Return hierarchy, IDs, dimensions, textures and SHA-256.', {
  file, offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(256).default(64)
}, async args => {
  const {sourceHash, ...data} = await invoke('inspect_project', args);
  return {file: args.file, sha256: sourceHash, ...data};
}, true);

register('edit_project', 'Batch edit a saved project. Order: add textures/groups, remove, update, add cubes. IDs are UUIDs or unique names. Save to output or explicitly overwrite.', {
  file, output: file.optional(), overwrite, expected_sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  ...batch, remove: z.array(name).max(512).optional(),
  update: z.array(z.strictObject(fields).partial().extend({id: name})).max(512).optional()
}, args => writeProject('edit_project', args));

register('preview', 'Render the project with Blockbench. Returns a PNG image and optionally writes it to output.', {
  file, view: z.enum(['iso', 'front', 'back', 'top', 'left', 'right']).default('iso'),
  size: z.number().int().min(128).max(1536).default(512), output: name.optional(), overwrite
}, async args => {
  if (args.output) local(args.output, 'png');
  const {info, base64} = await invoke('preview', args);
  const out = args.output ? await save(args.output, 'png', Buffer.from(base64, 'base64'), args.overwrite) : {};
  return {info, view: args.view, size: args.size, png: base64, ...out};
});

register('export_model', 'Use Blockbench codecs to export .glb, .gltf or Minecraft geometry .json (java_block or bedrock only). Minecraft textures are separate.', {
  file, output: name, scale: z.number().positive().max(10000).default(16).describe('Model units per glTF unit'), overwrite
}, async args => {
  const kind = args.output.split('.').pop().toLowerCase();
  if (!['glb', 'gltf', 'json'].includes(kind)) throw Error('Choose .glb, .gltf or .json.');
  local(args.output, kind);
  const {info, content, base64} = await invoke('export_model', {...args, kind});
  const bytes = base64 ? Buffer.from(base64, 'base64') : Buffer.from(content);
  if (kind === 'glb') {
    if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(8) !== bytes.length) throw Error('Invalid GLB output');
  } else JSON.parse(content);
  return {info, ...await save(args.output, kind, bytes, args.overwrite)};
});

server.server.onclose = () => shutdown().catch(console.error);
await server.connect(new StdioServerTransport());
