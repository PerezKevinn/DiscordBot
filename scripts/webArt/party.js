// Los cuatro personajes de la party, uno por rol, con los modelos de KayKit Adventurers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Qué lleva a la vista cada uno, en qué postura (animación y momento), su giro y el color de la luz de borde. */
const CAST = [
  { out: 'stopper', file: 'Knight', show: ['1H_Sword', 'Rectangle_Shield', 'Knight_Helmet', 'Knight_Cape'], anim: 'Blocking', at: 0.4, turn: 0.35, rim: 0xe8b04a },
  { out: 'healer', file: 'Mage', show: ['2H_Staff', 'Mage_Hat', 'Mage_Cape'], anim: 'Spellcasting', at: 0.3, turn: -0.25, rim: 0xffe29a },
  { out: 'grail', file: 'Barbarian', show: ['Barbarian_Hat', 'Barbarian_Cape'], hold: 'staff', anim: '2H_Melee_Idle', at: 0.2, turn: 0.35, rim: 0x5cc7d8 },
  { out: 'dps', file: 'Rogue', show: ['Knife', 'Knife_Offhand', 'Rogue_Cape'], anim: '1H_Melee_Attack_Slice_Diagonal', at: 0.12, turn: 0.35, rim: 0xe0524b },
];
const W = 960;
const H = 1120;
const GEAR = /Sword|Shield|Axe|Mug|Hat|Cape|Helmet|Spellbook|Wand|Staff|Knife|Crossbow|Throwable/;

export async function render(save) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  const loader = new GLTFLoader();
  for (const who of CAST) {
    const { scene: body, animations } = await loader.loadAsync(`/packs/personajes/${who.file}.glb`);
    let hand;
    body.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.receiveShadow = true;
        o.frustumCulled = false;
        // Cada modelo trae todas sus armas en las manos: se dejan solo las de su rol.
        if (GEAR.test(o.name)) o.visible = who.show.includes(o.name);
      }
      if (/^handslot\.?r$/.test(o.name)) hand = o;
    });
    if (who.hold) hand.add((await loader.loadAsync(`/packs/personajes/${who.hold}.gltf`)).scene);
    const clip = THREE.AnimationClip.findByName(animations, who.anim);
    const mixer = new THREE.AnimationMixer(body);
    mixer.clipAction(clip).play();
    mixer.setTime(who.at * clip.duration);
    body.rotation.y = who.turn;

    const scene = new THREE.Scene();
    scene.add(body, new THREE.HemisphereLight(0xbfd9e6, 0x2a2016, 1.5));
    const key = new THREE.DirectionalLight(0xffe2b0, 3.2);
    key.position.set(3, 5, 5);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(2048);
    key.shadow.bias = -0.0008;
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 4, bottom: -1 });
    scene.add(key);
    for (const [x, y, power] of [[-4, 3, 5], [4, 2, 2.5]]) {
      const rim = new THREE.DirectionalLight(who.rim, power);
      rim.position.set(x, y, -4);
      scene.add(rim);
    }
    const camera = new THREE.PerspectiveCamera(24, W / H, 0.1, 50);
    camera.position.set(0, 1.5, 8.2);
    camera.lookAt(0, 1.28, 0);
    renderer.render(scene, camera);
    await save(who.out, renderer.domElement);
  }
}
