import {
  Vector2,
  Scene,
  SRGBColorSpace,
  SphereGeometry,
  MeshStandardMaterial,
  PlaneGeometry,
  CylinderGeometry,
  Group,
  Texture,
  Mesh,
  MathUtils,
  Vector3,
  SpotLight,
  DirectionalLight,
  LinearFilter,
  HemisphereLight,
  WebGLRenderer,
  Color,
  Object3D,
  Raycaster,
  PointLight,
  PerspectiveCamera,
  CanvasTexture,
  MeshBasicMaterial,
} from "./vendor-three-gsap.js";

const REVEAL_HOLD_MS = 1350;
const DECAY_PER_SEC = 0.22;

const SECRET_SPOTS = [
  { selector: ".surface-photo-a", digit: "7", x: -4.83, y: 1.41, radiusX: 2.65, radiusY: 1.6, badgeX: -3.25, badgeY: 0.55 },
  { selector: ".surface-photo-b", digit: "2", x: 4.81, y: 0.61, radiusX: 2.0, radiusY: 2.65, badgeX: 3.95, badgeY: 2.35 },
  { selector: ".surface-photo-c", digit: "9", x: -0.33, y: -2.89, radiusX: 2.35, radiusY: 1.45, badgeX: 0.72, badgeY: -2.95 },
];

const EXTRA_TOP_RECORDS = [
  ["E", "稍等一下"],
  ["E", "回来了喵"],
  ["E", "你有什么想玩的么"],
  ["E", "玩你想玩的"],
  ["E", "我想陪你玩"],
  ["E", "又不理我"],
  ["E", "我先睡会"],
  ["E", "在等你喵"],
  ["E", "你也早点睡"],
  ["Q", "早上好喵"],
  ["Q", "我听你的"],
  ["Q", "不想睡了"],
  ["Q", "我陪你玩"],
  ["Q", "想和你一起"],
  ["Q", "在想你喵"],
  ["Q", "都听你的"],
  ["Q", "快去吃饭吧"],
  ["Q", "睡醒了吗"],
];

function patchPolyfillTexElement() {
  if (!window.__HTML_IN_CANVAS_POLYFILL__) return;
  for (const Ctx of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
    if (!Ctx) continue;
    const proto = Ctx.prototype;
    const orig = proto.texElementImage2D;
    if (!orig || orig.length !== 3) continue;
    Object.defineProperty(proto, "texElementImage2D", {
      configurable: true,
      writable: true,
      value(target, level, internalformat, format, type, element) {
        orig.call(this, target, level, internalformat, format, type, element);
      },
    });
  }
}

function createDigitPlane(digit) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 256, 256);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(255, 174, 96, 0.9)";
  ctx.shadowBlur = 28;
  ctx.fillStyle = "#ffe6c4";
  ctx.font = '700 148px "IBM Plex Mono", monospace';
  ctx.fillText(digit, 128, 132);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;

  const mat = new MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.02,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new Mesh(new PlaneGeometry(1.45, 1.45), mat);
  mesh.position.z = 0.06;
  return { mesh, mat };
}

export class LightRoom {
  constructor(canvas) {
    this.canvas = canvas;
    this.source = canvas.querySelector("#lightSurface");
    this.installAdditionalRecords();
    this.secretDigits = [];
    this.secretCodeFound = false;
    this.active = false;
    this.ready = false;
    this.running = false;
    this.initPromise = null;
    this.dragging = false;
    this.pointer = new Vector2();
    this.raycaster = new Raycaster();
    this.lampTarget = new Vector3(0, 1, 4.1);
    this.lampCurrent = new Vector3(0, 1, 4.1);
    this.velocity = new Vector3();
    this._tmpVec = new Vector3();
    this._tmpColor = new Color();
    this._lastDatasetSync = 0;

    this.boundMove = (e) => this.onPointerMove(e);
    this.boundDown = (e) => this.onPointerDown(e);
    this.boundUp = () => this.onPointerUp();
    this.boundResize = () => this.resize();
    this.boundVisibility = () => this.onVisibilityChange();
  }

