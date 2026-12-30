import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
const W = 844, H = 390;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc3e0);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W, H); renderer.setPixelRatio(2);
document.body.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(58, W / H, 1, 20000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a44, 1.7));
const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(300, 800, 400); scene.add(sun);
const road = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: 0x8a7a5e }));
road.rotation.x = -Math.PI / 2; road.position.y = 0; scene.add(road);
new GLTFLoader().load('./assets/scania-cab.glb', (g) => { scene.add(g.scene); window.__READY = true; },
  undefined, (e) => { window.__ERR = String(e); });
window.__shoot = (x, y, z, pitchDeg) => {
  const eye = new THREE.Vector3(x, y, z);
  const p = pitchDeg * Math.PI / 180;
  camera.position.copy(eye);
  camera.lookAt(eye.clone().add(new THREE.Vector3(0, Math.sin(p), Math.cos(p)).multiplyScalar(1000)));
  renderer.render(scene, camera);
  return true;
};
