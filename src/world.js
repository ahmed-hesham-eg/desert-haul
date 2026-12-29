import * as THREE from 'three';

const TILE_SAND = 7;      // metres per sand texture repeat
const TILE_ROAD = 4;      // metres per asphalt texture repeat
export const ROAD_LEN = 2000;
const ROAD_W = 8.4;
const SHOULDER = 2.0;

function loadTex(loader, url, o = {}) {
  return new Promise((resolve, reject) => {
    loader.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = o.aniso || 1;
      if (o.repeat) t.repeat.set(o.repeat[0], o.repeat[1]);
      if (o.onLoad) o.onLoad();
      resolve(t);
    }, undefined, reject);
  });
}

// Find the sun in an equirect sky image and read the horizon colour from it.
function analyseSky(img) {
  const W = 256, H = 128;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;

  let best = -1, bu = 0, bv = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      if (l > best) { best = l; bu = (x + 0.5) / W; bv = (y + 0.5) / H; }
    }
  }
  const phi = (0.5 - bv) * Math.PI;
  const theta = (bu - 0.5) * Math.PI * 2;
  const dir = new THREE.Vector3(
    Math.cos(phi) * Math.cos(theta),
    Math.sin(phi),
    Math.cos(phi) * Math.sin(theta)
  ).normalize();

  // per-row averages, then find the horizon as the sharpest vertical break
  const rows = [];
  for (let y = 0; y < H; y++) {
    let r = 0, g = 0, b = 0;
    for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    rows.push([r / W, g / W, b / W]);
  }
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  let hRow = Math.floor(H * 0.5), bestJump = -1;
  for (let y = Math.floor(H * 0.3) + 1; y < Math.floor(H * 0.8); y++) {
    const j = Math.abs(lum(rows[y + 1]) - lum(rows[y - 1]));
    if (j > bestJump) { bestJump = j; hRow = y; }
  }
  const band = rows[Math.max(0, hRow - 3)];
  const r = band[0], g = band[1], b = band[2], n = 1;
  const horizon = new THREE.Color(r / 255, g / 255, b / 255);
  return { dir, horizon, hRow };
}