  installAdditionalRecords() {
    if (!this.source || this.source.querySelector(".top-records")) return;
    const container = document.createElement("div");
    container.className = "top-records";
    container.setAttribute("aria-hidden", "true");
    for (const [speaker, text] of EXTRA_TOP_RECORDS) {
      const span = document.createElement("span");
      span.dataset.speaker = speaker;
      span.textContent = text;
      container.append(span);
    }
    this.source.append(container);
  }

  async init() {
    if (this.ready) return true;
    this.initPromise ||= this.initialize();
    return this.initPromise;
  }

  async initialize() {
    try {
      this.canvas.setAttribute("layoutsubtree", "");
      await document.fonts.ready;
      await Promise.all([...this.source.querySelectorAll("img")].map((img) => this.waitForImage(img)));
      const { installHtmlInCanvasPolyfill } = await import("./polyfill-CFywdDqd.js");
      installHtmlInCanvasPolyfill();
      patchPolyfillTexElement();
      this.buildScene();
      this.disableOverlayHitTesting();
      // Paint static HTML texture once during initialization; never mutate DOM during drag!
      this.canvas.requestPaint?.();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      this.canvas.requestPaint?.();
      this.bind();
      this.ready = true;
      this.canvas.classList.add("is-ready");
      return true;
    } catch (err) {
      console.warn("HTML lighting fallback enabled.", err);
      document.documentElement.classList.add("light-failed");
      const helpSpan = document.querySelector(".light-help span");
      if (helpSpan) {
        helpSpan.innerHTML = "当前设备使用静态光室<br>祝福内容仍然完整保留";
      }
      return false;
    }
  }

  disableOverlayHitTesting() {
    for (const el of document.querySelectorAll('body > div[style*="transform-style: preserve-3d"]')) {
      el.style.pointerEvents = "none";
      el.style.visibility = this.active ? "visible" : "hidden";
    }
  }

