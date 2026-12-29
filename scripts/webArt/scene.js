// El valle de la portada: castillo, pueblo y bosque con los modelos de KayKit Medieval Hexagon Pack,
// sobre un terreno y unas montañas generados aquí. Sale sin cielo: lo pinta render.mjs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const W = 2400;
const H = 1200;
/** Loma del castillo: centro y altura. */
const CASTLE = { x: -10.4, z: -8, y: 2.7 };

/** Generador con semilla: el valle sale igual cada vez. */
let seed = 7;
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (a, b) => a + random() * (b - a);

const loader = new GLTFLoader();
const models = {};
async function model(name) {
  if (!models[name]) {
    models[name] = (await loader.loadAsync(`/packs/medieval/${name}.gltf`)).scene;
    models[name].traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.material = o.material.clone();
      o.material.roughness = 1;
      if (name.startsWith('tree')) o.material.color.set(0x9a9c86);
    });
  }
  return models[name].clone();
}

// ---------- Terreno ----------

const hill = (x, z, cx, cz, radius, height) => height * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / radius ** 2);
function ground(x, z) {
  const wild =
    0.35 * Math.sin(x * 0.35 + 1) * Math.cos(z * 0.3) +
    hill(x, z, 13, -12, 9, 2.6) + hill(x, z, 26, -4, 9, 3) + hill(x, z, -27, -6, 9, 3) + hill(x, z, 2, -24, 12, 2) + hill(x, z, -2, 2, 7, -0.5);
  const far = Math.hypot(x - CASTLE.x, (z - CASTLE.z) * 1.1);
  return THREE.MathUtils.lerp(CASTLE.y, wild, THREE.MathUtils.smoothstep(far, 4.6, 10.5));
}
/** Camino que baja de la puerta del castillo: su centro a cada altura del valle. */
const road = (z) => CASTLE.x + 1.2 + (z - CASTLE.z) * 0.33 + Math.sin(z * 0.5) * 0.9;

/** Malla de caras planas con el color de cada cara según `paint`. */
function facets(geometry, paint) {
  const flat = geometry.toNonIndexed();
  const p = flat.attributes.position;
  const colors = [];
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    c.set(paint(p.getX(i), (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, p.getZ(i))).offsetHSL(between(-0.007, 0.007), 0, between(-0.018, 0.018));
    for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
  }
  flat.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  flat.computeVertexNormals();
  const mesh = new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  mesh.receiveShadow = true;
  return mesh;
}
function surface(width, depth, nx, nz, height, paint, z) {
  const g = new THREE.PlaneGeometry(width, depth, nx, nz).rotateX(-Math.PI / 2).translate(0, 0, z);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  return facets(g, paint);
}

/** Cordillera afilada; por encima de `snow` hay nieve. */
function range(z, height, width, k, snow, color) {
  const wave = (x, f) => Math.abs((((x * f) % 2) + 2) % 2 - 1);
  const shape = (x, zz) => {
    const d = zz - z;
    const crest = height * (0.42 + 0.58 * (0.6 * wave(x + z, k) + 0.4 * wave(x * 1.7 + 9, k * 1.6))) * (0.92 + 0.16 * wave(x, k * 5.3));
    return crest * Math.max(0, 1 - Math.abs(d) / 12) ** 0.85 + Math.sin(x * 1.3 + d * 1.9) * 0.5 - 1.5;
  };
  return surface(width, 26, 120, 14, shape, (_x, y) => (y > snow ? 0xe9e4d6 : color), z);
}

// ---------- Escena ----------

