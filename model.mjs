// This whole function runs inside the official web build. Inputs are structured
// values, never JavaScript from the MCP client. Each call starts with an empty tab.
export async function modelOperation({action, args, model, images}) {
  const version = Blockbench.version;
  if (action === 'status') {
    return {version, headless: true, engine: 'Blockbench Web', webgl: !!MediaPreview.renderer.getContext(),
      formats: ['free', 'java_block', 'bedrock'].filter(id => Formats[id]),
      codecs: Object.keys(Codecs).filter(id => ['project', 'gltf', 'bedrock', 'java_block'].includes(id))};
  }
  if (model) {
    Codecs.project.load(model, {path: args.file, no_file: true});
  } else {
    newProject(Formats[args.format]);
    Project.name = args.file.slice(0, -8);
    Project.model_identifier = args.identifier || Project.name.replace(/[^\w.-]/g, '_');
    Project.texture_width = args.texture_size;
    Project.texture_height = args.texture_size;
  }

  function find(items, id, type) {
    const exact = items.find(item => item.uuid === id);
    if (exact) return exact;
    const matches = items.filter(item => item.name === id);
    if (matches.length !== 1) throw Error(type + ' "' + id + '": ' +
      (matches.length ? 'ambiguous name; use a UUID' : 'not found'));
    return matches[0];
  }

  function texture(name, data) {
    if (Format.single_texture && Texture.all.length) throw Error('This format uses one shared texture.');
    if (Texture.all.some(t => t.name === name)) throw Error('Duplicate texture: ' + name);
    return new Texture({name}).fromDataURL(data).add(false);
  }

  function solid(hex) {
    const name = 'solid_' + hex.slice(1).toLowerCase() + '.png';
    const existing = Texture.all.find(t => t.name === name);
    if (existing) return existing;
    const tile = document.createElement('canvas');
    tile.width = tile.height = 16;
    const ctx = tile.getContext('2d');
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, 16, 16);
    return texture(name, tile.toDataURL('image/png'));
  }

  function change(data, cube) {
    const {parent, color, texture: texName, uv, ...fields} = data;
    if (color && texName) throw Error('Choose color or texture, not both.');
    const from = fields.from ?? cube.from;
    const to = fields.to ?? cube.to;
    if (from.some((v, i) => v >= to[i])) throw Error('Require from < to on all axes: ' + (fields.name ?? cube.name));
    const group = parent ? find(Group.all, parent, 'Group') : null;
    if (!cube) {
      fields.origin ??= from.map((v, i) => (v + to[i]) / 2);
      cube = new Cube(fields);
      if (group) cube.addTo(group);
      cube.init();
    } else {
      cube.extend(fields);
      if (group) cube.addTo(group);
    }
    const tex = color ? solid(color) : texName ? find(Texture.all, texName, 'Texture') : null;
    if (tex || uv) {
      cube.box_uv = false;
      for (const face of Object.values(cube.faces)) {
        if (tex) face.texture = tex.uuid;
        face.uv = uv ? uv.slice() : [0, 0, Project.texture_width, Project.texture_height];
      }
    }
  }

  const writing = action === 'create_project' || action === 'edit_project';
  if (writing) {
    for (const img of images) texture(img.name, img.data);
    for (const {parent, ...fields} of args.groups ?? []) {
      const group = new Group(fields);
      if (group.name !== fields.name) throw Error('Invalid group name for this format: ' + fields.name);
      if (Group.all.some(g => g.name === group.name)) throw Error('Duplicate group: ' + group.name);
      if (parent) group.addTo(find(Group.all, parent, 'Group'));
      group.init();
    }
    for (const id of args.remove ?? []) find(Cube.all, id, 'Cube').remove();
    for (const {id, ...fields} of args.update ?? []) change(fields, find(Cube.all, id, 'Cube'));
    for (const data of args.cubes ?? []) change(data);
  }

  await Promise.all(Texture.all.map(async t => {
    if (t.img.src) await t.img.decode();
    if ((t.error || !t.img.naturalWidth) && writing) throw Error('Missing texture: ' + t.name);
  }));
  await new Promise(resolve => requestAnimationFrame(resolve));
  Canvas.updateAll();
  Canvas.scene.updateMatrixWorld(true);

  const info = {version, format: Format.id, name: Project.name, elements: Outliner.elements.length,
    groups: Group.all.length, cubes: Cube.all.length, textures: Texture.all.length};
  if (writing) {
    const content = Codecs.project.compile({bitmaps: true, absolute_paths: false});
    return {info, content};
  }
  if (action === 'inspect_project') {
    const parent = node => node.parent?.uuid || null;
    const nodes = [...Group.all, ...Outliner.elements].slice(args.offset, args.offset + args.limit);
    return {info, offset: args.offset, resolution: [Project.texture_width, Project.texture_height],
      nodes: nodes.map(n => ({
        id: n.uuid, name: n.name, type: n instanceof Group ? 'group' : n.type, parent: parent(n),
        origin: n.origin, rotation: n.rotation, visible: n.visibility,
        ...(n instanceof Cube ? {from: n.from, to: n.to,
          textures: [...new Set(Object.values(n.faces).map(f => f.getTexture()?.name).filter(Boolean))]} : {})
      })),
      textures: Texture.all.slice(0, 128).map(t => ({id: t.uuid, name: t.name, width: t.width, height: t.height})),
      animations: Animation.all.map(a => a.name).slice(0, 128)};
  }
  if (action === 'export_model') {
    if (!info.elements) throw Error('Empty project');
    if (args.kind === 'json') {
      if (!['java_block', 'bedrock'].includes(Format.id)) throw Error('JSON requires a java_block or bedrock project.');
      return {info, content: Codecs[Format.id].compile({})};
    }
    const binary = args.kind === 'glb';
    const data = await Codecs.gltf.compile({encoding: binary ? 'binary' : 'ascii', embed_textures: true, scale: args.scale});
    if (!binary) return {info, content: data};
    const reader = new FileReader();
    const encoded = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(new Blob([data]));
    });
    return {info, base64: encoded};
  }
  if (action !== 'preview') throw Error('Unknown operation');
  const direction = {
    iso: [1, 0.72, 1.35], front: [0, 0, 1], back: [0, 0, -1],
    top: [0, 1, 0], right: [1, 0, 0], left: [-1, 0, 0]
  }[args.view];
  // Fit projected points, including nested group transforms, not just unrotated cubes.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000000);
  if (args.view === 'top') camera.up.set(0, 0, -1);
  camera.position.fromArray(direction).normalize().multiplyScalar(100000);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const bounds = new THREE.Box3(), point = new THREE.Vector3();
  for (const node of Outliner.elements) {
    const mesh = node.mesh, pos = mesh?.geometry?.attributes.position;
    if (!pos || !node.visibility) continue;
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      bounds.expandByPoint(point);
    }
  }
  if (bounds.isEmpty()) throw Error('No visible geometry to render.');
  const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, 0.001) * 0.585;
  camera.left = center.x - radius;
  camera.right = center.x + radius;
  camera.top = center.y + radius;
  camera.bottom = center.y - radius;
  camera.near = Math.max(0.001, -bounds.max.z - 1);
  camera.far = -bounds.min.z + 1;
  camera.updateProjectionMatrix();
  MediaPreview.resize(args.size, args.size);
  let base64;
  Canvas.withoutGizmos(() => {
    MediaPreview.renderer.render(Canvas.scene, camera);
    base64 = MediaPreview.canvas.toDataURL('image/png').split(',')[1];
  });
  if (!base64) throw Error('Preview rendering failed.');
  return {info, base64};
}
