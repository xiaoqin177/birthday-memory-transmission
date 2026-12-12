import {
  Vector2,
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
  ShaderMaterial,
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
    this.lastFrameAt = 0;
    this.pointer = new Vector2();
    this.pointerTarget = new Vector2();
    this.boundResize = () => this.resize();
    this.boundPointer = (e) => this.onPointerMove(e);
    this.boundVisibility = () => this.onVisibilityChange();
    this.render = this.render.bind(this);

    const isMobile = innerWidth <= 760;
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: !isMobile,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = 4;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setClearColor(0x100509, 1);

    this.scene = new Scene();
    this.scene.background = new Color(0x100509);
    this.scene.fog = new FogExp2(0x100509, 0.034);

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
    const isMobile = innerWidth <= 760;
    const dim = isMobile ? 1024 : 1536;
    const scale = dim / 1024;
    const rand = createRng(seed);
    const c = document.createElement("canvas");
    c.width = dim;
    c.height = dim;
    const ctx = c.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#18080e";
    ctx.fillRect(0, 0, 1024, 1024);

    const palette = ["#f2dfd7", "#bf5663", "#fff1e8", "#98424f", "#d8bab2"];
    let y = -10;
    let idx = seed % SECRET_LINES.length;
    while (y < 1088) {
      const size = 22 + Math.floor(rand() * 22);
      ctx.font = `${rand() > 0.62 ? 800 : rand() > 0.3 ? 650 : 500} ${size}px "Noto Serif SC", "Songti SC", serif`;
      ctx.textBaseline = "middle";
      let x = -72 - rand() * 96;
      while (x < 1120) {
        const line = SECRET_LINES[idx % SECRET_LINES.length];
        idx += 1 + Math.floor(rand() * 3);
        const w = ctx.measureText(line).width;
        ctx.save();
        ctx.translate(x + w / 2, y + size / 2);
        ctx.rotate((rand() - 0.5) * 0.24);
        ctx.globalAlpha = 0.52 + rand() * 0.46;
        ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
        ctx.fillText(line, -w / 2, 0);
        ctx.restore();
        x += w + 16 + rand() * 44;
      }
      y += size * (0.72 + rand() * 0.32);
    }

    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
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
        emissiveIntensity: 0.46,
        color: 0xf1e2de,
        roughness: 0.92,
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
    this.scene.add(new HemisphereLight(0xb87e68, 0x170308, 0.68));

    const key = new PointLight(0xd98f7f, 40, 24, 2);
    key.position.set(0, 5.2, 8.4);
    this.scene.add(key);

    this.wanderLight = new PointLight(0xe6c7b4, 24, 17, 2);
    this.wanderLight.position.set(-3, 4.6, -3);
    this.scene.add(this.wanderLight);

    // Soft circular shader dust motes (no square pixels)
    const count = 300;
    const dustPos = new Float32Array(count * 3);
    const dustSize = new Float32Array(count);
    const rand = createRng(2907);
    for (let i = 0; i < count; i++) {
      dustPos[i * 3] = (rand() - 0.5) * 16;
      dustPos[i * 3 + 1] = rand() * 8.4;
      dustPos[i * 3 + 2] = 7 - rand() * 16;
      dustSize[i] = 0.5 + rand() * 1.1;
    }
    const dustGeo = new BufferGeometry();
    dustGeo.setAttribute("position", new BufferAttribute(dustPos, 3));
    dustGeo.setAttribute("aSize", new BufferAttribute(dustSize, 1));
    this.dust = new Points(
      dustGeo,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: 2,
        vertexShader: `
          attribute float aSize;
          varying float vA;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aSize * (36.0 / max(1.0, -mv.z));
            gl_Position = projectionMatrix * mv;
            vA = 0.22 + aSize * 0.14;
          }
        `,
        fragmentShader: `
          varying float vA;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.0, d);
            gl_FragColor = vec4(0.92, 0.78, 0.72, a * a * vA);
          }
        `,
      })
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
      this.lastFrameAt = performance.now();
      this.frame = requestAnimationFrame(this.render);
    }
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    const isMobile = w <= 760;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.active) this.renderer.render(this.scene, this.camera);
  }

  open() {
    if (this.active) return;
    this.active = true;
    this.startedAt = performance.now();
    this.lastFrameAt = this.startedAt;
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
    const dt = Math.min(0.033, (now - this.lastFrameAt) / 1000 || 0.0083);
    this.lastFrameAt = now;

    // Frame-rate independent damping for identical 60Hz & 120Hz feel
    const lerpAlpha = 1 - Math.exp(-(this.reducedMotion ? 9.0 : 2.8) * dt);
    this.pointer.lerp(this.pointerTarget, lerpAlpha);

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