  waitForImage(img) {
    if (img.complete) {
      return img.naturalWidth > 0
        ? img.decode().catch(() => {})
        : Promise.reject(new Error(`Image failed: ${img.currentSrc || img.src}`));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(new Error(`Image timed out: ${img.currentSrc || img.src}`)), 8000);
      const done = (err) => {
        clearTimeout(timer);
        img.removeEventListener("load", onLoad);
        img.removeEventListener("error", onError);
        err ? reject(err) : resolve();
      };
      const onLoad = () => done();
      const onError = () => done(new Error(`Image failed: ${img.currentSrc || img.src}`));
      img.addEventListener("load", onLoad, { once: true });
      img.addEventListener("error", onError, { once: true });
    });
  }

  buildScene() {
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, innerWidth < 720 ? 1.15 : 1.45));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = 4;
    this.renderer.toneMappingExposure = 0.75;
    this.renderer.setClearColor(0x020207, 1);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(38, 1, 0.1, 60);
    this.camera.position.set(0, 0, 14.8);

    this.texture = new Texture(this.source);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.generateMipmaps = false;

    const pageMat = new MeshStandardMaterial({
      map: this.texture,
      emissiveMap: this.texture,
      emissive: 0xffffff,
      emissiveIntensity: 0.022,
      roughness: 0.9,
      metalness: 0.02,
      color: 0xffffff,
    });
    this.page = new Mesh(new PlaneGeometry(1, 1), pageMat);
    this.scene.add(this.page);

    // 3D glowing secret digits rendered directly in WebGL (zero DOM/polyfill repaint during drag!)
    this.secretDigits = SECRET_SPOTS.map((spot) => {
      const { mesh, mat } = createDigitPlane(spot.digit);
      mesh.position.set(spot.badgeX, spot.badgeY, 0.08);
      this.scene.add(mesh);
      return {
        ...spot,
        mesh,
        mat,
        progress: 0,
        reveal: 0,
        found: false,
      };
    });

    this.scene.add(new HemisphereLight(0x35415c, 0x010103, 0.11));
    const fill = new DirectionalLight(0x596db8, 0.085);
    fill.position.set(-3, 5, 8);
    this.scene.add(fill);

    this.lamp = new Group();
    const cord = new Mesh(
      new CylinderGeometry(0.018, 0.018, 2.1, 10),
      new MeshStandardMaterial({ color: 0x15151a, roughness: 0.45, metalness: 0.8 })
    );
    cord.position.y = 1.05;
    const shade = new Mesh(
      new CylinderGeometry(0.2, 0.72, 0.46, 36, 1, true),
      new MeshStandardMaterial({ color: 0x15151a, roughness: 0.25, metalness: 0.85, side: 2 })
    );
    shade.position.y = -0.15;
    const bulb = new Mesh(
      new SphereGeometry(0.13, 18, 12),
      new MeshStandardMaterial({ color: 0xffe9bc, emissive: 0xff9a43, emissiveIntensity: 1.45 })
    );
    bulb.position.y = -0.33;
    this.lamp.add(cord, shade, bulb);
    this.scene.add(this.lamp);

    this.spot = new SpotLight(0xffc389, 98, 20, MathUtils.degToRad(33), 0.68, 2);
    this.point = new PointLight(0xffa77c, 0.44, 3.2, 2);
    this.spotTarget = new Object3D();
    this.scene.add(this.spot, this.point, this.spotTarget);
    this.spot.target = this.spotTarget;

    this.resize();
  }

  bind() {
    addEventListener("resize", this.boundResize);
    document.addEventListener("visibilitychange", this.boundVisibility);
    this.canvas.addEventListener("pointerdown", this.boundDown);
    addEventListener("pointermove", this.boundMove, { passive: false });
    addEventListener("pointerup", this.boundUp);
    addEventListener("pointercancel", this.boundUp);
  }

  setActive(active) {
    this.active = active;
    this.disableOverlayHitTesting();
    if (active) {
      this.init().then((ok) => {
        if (!ok || !this.active) return;
        this.resize();
        if (!this.running) {
          this.running = true;
          this.clock = performance.now();
          this.render();
        }
      });
    } else {
      this.dragging = false;
      this.running = false;
    }
  }

  resize() {
    if (!this.renderer) return;
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const style = getComputedStyle(this.source);
    const pageW = ((parseFloat(style.width) || 1440) / (parseFloat(style.height) || 900)) * 10;
    if (this.pageWidth !== pageW) {
      this.page.geometry.dispose();
      this.page.geometry = new PlaneGeometry(pageW, 10);
      this.pageWidth = pageW;
    }
    const vFov = MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const distV = 5 / Math.tan(vFov / 2);
    const distH = pageW / 2 / Math.tan(hFov / 2);
    this.camera.position.z = Math.max(distV, distH) + 1.1;
    this.camera.updateProjectionMatrix();
  }

  onVisibilityChange() {
    if (document.hidden) {
      this.running = false;
      return;
    }
    if (this.active && this.ready && !this.running) {
      this.running = true;
      this.clock = performance.now();
      this.render();
    }
  }

  onPointerDown(e) {
    if (!this.active || !this.ready) return;
    this.dragging = true;
    this.pointerId = e.pointerId;
    this.canvas.setPointerCapture?.(e.pointerId);
    this.setLampFromPointer(e);
  }

  onPointerMove(e) {
    if (!this.active || !this.ready || !this.dragging) return;
    e.preventDefault();
    this.setLampFromPointer(e);
  }

  onPointerUp() {
    this.dragging = false;
    if (this.pointerId !== undefined && this.canvas.hasPointerCapture?.(this.pointerId)) {
      this.canvas.releasePointerCapture(this.pointerId);
    }
    this.pointerId = undefined;
  }

  setLampFromPointer(e) {
    const rect = this.canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    this.pointer.set(nx * 2 - 1, -(ny * 2 - 1));
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.page, false)[0];
    if (!hit) return;
    this._tmpVec.set(hit.point.x, Math.min(4.2, hit.point.y + 2.9), 4.15);
    this.velocity.copy(this._tmpVec).sub(this.lampTarget).multiplyScalar(0.14);
    this.lampTarget.copy(this._tmpVec);
  }

  render = () => {
    if (!this.running || !this.renderer) return;
    const now = performance.now();
    const dt = Math.min(0.033, (now - this.clock) / 1000 || 0.016);
    this.clock = now;

    if (!this.dragging) {
      this.velocity.y -= 1.8 * dt;
      this.velocity.multiplyScalar(0.985);
      this.lampTarget.addScaledVector(this.velocity, dt * 26);
      this.lampTarget.x += (0 - this.lampTarget.x) * 0.0025;
      this.lampTarget.y += (1.4 - this.lampTarget.y) * 0.003;
      this.lampTarget.x = MathUtils.clamp(this.lampTarget.x, -5.8, 5.8);
      this.lampTarget.y = MathUtils.clamp(this.lampTarget.y, -2.5, 4.5);
    }

    this.lampCurrent.lerp(this.lampTarget, this.dragging ? 0.2 : 0.08);
    this.lamp.position.copy(this.lampCurrent);

    const rotX = (this.lampTarget.y - this.lampCurrent.y) * 0.14;
    const rotZ = -(this.lampTarget.x - this.lampCurrent.x) * 0.11;
    this.lamp.rotation.x += (rotX - this.lamp.rotation.x) * 0.08;
    this.lamp.rotation.z += (rotZ - this.lamp.rotation.z) * 0.08;

    this.spot.position.set(this.lampCurrent.x, this.lampCurrent.y - 0.35, this.lampCurrent.z);
    this.point.position.copy(this.spot.position);
    this.spotTarget.position.set(this.lampCurrent.x * 0.98, this.lampCurrent.y - 3.15, 0);

    this.updateSecretDigits(dt, now);

    const targetEmissive = this.secretCodeFound ? 0.062 : 0.022;
    this.page.material.emissiveIntensity +=
      (targetEmissive - this.page.material.emissiveIntensity) * (1 - Math.exp(-dt * 2.6));

    const hueT = MathUtils.clamp(this.lampCurrent.x / 12 + 0.5, 0, 1);
    this._tmpColor.setHSL(0.02 + hueT * 0.7, 0.82, 0.68);
    this.spot.color.lerp(this._tmpColor, 0.035);
    this.point.color.copy(this.spot.color);

    this.renderer.render(this.scene, this.camera);
    if (this.active) {
      requestAnimationFrame(this.render);
    } else {
      this.running = false;
    }
  };

  updateSecretDigits(dt, now) {
    if (!this.secretDigits.length) return;
    let changed = false;

    for (const item of this.secretDigits) {
      const dist = Math.hypot(
        (this.spotTarget.position.x - item.x) / item.radiusX,
        (this.spotTarget.position.y - item.y) / item.radiusY
      );
      const light = MathUtils.clamp(1 - dist, 0, 1);
      const charging = this.dragging && light > 0.34;

      if (!item.found) {
        const delta = charging ? (dt * 1000) / REVEAL_HOLD_MS : -dt * DECAY_PER_SEC;
        const nextProgress = MathUtils.clamp(item.progress + delta, 0, 1);
        if (nextProgress !== item.progress) {
          item.progress = nextProgress;
          changed = true;
        }
        if (item.progress >= 0.999) {
          item.progress = 1;
          item.found = true;
          changed = true;
        }
      }

      const reveal = item.found ? 1 : item.progress ** 1.35;
      item.reveal = reveal;
      const pulse = charging ? 0.06 * Math.sin(now * 0.012) : 0;
      item.mat.opacity = MathUtils.clamp(0.018 + light * 0.08 + reveal * 0.92 + pulse, 0, 1);
      const scale = 0.9 + reveal * 0.16;
      item.mesh.scale.setScalar(scale);
    }

    const allFound = this.secretDigits.every((d) => d.found);
    if (allFound !== this.secretCodeFound) {
      this.secretCodeFound = allFound;
      changed = true;
    }

    if (changed || now - this._lastDatasetSync > 250) {
      this._lastDatasetSync = now;
      document.body.dataset.secretCodeFound = String(this.secretCodeFound);
      document.body.dataset.secretCodeDigits = this.secretDigits
        .filter((d) => d.found)
        .map((d) => d.digit)
        .join("");
      document.body.dataset.secretCodeProgress = this.secretDigits.map((d) => d.progress.toFixed(3)).join(",");
    }
  }
}
