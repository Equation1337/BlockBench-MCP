// Original example: a little workshop assistant. No GUI, no edits to the desktop session.
import { connect, call } from './client.mjs';
import assert from 'node:assert/strict';
const client = await connect(process.argv.includes('--installed'));
const run = (name, args) => call(client, name, args);
const cubes = [], groups = [];
const gold = '#ffad29', sun = '#ffd468', orange = '#ed692c', ink = '#15273c';
const steel = '#39536b', ice = '#72f8ee', cream = '#fff1cd', pink = '#ff7354';
function part(name, origin) {
  groups.push({name,origin});
  // Define each voxel by its center and dimensions, in Blockbench coordinates.
  return (id, color, x,y,z, w,h,d) => cubes.push({
    name: name + '_' + id, parent: name, color,
    from: [x-w/2,y-h/2,z-d/2], to: [x+w/2,y+h/2,z+d/2]
  });
}
for (const s of [-1,1]) {
  const foot = part('boot' + (s < 0 ? 'L' : 'R'), [2.18*s,4,0]);
  foot('sole',ink,2.18*s,.4,.45,3.7,.8,5.4);
  foot('shell',cream,2.18*s,1.55,.45,3.7,1.5,5.4);
  foot('toe',gold,2.18*s,2.38,1.95,3.5,.52,2.3);
  foot('joint',steel,2.18*s,3,0,2.4,1.6,2.65);
}
const body = part('chassis',[0,4,0]);
body('waist',ink,0,4,0,7,1.4,4.6);
body('case',gold,0,7,0,8.2,5.2,5.2);
body('collar',cream,0,9.7,0,7.5,.75,4.8);
body('neck',steel,0,10.6,0,4.5,1.3,3);
body('panel',cream,0,7,2.65,5.9,3.4,.45);
body('gauge',ink,0,7,2.94,4.5,1.7,.28);
for (let i=0; i<3; i++) body('light'+i,ice,-1.3+1.3*i,7,3.12,.93,1.05,.16);
const head = part('head',[0,11,0]);
head('case',gold,0,15.15,0,12.4,7.7,8.4);
head('lid',sun,0,19.26,0,11.2,.54,7.1);
head('chin',orange,0,11.15,0,11.1,.55,7.8);
head('rim',cream,0,15.2,4.2,11.65,6.8,.6);
head('display',ink,0,15.2,4.56,10.8,5.9,.49);
for (const s of [-1,1]) {
  head('ear'+s,steel,6.6*s,15,0,1,4,4.2);
  head('cap'+s,cream,7.4*s,15,0,.85,3.45,3.6);
  head('lamp'+s,orange,7.9*s,15,0,.35,2.1,2.15);
  head('eye'+s,ice,2.64*s,15.88,4.86,1.28,2.3,.2);
  head('glint'+s,cream,2.64*s-.2,16.48,5,.56,.62,.12);
  head('blush'+s,pink,3.78*s,14.1,4.86,1.1,.55,.22);
  head('corner'+s,ice,.86*s,14.24,4.86,.43,.49,.21);
}
head('smile',ice,0,13.85,4.86,1.45,.43,.2);
head('base',steel,-3.4,19.8,-.4,2.1,.8,2.1);
head('post',ink,-3.4,21,-.4,.65,1.8,.65);
head('beacon',pink,-3.4,22.35,-.4,1.85,1.85,1.85);
const rest = part('armL',[-4,8,0]);
rest('joint',steel,-4.8,8,0,1.6,2.3,2.3);
rest('sleeve',orange,-5.9,6.9,0,2.4,4,3);
rest('cuff',ink,-5.9,4.8,0,2.2,.8,2.6);
rest('hand',cream,-5.9,3.65,0,2.6,1.9,2.85);
const wave = part('armR',[4,8,0]);
wave('joint',steel,5.3,8,0,2.4,2.3,2.3);
wave('sleeve',orange,7.3,8,0,3.3,2.9,3.1);
wave('elbow',ink,9.1,8.3,0,2.5,2.6,2.6);
wave('arm',gold,9.8,10.5,0,2.8,3.1,3.25);
wave('cuff',steel,9.8,12.3,0,2.4,1.2,2.4);
wave('palm',cream,9.8,13.75,0,3.25,2.1,1.9);
wave('thumb',cream,8.25,13.9,1,.92,1.8,1.15);
for (let i=0;i<3;i++) wave('finger'+i,cream,8.65+1.15*i,15.5,0,.91,i===1?2.5:1.93,1.62);

const file = 'Pip.bbmodel', overwrite = process.argv.includes('--overwrite');
try {
  console.log('Engine', await run('status'));
  const created = await run('create_project', {file, groups, cubes, overwrite});
  console.log('Created',created);
  const loaded = await run('inspect_project',{file,limit:128});
  assert.equal(loaded.sha256,created.sha256);
  assert.equal(loaded.info.cubes,cubes.length);
  console.log('Reopened', loaded.info);
  console.log('Preview', await run('preview',{file, output:'Pip.png',size:640,overwrite}));
  console.log('Exported', await run('export_model',{file, output:'Pip.glb',overwrite}));
} finally {
  await client.close();
}