export async function buildWorld(scene, renderer, onProgress) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loader = new THREE.TextureLoader();
  const group = new THREE.Group();
  scene.add(group);

  const rr = [ROAD_W / TILE_ROAD, (ROAD_LEN + 120) / TILE_ROAD];
  const [sky, aspD, aspN, aspA, sandD, sandN, sandR] = await Promise.all([
    loadTex(loader, './assets/sky.jpg', { srgb: true, aniso, onLoad: onProgress }),
    loadTex(loader, './assets/asp_d.webp', { srgb: true, aniso, repeat: rr, onLoad: onProgress }),
    loadTex(loader, './assets/asp_n.webp', { aniso, repeat: rr, onLoad: onProgress }),
    loadTex(loader, './assets/asp_a.webp', { aniso, repeat: rr, onLoad: onProgress }),
    loadTex(loader, './assets/sand_d.webp', { srgb: true, aniso, onLoad: onProgress }),
    loadTex(loader, './assets/sand_n.webp', { aniso, onLoad: onProgress }),
    loadTex(loader, './assets/sand_r.webp', { aniso, onLoad: onProgress }),
  ]);
  const assets = { sky, aspD, aspN, aspA, sandD, sandN, sandR };
  assets.sky.mapping = THREE.EquirectangularReflectionMapping;
  assets.sky.colorSpace = THREE.SRGBColorSpace;

  // ---- sky, sun, fog ----
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  let sunDir = new THREE.Vector3(0.5, 0.5, -0.7).normalize();
  let horizon = new THREE.Color(0xc9b79a);
  let hRowV = 0.5;
  {
    const info = analyseSky(assets.sky.image);
    horizon = info.horizon; hRowV = info.hRow / 128;
    // Re-aim the sun: rotate the panorama so the painted sun lands at a
    // flattering azimuth (behind-left of the driving direction), then light
    // the scene from that same direction so the sky and the shading agree.
    const srcTheta = Math.atan2(info.dir.z, info.dir.x);
    const targetTheta = -0.55;
    let shift = (srcTheta - targetTheta) / (Math.PI * 2);
    shift = shift - Math.floor(shift);
    assets.sky.dispose();
    const img = assets.sky.image;
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const c2 = cv.getContext('2d');
    const off = Math.round(shift * img.width);
    c2.drawImage(img, -off, 0);
    c2.drawImage(img, img.width - off, 0);
    const rot = new THREE.CanvasTexture(cv);
    rot.colorSpace = THREE.SRGBColorSpace;
    rot.mapping = THREE.EquirectangularReflectionMapping;
    rot.wrapS = THREE.RepeatWrapping;
    assets.sky = rot;
    const el = 0.34;
    sunDir.set(Math.cos(el) * Math.cos(targetTheta), Math.sin(el), Math.cos(el) * Math.sin(targetTheta)).normalize();
  }
  scene.environment = pmrem.fromEquirectangular(assets.sky).texture;
  scene.environmentIntensity = 1.0;
  scene.fog = new THREE.FogExp2(horizon.getHex(), 0.0013);

  // Softened sky for the dome: the photo is blurred so its clouds read as haze
  // instead of hard blobs, while the sharp copy stays as the environment map.
  let domeSky = assets.sky;
  if (assets.sky.image) {
    const w = 1024, h = 512;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const c = cv.getContext('2d');
    c.filter = 'blur(7px)';
    c.drawImage(assets.sky.image, 0, 0, w, h);
    const t = new THREE.CanvasTexture(cv);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.SRGBColorSpace;
    domeSky = t;
  }

  // Sky dome: the photo sky above the horizon, fading into the haze colour below it
  // so the horizon never shows a seam against the fogged ground.
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      skyMap: { value: domeSky },
      horizonV: { value: hRowV },
      hazeCol: { value: new THREE.Color(horizon) },
      sunDir: { value: sunDir },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D skyMap;
      uniform float horizonV;
      uniform vec3 hazeCol;
      uniform vec3 sunDir;
      varying vec3 vDir;
      const float PI = 3.14159265359;
      void main() {
        vec3 d = normalize(vDir);
        float u = atan(d.z, d.x) * 0.15915494 + 0.5;
        float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
        vec3 col = texture2D(skyMap, vec2(u, v)).rgb;
        float t = smoothstep(0.022, -0.004, v - horizonV);
        col = mix(col, hazeCol, t);
        float sd = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.74, 0.45) * pow(sd, 240.0) * 2.2;
        col += vec3(1.0, 0.68, 0.38) * pow(sd, 9.0) * 0.09;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(3500, 40, 20), skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -1;
  scene.add(skyDome);

  const sun = new THREE.DirectionalLight(0xfff3e2, 3.4);
  sun.position.copy(sunDir).multiplyScalar(140);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55; sc.near = 10; sc.far = 400;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.35;
  scene.add(sun);
  scene.add(sun.target);

  // ---- ground ----
  const sandMat = new THREE.MeshStandardMaterial({
    map: assets.sandD, normalMap: assets.sandN, roughnessMap: assets.sandR,
    roughness: 1, metalness: 0, envMapIntensity: 0.7, color: 0xd9c6a6,
  });
  const GSIZE = 4000, GSEG = 200;
  const gRepeat = GSIZE / TILE_SAND;
  assets.sandD.repeat.set(gRepeat, gRepeat);
  assets.sandN.repeat.set(gRepeat, gRepeat);
  assets.sandR.repeat.set(gRepeat, gRepeat);
  const gGeo = new THREE.PlaneGeometry(GSIZE, GSIZE, GSEG, GSEG);
  gGeo.rotateX(-Math.PI / 2);
  {
    const pos = gGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const mask = THREE.MathUtils.smoothstep(Math.abs(x), 35, 170);
      const h = mask * (
        7.0 * Math.sin(x * 0.0082 + 1.3) * Math.cos(z * 0.0071) +
        3.2 * Math.sin(x * 0.019 - 0.7) * Math.sin(z * 0.016 + 2.1) +
        1.2 * Math.sin((x * 0.8 + z) * 0.042 + 0.4) +
        0.3 * Math.sin((x - z * 0.7) * 0.095 + 1.9)
      );
      pos.setY(i, h);
    }
    gGeo.computeVertexNormals();
  }
  const ground = new THREE.Mesh(gGeo, sandMat);
  ground.position.z = ROAD_LEN * 0.5;
  ground.receiveShadow = true;
  group.add(ground);

  // ---- road ----
  const roadMat = new THREE.MeshStandardMaterial({
    map: assets.aspD, normalMap: assets.aspN,
    roughnessMap: assets.aspA, metalnessMap: assets.aspA,
    roughness: 1, metalness: 1, envMapIntensity: 0.5, color: 0xc9c6c2,
  });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, ROAD_LEN + 120), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.02, ROAD_LEN / 2 - 40);
  road.receiveShadow = true;
  group.add(road);

  // shoulders: slightly darker, flatter sand strips
  const shoulderMat = new THREE.MeshStandardMaterial({
    map: assets.sandD, normalMap: assets.sandN, roughnessMap: assets.sandR,
    roughness: 1, metalness: 0, color: 0xd3b791, envMapIntensity: 0.7,
  });
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(SHOULDER, ROAD_LEN + 120), shoulderMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(s * (ROAD_W / 2 + SHOULDER / 2), 0.012, ROAD_LEN / 2 - 40);
    sh.receiveShadow = true;
    group.add(sh);
  }

  // ---- scrub and rocks along the verge ----
  {
    const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    const bushGeo = new THREE.IcosahedronGeometry(0.62, 0);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x6a6638, roughness: 1, metalness: 0, flatShading: true });
    const rockGeo = new THREE.DodecahedronGeometry(0.52, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a7a63, roughness: 1, metalness: 0, flatShading: true });
    const N = 260;
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, N);
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, N);
    bushes.castShadow = false; rocks.castShadow = false;
    bushes.receiveShadow = true; rocks.receiveShadow = true;
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      for (const [mesh, salt, base] of [[bushes, 1.7, 0.85], [rocks, 9.3, 0.45]]) {
        const side = hash(i * 2.3 + salt) > 0.5 ? 1 : -1;
        const along = hash(i * 3.7 + salt);
        const out = hash(i * 5.9 + salt);
        pos.set(side * (ROAD_W / 2 + SHOULDER + 1.5 + out * 30), 0, -30 + along * (ROAD_LEN + 60));
        const s = base * (0.45 + hash(i * 7.1 + salt) * 1.5);
        scl.set(s, s * (0.6 + hash(i * 11.3 + salt) * 0.7), s);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(i * 13.7 + salt) * Math.PI * 2);
        mtx.compose(pos, q, scl);
        mesh.setMatrixAt(i, mtx);
      }
    }
    bushes.instanceMatrix.needsUpdate = true;
    rocks.instanceMatrix.needsUpdate = true;
    group.add(bushes, rocks);
  }

  // lane markings painted onto one long strip: worn edges, uneven coverage,
  // plus the darker polished bands where the wheels run
  const markTex = (() => {
    const W = 256, H = 1024;                 // 8.4 m wide, 32 m long per tile
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const px = (xm) => ((xm + ROAD_W / 2) / ROAD_W) * W;
    const band = (xm, wm, style) => {
      const w = (wm / ROAD_W) * W;
      c.fillStyle = style;
      c.fillRect(px(xm) - w / 2, 0, w, H);
    };
    for (const x of [-3.0, -1.2, 1.2, 3.0]) band(x, 0.62, 'rgba(0,0,0,0.16)');
    const paint = (xm, wm, y0, y1) => {
      const w = Math.max(2, (wm / ROAD_W) * W);
      c.fillStyle = 'rgba(232,226,210,0.95)';
      c.fillRect(px(xm) - w / 2, y0, w, y1 - y0);
    };
    const mToPx = H / 32;
    paint(-(ROAD_W / 2 - 0.30), 0.13, 0, H);
    paint(ROAD_W / 2 - 0.30, 0.13, 0, H);
    for (const st of [0, 12, 24]) paint(0, 0.15, st * mToPx, (st + 3.2) * mToPx);
    // wear: nibble the paint so the lines look laid down, not drawn
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 5200; i++) {
      c.globalAlpha = Math.random() * 0.5;
      c.beginPath();
      c.arc(Math.random() * W, Math.random() * H, Math.random() * 1.6 + 0.2, 0, 6.283);
      c.fill();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    t.repeat.set(1, (ROAD_LEN + 120) / 32);
    return t;
  })();
  const marks = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_W, ROAD_LEN + 120),
    new THREE.MeshStandardMaterial({
      map: markTex, transparent: true, roughness: 0.7, metalness: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    })
  );
  marks.rotation.x = -Math.PI / 2;
  marks.position.set(0, 0.026, ROAD_LEN / 2 - 40);
  marks.renderOrder = 1;
  group.add(marks);
  const m = new THREE.Matrix4();

  // ---- roadside posts (every 100 m, both sides) ----
  const postGeo = new THREE.BoxGeometry(0.11, 0.9, 0.11);
  postGeo.translate(0, 0.45, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.7 });
  const nPost = Math.floor(ROAD_LEN / 100) * 2;
  const posts = new THREE.InstancedMesh(postGeo, postMat, nPost);
  posts.castShadow = true;
  const reflGeo = new THREE.BoxGeometry(0.13, 0.16, 0.13);
  reflGeo.translate(0, 0.82, 0);
  const reflMat = new THREE.MeshStandardMaterial({ color: 0xc0331f, roughness: 0.5, emissive: 0x3a0a04 });
  const refl = new THREE.InstancedMesh(reflGeo, reflMat, nPost);
  let pi = 0;
  for (let z = 0; z <= ROAD_LEN; z += 100) {
    for (const s of [-1, 1]) {
      m.makeTranslation(s * (ROAD_W / 2 + 1.35), 0, z);
      posts.setMatrixAt(pi, m);
      refl.setMatrixAt(pi, m);
      pi++;
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  refl.instanceMatrix.needsUpdate = true;
  group.add(posts, refl);

  // ---- power line on the left ----
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 9.4, 7);
  poleGeo.translate(0, 4.7, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 0.85 });
  const armGeo = new THREE.BoxGeometry(2.6, 0.13, 0.13);
  armGeo.translate(0, 8.5, 0);
  const nPole = Math.floor(ROAD_LEN / 65) + 2;
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, nPole);
  const arms = new THREE.InstancedMesh(armGeo, poleMat, nPole);
  poles.castShadow = true;
  const poleX = -(ROAD_W / 2 + 9);
  for (let i = 0; i < nPole; i++) {
    m.makeTranslation(poleX, 0, i * 65);
    poles.setMatrixAt(i, m);
    arms.setMatrixAt(i, m);
  }
  poles.instanceMatrix.needsUpdate = true;
  arms.instanceMatrix.needsUpdate = true;
  group.add(poles, arms);

  // wires with a little sag
  const wirePts = [];
  const sag = (t) => 8.4 - 0.55 * Math.sin(Math.PI * t);
  for (let i = 0; i < nPole - 1; i++) {
    const z0 = i * 65, z1 = (i + 1) * 65;
    for (const off of [-0.9, 0.9]) {
      const segs = 6;
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs, t1 = (k + 1) / segs;
        wirePts.push(poleX + off, sag(t0), z0 + (z1 - z0) * t0);
        wirePts.push(poleX + off, sag(t1), z0 + (z1 - z0) * t1);
      }
    }
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
  group.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x2a241d, transparent: true, opacity: 0.75 })));

  // ---- rocks ----
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  {
    const p = rockGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = 0.72 + 0.5 * Math.random();
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.75, p.getZ(i) * s);
    }
    rockGeo.computeVertexNormals();
  }
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xb2966f, roughness: 0.95, metalness: 0, flatShading: true });
  const nRock = 240;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, nRock);
  rocks.castShadow = true;
  const q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  for (let i = 0; i < nRock; i++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * (11 + Math.pow(Math.random(), 0.6) * 260);
    const z = -60 + Math.random() * (ROAD_LEN + 140);
    const s = 0.3 + Math.pow(Math.random(), 2.4) * 1.9;
    v3.set(x, s * 0.25, z);
    q.setFromEuler(new THREE.Euler(Math.random() * 0.5, Math.random() * 6.28, Math.random() * 0.5));
    s3.set(s, s, s);
    m.compose(v3, q, s3);
    rocks.setMatrixAt(i, m);
  }
  rocks.instanceMatrix.needsUpdate = true;
  group.add(rocks);

  // ---- end of the road ----
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 32;
  const cx = cv.getContext('2d');
  for (let i = 0; i < 16; i++) {
    cx.fillStyle = i % 2 ? '#e6e0d2' : '#b8331f';
    cx.fillRect(i * 16, 0, 16, 32);
  }
  const stripe = new THREE.CanvasTexture(cv);
  stripe.colorSpace = THREE.SRGBColorSpace;
  const barrier = new THREE.Mesh(
    new THREE.BoxGeometry(ROAD_W + 1.5, 0.34, 0.22),
    new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6 })
  );
  barrier.position.set(0, 0.95, ROAD_LEN);
  barrier.castShadow = true;
  group.add(barrier);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1, 0.16), new THREE.MeshStandardMaterial({ color: 0x555049, roughness: 0.8 }));
    leg.position.set(s * (ROAD_W / 2 + 0.4), 0.5, ROAD_LEN);
    group.add(leg);
  }

  const sunWorld = new THREE.Vector3();
  return {
    sun, sunDir, horizon,
    update(truckPos, camPos) {
      sunWorld.copy(truckPos).addScaledVector(sunDir, 130);
      sun.position.copy(sunWorld);
      sun.target.position.copy(truckPos);
      sun.target.updateMatrixWorld();
      if (camPos) skyDome.position.copy(camPos);
    },
    dispose() { pmrem.dispose(); },
  };
}
