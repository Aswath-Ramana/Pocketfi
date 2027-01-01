import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Layers, RotateCcw, TrendingUp } from 'lucide-react';

type SceneMode = 'growth' | 'allocation' | 'exploded';

const _targetVec = new THREE.Vector3();
const _cameraRest = new THREE.Vector3(4.9, 3.6, 5.8);

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createLedgerCardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  // Dark brushed slate card face
  const grad = ctx.createLinearGradient(0, 0, 1024, 512);
  grad.addColorStop(0, '#0d1412');
  grad.addColorStop(1, '#080c0b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Hairline inner frame
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, 988, 476);

  // Subtle horizontal ruled ledger lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1.5;
  for (let y = 170; y <= 410; y += 60) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(968, y);
    ctx.stroke();
  }

  // Title & INR headline figure
  ctx.fillStyle = '#9ca3af';
  ctx.font = '500 24px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Projected Net Worth · FY 2026–36', 56, 78);

  ctx.fillStyle = '#f4f4f5';
  ctx.font = '700 74px "JetBrains Mono", monospace';
  ctx.fillText('₹42.0 L', 56, 152);

  ctx.fillStyle = '#34d399';
  ctx.font = '600 30px "JetBrains Mono", monospace';
  ctx.fillText('+₹1.33 L / mo  ·  84% FIRE', 56, 224);

  // Crisp compound curve
  const points: [number, number][] = [
    [60, 420],
    [160, 404],
    [260, 388],
    [360, 360],
    [460, 338],
    [560, 296],
    [660, 268],
    [760, 222],
    [860, 178],
    [960, 126],
  ];

  // Fill under curve
  ctx.beginPath();
  ctx.moveTo(points[0][0], 446);
  points.forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.lineTo(points[points.length - 1][0], 446);
  ctx.closePath();
  const areaGrad = ctx.createLinearGradient(0, 120, 0, 446);
  areaGrad.addColorStop(0, 'rgba(16, 185, 129, 0.34)');
  areaGrad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
  ctx.fillStyle = areaGrad;
  ctx.fill();

  // Line stroke
  ctx.beginPath();
  points.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // Terminal marker
  const last = points[points.length - 1];
  ctx.beginPath();
  ctx.arc(last[0], last[1], 9, 0, Math.PI * 2);
  ctx.fillStyle = '#34d399';
  ctx.fill();

  // Footer labels
  ctx.fillStyle = '#71717a';
  ctx.font = '500 21px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Equity 58%  ·  Debt & EPF 29%  ·  Gold & Cash 13%', 56, 470);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function createGridPlateTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0d1211';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let i = 0; i <= size; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, size - 8, size - 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRoundedBox(w: number, h: number, d: number, r: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = w / 2;
  const hd = d / 2;
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.035,
    bevelSegments: 3,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export function HeroWealthScene3D() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<SceneMode>('growth');
  const pointerRef = useRef({ x: 0, y: 0 });
  const requestRenderRef = useRef<(() => void) | null>(null);

  const [mode, setMode] = useState<SceneMode>('growth');
  const [dockOpen, setDockOpen] = useState(true);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
    requestRenderRef.current?.();
  }, [mode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isSoftwareGl = detectSoftwareWebGL();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    const width = container.clientWidth || 560;
    const height = container.clientHeight || 420;
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x070a09, 0.045);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 60);
    camera.position.copy(_cameraRest);
    camera.lookAt(0, 0.65, 0);

    // Balanced studio lighting rig (warm key + cool hemi + emerald rim)
    const hemi = new THREE.HemisphereLight(0xd4e2e0, 0x0b0f0e, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.3);
    keyLight.position.set(6, 9, 6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    const sd = 5;
    keyLight.shadow.camera.left = -sd;
    keyLight.shadow.camera.right = sd;
    keyLight.shadow.camera.top = sd;
    keyLight.shadow.camera.bottom = -sd;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x10b981, 1.55);
    rimLight.position.set(-6, 4.5, -5);
    scene.add(rimLight);

    const root = new THREE.Group();
    scene.add(root);

    // Procedural textures
    const gridTex = createGridPlateTexture();
    const cardTex = createLedgerCardTexture();
    const shadowTex = createRadialShadowTexture();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    gridTex.anisotropy = maxAniso;
    cardTex.anisotropy = maxAniso;

    // Grounded soft contact shadow
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 5.8),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.62,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.22;
    root.add(shadowPlane);

    // 1. Primary architectural plinth
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x101614,
      metalness: 0.72,
      roughness: 0.32,
    });
    const plinthGeo = buildRoundedBox(4.35, 0.2, 2.95, 0.22);
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.18;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    root.add(plinth);

    // Top grid plate offset by >= 0.02 to prevent Z-fighting
    const plateMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      roughness: 0.65,
      metalness: 0.18,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(4.02, 2.64), plateMat);
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = 0.06;
    plate.receiveShadow = true;
    root.add(plate);

    // Machined brushed-metal bezel trim ring
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x26322f,
      metalness: 0.92,
      roughness: 0.22,
    });
    const trimGeo = buildRoundedBox(4.46, 0.045, 3.06, 0.25);
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.position.y = -0.2;
    root.add(trim);

    // 2. Rising financial monolith bars (10 compounding periods)
    const growthHeights = [0.42, 0.56, 0.72, 0.86, 1.08, 1.32, 1.54, 1.82, 2.16, 2.52];
    const allocHeights = [2.1, 1.4, 0.9, 1.85, 1.15, 0.78, 1.62, 1.35, 0.65, 1.05];
    const barMetals = [
      new THREE.MeshStandardMaterial({ color: 0x1b2421, metalness: 0.78, roughness: 0.28 }),
      new THREE.MeshStandardMaterial({ color: 0x059669, metalness: 0.35, roughness: 0.22 }),
      new THREE.MeshStandardMaterial({ color: 0x10b981, metalness: 0.25, roughness: 0.18 }),
      new THREE.MeshStandardMaterial({ color: 0x273531, metalness: 0.82, roughness: 0.24 }),
    ];

    const barsGroup = new THREE.Group();
    const bars: { mesh: THREE.Mesh; cap: THREE.Mesh; idx: number; baseX: number; baseZ: number }[] = [];
    const barGeo = new THREE.BoxGeometry(0.26, 1, 0.28);
    const capGeo = new THREE.BoxGeometry(0.268, 0.032, 0.288);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x6ee7b7,
      emissive: 0x10b981,
      emissiveIntensity: 0.55,
      metalness: 0.5,
      roughness: 0.18,
    });

    const spacing = 0.36;
    const startX = -((growthHeights.length - 1) * spacing) / 2;

    growthHeights.forEach((h, idx) => {
      const mat =
        idx >= 7 ? barMetals[2] : idx >= 4 ? barMetals[1] : idx % 2 === 0 ? barMetals[0] : barMetals[3];
      const mesh = new THREE.Mesh(barGeo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const baseX = startX + idx * spacing;
      const baseZ = 0.35 + (idx % 2 === 0 ? -0.06 : 0.18);
      mesh.scale.y = h;
      mesh.position.set(baseX, 0.06 + h / 2, baseZ);

      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(baseX, 0.06 + h + 0.016, baseZ);

      barsGroup.add(mesh);
      barsGroup.add(cap);
      bars.push({ mesh, cap, idx, baseX, baseZ });
    });
    root.add(barsGroup);

    // 3. Compounding trajectory arc tube floating cleanly over bars
    const curvePoints = growthHeights.map(
      (h, idx) => new THREE.Vector3(startX + idx * spacing, 0.22 + h, 0.35 + (idx % 2 === 0 ? -0.06 : 0.18))
    );
    const trendCurve = new THREE.CatmullRomCurve3(curvePoints);
    const tubeGeo = new THREE.TubeGeometry(trendCurve, 48, 0.022, 12, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 0.75,
      metalness: 0.3,
      roughness: 0.2,
    });
    const trendTube = new THREE.Mesh(tubeGeo, tubeMat);
    root.add(trendTube);

    // 4. Elevated frosted-edge glass ledger card panel
    const cardGroup = new THREE.Group();
    const cardBackGeo = buildRoundedBox(2.92, 0.055, 1.46, 0.1);
    const cardBackMat = new THREE.MeshPhysicalMaterial({
      color: 0x16211e,
      metalness: 0.55,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
    });
    const cardBack = new THREE.Mesh(cardBackGeo, cardBackMat);
    cardBack.rotation.x = Math.PI / 2;
    cardBack.position.z = -0.03;
    cardGroup.add(cardBack);

    const cardFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 1.38),
      new THREE.MeshBasicMaterial({ map: cardTex })
    );
    cardFace.position.z = 0.032;
    cardGroup.add(cardFace);

    cardGroup.position.set(-0.35, 1.86, -0.78);
    cardGroup.rotation.y = 0.12;
    cardGroup.rotation.x = -0.08;
    root.add(cardGroup);

    // 5. Layered glass allocation ring assembly (composite multi-part accent)
    const ringGroup = new THREE.Group();
    const ringOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.065, 20, 48, Math.PI * 1.18),
      new THREE.MeshStandardMaterial({ color: 0x10b981, metalness: 0.45, roughness: 0.2 })
    );
    const ringMid = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.065, 20, 32, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.7, roughness: 0.25 })
    );
    ringMid.rotation.z = Math.PI * 1.24;
    const ringSmall = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.065, 20, 20, Math.PI * 0.22),
      new THREE.MeshStandardMaterial({ color: 0x3f4e49, metalness: 0.8, roughness: 0.28 })
    );
    ringSmall.rotation.z = Math.PI * 1.81;

    ringGroup.add(ringOuter, ringMid, ringSmall);
    ringGroup.position.set(1.52, 1.15, -0.75);
    ringGroup.rotation.y = -0.32;
    root.add(ringGroup);

    // 6. Subtle orbital horizon ring framing plinth
    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.68, 0.011, 10, 96),
      new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.22 })
    );
    orbitRing.rotation.x = Math.PI / 2;
    orbitRing.position.y = 0.08;
    root.add(orbitRing);

    // Animation & render-on-demand scheduler
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let explodeFactor = 0;
    let allocBlend = 0;
    let renderBusy = false;
    let renderDirty = false;

    const currentHeights = [...growthHeights];

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function stepScene(dt: number): boolean {
      const currentMode = modeRef.current;
      const targetExplode = currentMode === 'exploded' ? 1 : 0;
      const targetAlloc = currentMode === 'allocation' ? 1 : 0;

      const lambda = prefersReduced ? 100 : 5.2;
      explodeFactor = THREE.MathUtils.damp(explodeFactor, targetExplode, lambda, dt);
      allocBlend = THREE.MathUtils.damp(allocBlend, targetAlloc, lambda, dt);

      let moving =
        Math.abs(explodeFactor - targetExplode) > 0.002 ||
        Math.abs(allocBlend - targetAlloc) > 0.002;

      // Update bars smoothly
      bars.forEach((b) => {
        const targetH = THREE.MathUtils.lerp(growthHeights[b.idx], allocHeights[b.idx], allocBlend);
        currentHeights[b.idx] = THREE.MathUtils.damp(currentHeights[b.idx], targetH, lambda, dt);
        if (Math.abs(currentHeights[b.idx] - targetH) > 0.002) moving = true;

        const lift = explodeFactor * (0.14 + (b.idx % 3) * 0.09);
        b.mesh.scale.y = currentHeights[b.idx];
        b.mesh.position.y = 0.06 + currentHeights[b.idx] / 2 + lift;
        b.mesh.position.z = b.baseZ + explodeFactor * 0.42;
        b.cap.position.y = 0.06 + currentHeights[b.idx] + 0.016 + lift;
        b.cap.position.z = b.mesh.position.z;
      });

      // Layer separation in exploded mode
      cardGroup.position.y = 1.86 + explodeFactor * 0.56 + (prefersReduced ? 0 : Math.sin(elapsed * 0.85) * 0.045);
      cardGroup.position.z = -0.78 - explodeFactor * 0.55;
      ringGroup.position.y = 1.15 + explodeFactor * 0.35 + (prefersReduced ? 0 : Math.cos(elapsed * 0.9) * 0.04);
      ringGroup.position.x = 1.52 + explodeFactor * 0.42;
      ringGroup.rotation.z = allocBlend * 1.15 + (prefersReduced ? 0 : elapsed * 0.14);
      trendTube.position.y = explodeFactor * 0.38;
      trendTube.visible = allocBlend < 0.7;

      // Subtle camera parallax damping
      const px = prefersReduced ? 0 : pointerRef.current.x;
      const py = prefersReduced ? 0 : pointerRef.current.y;
      _targetVec.set(
        _cameraRest.x + px * 0.95 + (currentMode === 'allocation' ? -0.35 : 0),
        _cameraRest.y + py * 0.48 + explodeFactor * 0.42,
        _cameraRest.z + explodeFactor * 0.85
      );
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetVec.x, 4.2, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetVec.y, 4.2, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetVec.z, 4.2, dt);
      camera.lookAt(0, 0.78 + explodeFactor * 0.18, -0.05);

      return moving || Math.abs(camera.position.x - _targetVec.x) > 0.004;
    }

    function renderFrame() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      const stillMoving = stepScene(dt);
      renderer.render(scene, camera);

      if (!prefersReduced && !isSoftwareGl) {
        frameId = requestAnimationFrame(renderFrame);
      } else if (isSoftwareGl && stillMoving) {
        afterDraw(() => {
          if (!disposed) requestRender();
        });
      }
    }

    function requestRender() {
      if (disposed) return;
      if (!prefersReduced && !isSoftwareGl) return; // GPU runs smooth continuous loop
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderBusy = false;
        const now = performance.now();
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;
        elapsed += dt;
        const stillMoving = stepScene(dt);
        renderer.render(scene, camera);
        if (renderDirty || stillMoving) {
          renderDirty = false;
          if (isSoftwareGl) {
            afterDraw(requestRender);
          } else {
            requestRender();
          }
        }
      });
    }

    requestRenderRef.current = requestRender;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerRef.current.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerRef.current.y = -((e.clientY - rect.top) / rect.height - 0.5) * 2;
      requestRender();
    };

    const handlePointerLeave = () => {
      pointerRef.current.x = 0;
      pointerRef.current.y = 0;
      requestRender();
    };

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 560;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    container.addEventListener('pointermove', handlePointerMove, { passive: true });
    container.addEventListener('pointerleave', handlePointerLeave, { passive: true });
    window.addEventListener('resize', handleResize);

    // Initial render
    if (!isSoftwareGl && !prefersReduced) {
      renderer.compile(scene, camera);
      frameId = requestAnimationFrame(renderFrame);
    } else {
      stepScene(0.016);
      renderer.render(scene, camera);
    }

    return () => {
      disposed = true;
      requestRenderRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('resize', handleResize);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      gridTex.dispose();
      cardTex.dispose();
      shadowTex.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <div className="relative h-[380px] sm:h-[440px] rounded-2xl border border-white/10 bg-[#0b100f] p-6 flex flex-col justify-between">
        <div className="text-xs text-zinc-400">Net Worth Snapshot</div>
        <div className="space-y-2">
          <div className="font-mono tabular-nums text-4xl font-bold text-zinc-100">₹42.0 L</div>
          <div className="text-sm font-mono tabular-nums text-emerald-400">+₹1.33 L / mo · 84% FIRE</div>
        </div>
        <div className="flex items-end gap-2 h-32">
          {[28, 36, 44, 52, 60, 72, 82, 92, 100].map((pct, i) => (
            <div
              key={i}
              className={`flex-1 rounded-t-sm ${i >= 6 ? 'bg-emerald-500' : 'bg-zinc-700'}`}
              style={{ height: `${pct}%` }}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-[360px] sm:h-[430px] lg:h-[470px] w-full rounded-2xl border border-white/10 bg-[#090d0c] overflow-hidden pf-stage-shadow">
      {/* Subtle radial stage light behind 3D subject */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(62% 55% at 54% 44%, rgba(16,185,129,0.14) 0%, rgba(16,185,129,0.03) 45%, transparent 78%)',
        }}
      />

      {/* Dedicated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

      {/* Quiet bottom-centered control dock (solid rgba surface, no backdrop-filter over WebGL) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 z-10 w-[min(92%,400px)]">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-zinc-200 px-2.5 py-0.5 rounded-md cursor-pointer transition-colors"
          style={{ backgroundColor: 'rgba(11, 16, 15, 0.85)' }}
        >
          {dockOpen ? (
            <>
              <ChevronDown className="h-3 w-3" />
              Hide view controls
            </>
          ) : (
            <>
              <ChevronUp className="h-3 w-3" />
              Scene views
            </>
          )}
        </button>

        {dockOpen && (
          <div
            className="flex items-center gap-1 p-1 rounded-xl border border-white/10 w-full"
            style={{ backgroundColor: 'rgba(11, 16, 15, 0.92)' }}
          >
            {[
              { id: 'growth' as SceneMode, label: 'Growth', icon: TrendingUp },
              { id: 'allocation' as SceneMode, label: 'Allocation', icon: Layers },
              { id: 'exploded' as SceneMode, label: 'Exploded', icon: RotateCcw },
            ].map((item) => {
              const Icon = item.icon;
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
