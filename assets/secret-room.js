import {
  Vector2,
  PointsMaterial,
  Scene,
  SRGBColorSpace,
  Points,
  RepeatWrapping,
  MeshStandardMaterial,
  BufferGeometry,
  PlaneGeometry,
  Mesh,
  BufferAttribute,
  CanvasTexture,
  HemisphereLight,
  WebGLRenderer,
  Color,
  FogExp2,
  PointLight,
  PerspectiveCamera,
} from "./vendor-three-gsap.js";

const SECRET_LINES = Object.freeze(["我讨厌你", "我喜欢你", "做我的朋友", "做我的砂糖"]);

function createRng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 4294967296);
}

export class SecretRoom {
  constructor(canvas, { reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    this.active = false;
    this.frame = 0;
    this.pointer = new Vector2();
    this.pointerTarget = new Vector2();
    this.boundResize = () => this.resize();
    this.boundPointer = (e) => this.onPointerMove(e);
    this.boundVisibility = () => this.onVisibilityChange();
    this.render = this.render.bind(this);

    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = 4;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.setClearColor(0x100509, 1);

    this.scene = new Scene();
    this.scene.background = new Color(0x100509);
    this.scene.fog = new FogExp2(0x100509, 0.035);

    this.camera = new PerspectiveCamera(52, 1, 0.1, 60);
    this.camera.position.set(0, 4.35, 8.7);

    this.build();
    this.resize();
    addEventListener("resize", this.boundResize);
    document.addEventListener("visibilitychange", this.boundVisibility);
    canvas.addEventListener("pointermove", this.boundPointer, { passive: true });
    this.renderer.render(this.scene, this.camera);
  }

  createTextTexture(seed) {
    const rand = createRng(seed);
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#1a090f";
    ctx.fillRect(0, 0, c.width, c.height);

    const palette = ["#f0ded7", "#bb5360", "#fff0e7", "#95404d", "#d8b8b2"];
    let y = -10;
    let idx = seed % SECRET_LINES.length;
    while (y < c.height + 64) {
      const size = 22 + Math.floor(rand() * 22);
      ctx.font = `${rand() > 0.62 ? 800 : rand() > 0.3 ? 650 : 500} ${size}px "Noto Serif SC", "Songti SC", serif`;
      ctx.textBaseline = "middle";
      let x = -72 - rand() * 96;
      while (x < c.width + 96) {
        const line = SECRET_LINES[idx % SECRET_LINES.length];
        idx += 1 + Math.floor(rand() * 3);
        const w = ctx.measureText(line).width;
        ctx.save();
        ctx.translate(x + w / 2, y + size / 2);
        ctx.rotate((rand() - 0.5) * 0.24);
        ctx.globalAlpha = 0.5 + rand() * 0.48;
        ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
        ctx.fillText(line, -w / 2, 0);
        ctx.restore();
        x += w + 16 + rand() * 44;
      }
      y += size * (0.72 + rand() * 0.32);
    }

    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    tex.wrapS = tex.wrapT = RepeatWrapping;
    return tex;
  }

  build() {
    const texA = this.createTextTexture(729);
    const texB = this.createTextTexture(20050729);
    const makeMat = (map) =>
      new MeshStandardMaterial({
        map,
        emissiveMap: map,
        emissive: 0x7c2634,
        emissiveIntensity: 0.48,
        color: 0xf1e2de,
        roughness: 0.93,
        metalness: 0.03,
        side: 2,
      });

    const matA = makeMat(texA);
    const matB = makeMat(texB);

    const back = new Mesh(new PlaneGeometry(18, 9), matA);
    back.position.set(0, 4.5, -10);

    const left = new Mesh(new PlaneGeometry(20, 9), matB);
    left.position.set(-9, 4.5, 0);
    left.rotation.y = Math.PI / 2;

    const right = new Mesh(new PlaneGeometry(20, 9), matA);
    right.position.set(9, 4.5, 0);
    right.rotation.y = -Math.PI / 2;

    const floorMat = matB.clone();
    floorMat.map = texB.clone();
    floorMat.map.repeat.set(1.35, 1.35);
    floorMat.map.needsUpdate = true;
    const floor = new Mesh(new PlaneGeometry(18, 20), floorMat);
    floor.rotation.x = -Math.PI / 2;

    const ceilMat = matA.clone();
    ceilMat.map = texA.clone();
    ceilMat.map.repeat.set(1.2, 1.2);
    ceilMat.map.needsUpdate = true;
    const ceil = new Mesh(new PlaneGeometry(18, 20), ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, 9, 0);

    this.scene.add(back, left, right, floor, ceil);
    this.scene.add(new HemisphereLight(0xb17964, 0x170308, 0.68));

    const key = new PointLight(0xd58a7b, 40, 23, 2);
    key.position.set(0, 5.2, 8.4);
    this.scene.add(key);

    this.wanderLight = new PointLight(0xe2c4b1, 23, 16, 2);
    this.wanderLight.position.set(-3, 4.6, -3);
    this.scene.add(this.wanderLight);

    const dustPos = new Float32Array(260 * 3);
    const rand = createRng(2907);
    for (let i = 0; i < 260; i++) {
      dustPos[i * 3] = (rand() - 0.5) * 16;
      dustPos[i * 3 + 1] = rand() * 8.4;
      dustPos[i * 3 + 2] = 7 - rand() * 16;
    }
    const dustGeo = new BufferGeometry();
    dustGeo.setAttribute("position", new BufferAttribute(dustPos, 3));
    this.dust = new Points(
      dustGeo,
      new PointsMaterial({ color: 0xd9b8ad, size: 0.026, transparent: true, opacity: 0.28, depthWrite: false })
    );
    this.scene.add(this.dust);
  }

  onPointerMove(e) {
    if (!this.active) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointerTarget.set(((e.clientX - rect.left) / rect.width - 0.5) * 2, ((e.clientY - rect.top) / rect.height - 0.5) * 2);
  }

  onVisibilityChange() {
    if (!this.active) return;
    if (document.hidden) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else if (!this.frame) {
      this.frame = requestAnimationFrame(this.render);
    }
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.45));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.active) this.renderer.render(this.scene, this.camera);
  }

  open() {
    if (this.active) return;
    this.active = true;
    this.startedAt = performance.now();
    this.frame = requestAnimationFrame(this.render);
  }

  close() {
    this.active = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  render(now) {
    if (!this.active) return;
    const t = (now - this.startedAt) / 1000;
    this.pointer.lerp(this.pointerTarget, this.reducedMotion ? 0.16 : 0.045);
    const sway = this.reducedMotion ? 0 : Math.sin(t * 0.22) * 0.22;
    this.camera.position.x = this.pointer.x * 1.05 + Math.sin(t * 0.13) * 0.18;
    this.camera.position.y = 4.35 - this.pointer.y * 0.58 + sway * 0.22;
    this.camera.position.z = 8.7 - Math.min(t * 0.045, 0.8);
    this.camera.lookAt(this.pointer.x * 2.6, 4.2 - this.pointer.y * 1.3, -6.2);
    this.wanderLight.position.x = Math.sin(t * 0.31) * 4.8;
    this.wanderLight.position.z = -3 + Math.cos(t * 0.27) * 3.8;
    this.dust.rotation.y = t * 0.012;
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.render);
  }
}
