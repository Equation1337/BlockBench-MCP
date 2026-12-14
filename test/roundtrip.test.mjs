import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect, call } from '../scripts/client.mjs';

test('stdio ↔ offline Blockbench', {timeout: 180000}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bb-test-'));
  t.after(() => rm(dir, {recursive: true, force: true, maxRetries: 3}));
  const client = await connect(process.env.BB_TEST_INSTALLED === '1', {BB_MODELS_DIR: dir});
  t.after(() => client.close());
  const run = (name, args) => call(client, name, args);
  const file = '灯塔.bbmodel';
  const cube = {name: 'body', from: [0, 0, 0], to: [4, 5, 6], color: '#4488cc'};
  await t.test('tool discovery and WebGL', async () => {
    const tools = (await client.listTools()).tools;
    assert.equal(tools.length, 7);
    const status = await run('status');
    assert.equal(status.version, '5.2.4');
    assert.ok(status.webgl && status.headless);
    assert.equal(status.models_dir, dir);
  });
  await t.test('path and extension constraints', async () => {
    for (const bad of ['../outside.bbmodel', 'x\\y.bbmodel', 'CON.bbmodel', 'X.js', 'a:b.bbmodel']) {
      await assert.rejects(run('create_project', {file: bad}), /plain/);
    }
  });
  await t.test('create, save, list and reopen in a fresh context', async () => {
    const result = await run('create_project', {file, groups: [{name:'root'}, {name:'lamp',parent:'root'}],
      cubes: [{...cube, parent:'lamp'}, {...cube, name: 'temporary'}]});
    assert.equal(result.info.groups, 2);
    assert.equal(result.info.cubes, 2);
    assert.equal(result.info.textures, 1);
    assert.deepEqual((await run('list_projects')).files, [file]);
    const opened = await run('inspect_project', {file});
    assert.equal(opened.sha256, result.sha256);
    const body = opened.nodes.find(n => n.name === 'body');
    assert.equal(body.parent, opened.nodes.find(n => n.name === 'lamp').id);
    assert.deepEqual(body.to, cube.to);
    assert.deepEqual(body.textures, ['solid_4488cc.png']);
  });
  await t.test('no silent overwrite, no partial write on an invalid edit', async () => {
    const path = join(dir, file);
    const before = await readFile(path);
    await assert.rejects(run('create_project', {file}), /exists/);
    await assert.rejects(run('edit_project', {file, remove:['body']}), /overwrite/);
    await assert.rejects(run('edit_project', {file, overwrite:true, remove:['body','missing']}), /not found/);
    await assert.rejects(run('edit_project', {file, overwrite:true, expected_sha256:'0'.repeat(64), remove:['body']}), /changed/);
    assert.deepEqual(await readFile(path), before);
  });
  await t.test('save as, update, delete, embed and render', async () => {
    const output = 'edited.bbmodel';
    const updated = await run('edit_project', {file, output, remove:['temporary'],
      update:[{id:'body', name:'head', to:[7,8,9], color:'#11bb99', rotation:[0,20,0]}]});
    assert.equal(updated.info.cubes, 1);
    const opened = await run('inspect_project', {file:output});
    assert.deepEqual(opened.nodes.find(n => n.name === 'head').to, [7,8,9]);
    const png = await client.callTool({name:'preview', arguments:{file:output, output:'view.png', size:256}});
    assert.equal(png.content[1]?.mimeType, 'image/png', png.content[0].text);
    const image = await readFile(join(dir, 'view.png'));
    assert.deepEqual(image, Buffer.from(png.content[1].data, 'base64'));
    assert.equal(image.readUInt32BE(16), 256);
    assert.equal(image.readUInt32BE(20), 256);
    const edited = await run('edit_project', {file:output, overwrite:true, expected_sha256:opened.sha256,
      textures:['view.png'], cubes:[{name:'tile',from:[0,0,0],to:[1,1,1],texture:'view.png'}]});
    assert.equal(edited.info.cubes, 2);
    assert.notEqual(edited.sha256, opened.sha256);
  });
  await t.test('glTF and GLB export', async () => {
    const gltf = await run('export_model', {file,output:'model.gltf'});
    const scene = JSON.parse(await readFile(gltf.path));
    assert.equal(scene.asset.version, '2.0');
    assert.ok(scene.meshes.length);
    const glb = await run('export_model', {file,output:'model.glb'});
    const bytes = await readFile(glb.path);
    assert.equal(bytes.readUInt32LE(4), 2);
    assert.equal(bytes.readUInt32LE(8), bytes.length);
  });
  for (const format of ['java_block','bedrock']) {
    await t.test(format + ' geometry export', async () => {
      const f = format + '.bbmodel';
      await run('create_project', {file:f,format,identifier:'smoke_test',cubes:[cube]});
      const json = await run('export_model', {file:f, output:format+'.json'});
      const data = JSON.parse(await readFile(json.path));
      if (format === 'java_block') assert.deepEqual(data.elements[0].to, cube.to);
      else {
        const geometry = data['minecraft:geometry'][0];
        assert.equal(geometry.description.identifier, 'geometry.smoke_test');
        assert.deepEqual(geometry.bones[0].cubes[0].size, cube.to);
      }
    });
  }
});