export async function render(save) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x587274, 30, 120);
  const put = async (name, x, z, scale = 1, turn = 0, y = ground(x, z)) => {
    const m = await model(name);
    m.position.set(x, y, z);
    m.scale.setScalar(scale);
    m.rotation.y = turn;
    scene.add(m);
  };

  scene.add(surface(150, 110, 260, 190, ground, (x, _y, z) => (Math.abs(x - road(z)) < 0.62 && z > CASTLE.z + 3 ? 0x747052 : 0x5f7a4a), -28));
  scene.add(range(-74, 17, 210, 0.052, 11.5, 0x55656a), range(-50, 9.5, 180, 0.083, Infinity, 0x4c6350));

  // Castillo dentro de su muralla.
  await put('building_castle_yellow', CASTLE.x, CASTLE.z, 1.35, 0.25);
  const RING = 2.95;
  const SIDES = 10;
  for (let i = 0; i < SIDES; i++) {
    const a = (i / SIDES) * Math.PI * 2 + 0.25;
    await put(i === 0 ? 'wall_straight_gate' : 'wall_straight', CASTLE.x + Math.sin(a) * RING, CASTLE.z + Math.cos(a) * RING, 0.96, a, CASTLE.y - 0.02);
    const b = a + Math.PI / SIDES;
    if (i % 2 === 0 || i === SIDES - 1) await put('building_tower_A_yellow', CASTLE.x + Math.sin(b) * (RING + 0.25), CASTLE.z + Math.cos(b) * (RING + 0.25), 0.95, b, CASTLE.y - 0.05);
  }
  // Pueblo y campamento, con posiciones desde el castillo.
  const TOWN = [
    ['building_home_A_yellow', 5.6, 3.4, 0.95, 0.5], ['building_tavern_yellow', 7.2, 2, 1, -0.3], ['building_home_B_yellow', 7.6, 4.6, 0.95, 0.9],
    ['building_church_yellow', 9.4, 1.4, 1.1, -0.4], ['building_blacksmith_yellow', 9.8, 4, 0.95, -0.5], ['building_market_yellow', 5.8, 6, 0.9, 0.2],
    ['building_home_A_yellow', -5.4, 3.6, 0.95, -0.4], ['building_home_B_yellow', -6.8, 2, 0.95, 0.4], ['tent', 3.2, 6.6, 1.4, 0.4], ['tent', 1.6, 8, 1.4, -0.3],
  ];
  for (const [name, dx, dz, scale, turn] of TOWN) await put(name, CASTLE.x + dx, CASTLE.z + dz, scale, turn);
  await put('building_tower_B_yellow', 15.5, -11, 1.6, 0.4);
  await put('building_tower_B_yellow', 27, -5, 1.5);

  // Bosque: denso al fondo y a los lados, abierto delante del castillo, en el pueblo y en el camino.
  for (let i = 0; i < 760; i++) {
    const x = between(-48, 48);
    const z = between(-38, 10);
    const edge = Math.abs(x - 2) / 40;
    const town = Math.abs(x - (CASTLE.x + 7.6)) < 4 && Math.abs(z - (CASTLE.z + 4)) < 4;
    const front = Math.hypot(x - CASTLE.x, z - CASTLE.z) < 5.4 || (Math.abs(x - CASTLE.x) < 5 && z > CASTLE.z) || Math.abs(x - road(z)) < 1.6;
    if (town || front || (z > -6 && random() > edge * edge * 3.2 + 0.05)) continue;
    await put(random() < 0.35 ? 'tree_single_B' : 'tree_single_A', x, z, between(1.3, 2.6), between(0, 6));
  }
  for (let i = 0; i < 40; i++) {
    const x = between(-25, 25);
    const z = between(-16, 8);
    if (Math.hypot(x - CASTLE.x, z - CASTLE.z) > 6) await put('rock_single_C', x, z, between(1.5, 3.7), between(0, 6));
  }

  // Atardecer desde atrás a la derecha, y fuegos en la puerta, el pueblo y el campamento.
  scene.add(new THREE.HemisphereLight(0x86a9b8, 0x2b2a1c, 1));
  const sun = new THREE.DirectionalLight(0xffb163, 4.2);
  sun.position.set(30, 13, -10);
  sun.target.position.set(CASTLE.x + 6, 2, CASTLE.z);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(4096);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 30, bottom: -30, near: 1, far: 110 });
  const sky = new THREE.DirectionalLight(0x9cc4d8, 0.9);
  sky.position.set(-10, 12, 24);
  scene.add(sun, sun.target, sky);
  for (const [dx, y, dz, power] of [[1.2, 4.3, 4.6, 7], [6.6, 2, 4.6, 9], [9, 2, 3.6, 8], [0.4, 6.1, 2.4, 6], [2.4, 1.4, 7.2, 6]]) {
    const fire = new THREE.PointLight(0xffa44a, power, 9, 1.8);
    fire.position.set(CASTLE.x + dx, y, CASTLE.z + dz);
    scene.add(fire);
  }

  const camera = new THREE.PerspectiveCamera(39, W / H, 0.1, 260);
  camera.position.set(0, 5, 27);
  camera.lookAt(0, 10.3, -8);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.render(scene, camera);
  await save('valley', renderer.domElement);
}
