import {
  gsap,
  Vector2,
  Vector3,
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  BufferGeometry,
  BufferAttribute,
  Float32BufferAttribute,
  ShaderMaterial,
  Color,
  Points,
  Mesh,
  PlaneGeometry,
  SRGBColorSpace,
  TextureLoader,
  LineBasicMaterial,
  LineSegments,
  LinearFilter,
} from "./vendor-three-gsap.js";

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeInOutCubic = (v) => (v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2);
const invLerp = (v, start, dur) => clamp01((v - start) / dur);

function createRng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 4294967296);
}

/* ==========================================================================
   1. AtmosphereScene — Warm Film Dust (Runs ONLY during Phase 01 Portal)
   ========================================================================== */
class AtmosphereScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.active = false;
    this.pointer = new Vector2(0, 0);
    this.target = new Vector2(0, 0);
    this.frame = 0;
    this.lastFrameAt = 0;
    this.startedAt = performance.now();

    const isMobile = innerWidth <= 760;
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 2));
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(45, 1, 0.1, 100);
    this.camera.position.z = 8;

    this.boundResize = () => this.resize();
    this.boundPointerMove = (e) => {
      if (!this.active) return;
      this.target.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1));
    };
    this.boundVisibility = () => this.onVisibilityChange();

    this.build();
    this.resize();
    addEventListener("resize", this.boundResize);
    addEventListener("pointermove", this.boundPointerMove, { passive: true });
    document.addEventListener("visibilitychange", this.boundVisibility);
  }

  build() {
    const isMobile = innerWidth <= 760;
    const count = isMobile ? 550 : 1400;
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const rand = createRng(20260729);
    for (let i = 0; i < count; i++) {
      const r = 1.8 + rand() * 7.6;
      const a = rand() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r + (rand() - 0.5) * 2.2;
      pos[i * 3 + 1] = Math.sin(a) * r * 0.58 + (rand() - 0.5) * 2.0;
      pos[i * 3 + 2] = (rand() - 0.5) * 8;
      size[i] = rand();
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new BufferAttribute(size, 1));

    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: 2,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 2) },
      },
      vertexShader: `
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;
        varying float vWarm;
        void main() {
          vec3 p = position;
          float wave = sin(uTime * 0.22 + p.x * 0.5 + p.y * 0.32);
          p.z += wave * 0.18;
          p.y += cos(uTime * 0.16 + p.x * 0.4) * 0.08;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (1.3 + aSize * 2.8) * uPixelRatio * (9.5 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
          vAlpha = 0.14 + aSize * 0.44;
          vWarm = aSize;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        varying float vWarm;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          float a = smoothstep(0.5, 0.0, d);
          vec3 c = mix(vec3(0.84, 0.78, 0.72), vec3(0.96, 0.76, 0.50), vWarm);
          gl_FragColor = vec4(c, a * a * vAlpha);
        }
      `,
    });
    this.pointsMat = mat;
    this.points = new Points(geo, mat);
    this.scene.add(this.points);
  }

  setActive(active) {
    if (this.active === active) return;
    this.active = active;
    this.canvas.style.visibility = active ? "visible" : "hidden";
    if (active && !document.hidden) {
      this.lastFrameAt = performance.now();
      if (!this.frame) this.render();
    } else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  onVisibilityChange() {
    if (document.hidden) {
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
      return;
    }
    if (this.active && !this.frame) {
      this.lastFrameAt = performance.now();
      this.render();
    }
  }

  resize() {
    const isMobile = innerWidth <= 760;
    const dpr = Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 2);
    this.renderer.setPixelRatio(dpr);
    this.pointsMat.uniforms.uPixelRatio.value = dpr;
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false);
  }

  render = () => {
    if (!this.active) {
      this.frame = 0;
      return;
    }
    const now = performance.now();
    const dt = Math.min(0.033, (now - this.lastFrameAt) / 1000 || 0.0083);
    this.lastFrameAt = now;
    const t = (now - this.startedAt) / 1000;

    const pAlpha = 1 - Math.exp(-2.2 * dt);
    const rAlpha = 1 - Math.exp(-1.9 * dt);
    this.pointer.lerp(this.target, pAlpha);
    this.pointsMat.uniforms.uTime.value = t;
    this.points.rotation.z = t * 0.006;
    this.points.rotation.x += (this.pointer.y * 0.08 - this.points.rotation.x) * rAlpha;
    this.points.rotation.y += (this.pointer.x * 0.1 - this.points.rotation.y) * rAlpha;

    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.render);
  };
}

/* ==========================================================================
   2. MemoryField — 120Hz Frame-Rate-Independent Draggable Infinite Grid
   ========================================================================== */
class MemoryField {
  constructor({ el, sources, onFocus }) {
    this.el = el;
    this.sources = sources;
    this.onFocus = onFocus;
    this.active = false;
    this.items = [];
    this.frame = 0;
    this.lastFrameAt = 0;
    this.resizeFrame = 0;
    this.needsLayout = true;
    this.lastSize = { width: 0, height: 0 };
    this.scroll = {
      current: { x: 0, y: 0 },
      target: { x: 0, y: 0 },
      last: { x: 0, y: 0 },
      delta: { x: 0, y: 0 },
    };
    this.pointer = { x: 0.5, y: 0.5, cx: 0.5, cy: 0.5, pressed: 0, cPressed: 0 };
    this.drag = { active: false, id: null, startX: 0, startY: 0, scrollX: 0, scrollY: 0, distance: 0 };
    this.data = [
      { x: 60, y: 50, w: 400, h: 230 },
      { x: 520, y: 105, w: 520, h: 310 },
      { x: 1120, y: 45, w: 300, h: 410 },
      { x: 170, y: 410, w: 300, h: 400 },
      { x: 600, y: 505, w: 360, h: 220 },
      { x: 1030, y: 520, w: 460, h: 270 },
      { x: 70, y: 900, w: 500, h: 290 },
      { x: 690, y: 825, w: 280, h: 380 },
      { x: 1080, y: 900, w: 390, h: 230 },
    ];
    this.original = { w: 1540, h: 1260 };

    this.resize = this.resize.bind(this);
    this.queueResize = this.queueResize.bind(this);
    this.render = this.render.bind(this);
    this.onWheel = this.onWheel.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);

    addEventListener("resize", this.queueResize);
    el.addEventListener("wheel", this.onWheel, { passive: false });
    el.addEventListener("pointerdown", this.onPointerDown);
    addEventListener("pointermove", this.onPointerMove, { passive: false });
    addEventListener("pointerup", this.onPointerUp);
    addEventListener("pointercancel", this.onPointerUp);
    this.resize();
  }

  setActive(active) {
    if (this.active === active) return;
    this.active = active;
    if (active) {
      this.needsLayout = true;
      this.lastFrameAt = performance.now();
      if (!this.frame) this.frame = requestAnimationFrame(this.render);
    } else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.drag.active = false;
      this.drag.id = null;
      this.pointer.pressed = 0;
      document.documentElement.classList.remove("is-dragging");
    }
  }

  queueResize() {
    cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = requestAnimationFrame(this.resize);
  }

  resize() {
    this.resizeFrame = 0;
    const w = innerWidth;
    const h = innerHeight;
    if (this.lastSize.width === w && Math.abs(this.lastSize.height - h) < 96) {
      this.winH = h;
      this.lastSize.height = h;
      this.needsLayout = true;
      return;
    }
    const prevTile = this.tile;
    const rx = prevTile ? this.scroll.target.x / prevTile.w : null;
    const ry = prevTile ? this.scroll.target.y / prevTile.h : null;

    this.winW = w;
    this.winH = h;
    this.lastSize = { width: w, height: h };

    const tileW = this.winW < 720 ? this.winW * 1.9 : this.winW * 1.18;
    this.tile = { w: tileW, h: tileW * (this.original.h / this.original.w) };
    this.el.innerHTML = "";
    this.items = [];

    const sx = this.tile.w / this.original.w;
    const sy = this.tile.h / this.original.h;
    const mapped = this.data.map((d, i) => ({
      ...d,
      x: d.x * sx,
      y: d.y * sy,
      w: d.w * sx,
      h: d.h * sy,
      source: this.sources[i % this.sources.length],
    }));

    const frag = document.createDocumentFragment();
    for (const d of mapped) {
      for (const ox of [0, this.tile.w]) {
        for (const oy of [0, this.tile.h]) {
          this.createItem(d, ox, oy, frag);
        }
      }
    }
    this.el.append(frag);

    this.wrapW = this.tile.w * 2;
    this.wrapH = this.tile.h * 2;
    const initX = rx === null ? -this.winW * 0.12 : rx * this.tile.w;
    const initY = ry === null ? -this.winH * 0.18 : ry * this.tile.h;
    this.scroll.current.x = this.scroll.target.x = this.scroll.last.x = initX;
    this.scroll.current.y = this.scroll.target.y = this.scroll.last.y = initY;
    this.needsLayout = true;

    gsap.fromTo(
      this.items.map((item) => item.wrapper),
      { scale: 0.84, opacity: 0 },
      { scale: 1, opacity: 1, duration: 1.15, stagger: { each: 0.012, from: "random" }, ease: "expo.out" }
    );
  }

  createItem(d, ox, oy, parent) {
    const article = document.createElement("article");
    article.className = "grid-item";
    const primary = ox === 0 && oy === 0;
    if (primary) {
      article.tabIndex = 0;
      article.setAttribute("role", "button");
      article.setAttribute("aria-label", `${d.source.date}，${d.source.caption}`);
    } else {
      article.tabIndex = -1;
      article.setAttribute("aria-hidden", "true");
    }
    article.dataset.sourceIndex = String(this.sources.indexOf(d.source));
    article.style.width = `${d.w}px`;
    article.style.height = `${d.h}px`;

    const core = document.createElement("div");
    core.className = "grid-item-core";
    const img = new Image();
    img.loading = "lazy";
    img.decoding = "async";
    img.src = d.source.src;
    img.alt = d.source.alt;
    img.draggable = false;

    const caption = document.createElement("div");
    caption.className = "grid-caption";
    caption.innerHTML = `<span>${d.source.date}</span><p>${d.source.caption}</p>`;

    core.append(img, caption);
    article.append(core);

    if (primary) {
      article.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          this.onFocus?.(d.source);
        }
      });
    }

    parent.append(article);
    this.items.push({
      el: article,
      wrapper: core,
      image: img,
      source: d.source,
      x: d.x + ox,
      y: d.y + oy,
      w: d.w,
      h: d.h,
      extraX: 0,
      extraY: 0,
      ease: 0.55 + Math.random() * 0.45,
      visible: true,
    });
  }

  onWheel(e) {
    if (!this.active) return;
    e.preventDefault();
    this.scroll.target.x -= e.deltaX * 0.45;
    this.scroll.target.y -= e.deltaY * 0.45;
    this.needsLayout = true;
  }

  onPointerDown(e) {
    if (!this.active || e.target.closest("button")) return;
    this.drag.active = true;
    this.drag.id = e.pointerId;
    this.drag.startX = e.clientX;
    this.drag.startY = e.clientY;
    this.drag.scrollX = this.scroll.target.x;
    this.drag.scrollY = this.scroll.target.y;
    this.drag.distance = 0;
    this.pointer.pressed = 1;
    this.needsLayout = true;
    this.el.setPointerCapture?.(e.pointerId);
    document.documentElement.classList.add("is-dragging");
  }

  onPointerMove(e) {
    if (!this.active) return;
    this.pointer.x = e.clientX / this.winW;
    this.pointer.y = e.clientY / this.winH;
    this.needsLayout = true;
    if (!this.drag.active) return;
    e.preventDefault();
    const dx = e.clientX - this.drag.startX;
    const dy = e.clientY - this.drag.startY;
    this.drag.distance = Math.hypot(dx, dy);
    this.scroll.target.x = this.drag.scrollX + dx;
    this.scroll.target.y = this.drag.scrollY + dy;
  }

  onPointerUp(e) {
    if (!this.drag.active || (this.drag.id !== null && e.pointerId !== this.drag.id)) return;
    const pt = { x: e.clientX, y: e.clientY };
    this.drag.active = false;
    this.drag.id = null;
    this.pointer.pressed = 0;
    this.needsLayout = true;
    document.documentElement.classList.remove("is-dragging");
    if (this.drag.distance < 8 && this.active) {
      const card = document.elementFromPoint(pt.x, pt.y)?.closest?.(".grid-item");
      const src = card ? this.sources[Number(card.dataset.sourceIndex)] : null;
      if (src) this.onFocus?.(src);
    }
  }

  render(now) {
    if (!this.active) {
      this.frame = 0;
      return;
    }
    const dt = Math.min(0.033, (now - this.lastFrameAt) / 1000 || 0.0083);
    this.lastFrameAt = now;

    const s = this.scroll;
    const moveDiff =
      Math.abs(s.target.x - s.current.x) +
      Math.abs(s.target.y - s.current.y) +
      Math.abs(s.delta.x) +
      Math.abs(s.delta.y) +
      Math.abs(this.pointer.x - this.pointer.cx) * 100 +
      Math.abs(this.pointer.y - this.pointer.cy) * 100 +
      Math.abs(this.pointer.pressed - this.pointer.cPressed) * 100;

    if (this.needsLayout || this.drag.active || moveDiff > 0.06) {
      this.needsLayout = false;
      // Frame-rate independent exponential smoothing (identical feel at 60Hz & 120Hz)
      const scrollAlpha = 1 - Math.exp(-5.0 * dt);
      const deltaAlpha = 1 - Math.exp(-3.6 * dt);
      const ptrAlpha = 1 - Math.exp(-3.0 * dt);
      const pressAlpha = 1 - Math.exp(-4.5 * dt);

      s.current.x += (s.target.x - s.current.x) * scrollAlpha;
      s.current.y += (s.target.y - s.current.y) * scrollAlpha;
      const vx = (s.current.x - s.last.x) / Math.max(0.004, dt) / 60;
      const vy = (s.current.y - s.last.y) / Math.max(0.004, dt) / 60;
      s.delta.x += (vx - s.delta.x) * deltaAlpha;
      s.delta.y += (vy - s.delta.y) * deltaAlpha;
      this.pointer.cx += (this.pointer.x - this.pointer.cx) * ptrAlpha;
      this.pointer.cy += (this.pointer.y - this.pointer.cy) * ptrAlpha;
      this.pointer.cPressed += (this.pointer.pressed - this.pointer.cPressed) * pressAlpha;

      const dirX = s.current.x > s.last.x ? 1 : -1;
      const dirY = s.current.y > s.last.y ? 1 : -1;
      const imgScale = (1.12 + this.pointer.cPressed * 0.09).toFixed(3);

      for (const item of this.items) {
        const px = s.delta.x * 4.2 * item.ease + (this.pointer.cx - 0.5) * item.w * 0.22;
        const py = s.delta.y * 4.2 * item.ease + (this.pointer.cy - 0.5) * item.h * 0.22;
        let x = item.x + s.current.x + item.extraX + px;
        let y = item.y + s.current.y + item.extraY + py;

        if (dirX > 0 && x > this.winW) item.extraX -= this.wrapW;
        if (dirX < 0 && x + item.w < 0) item.extraX += this.wrapW;
        if (dirY > 0 && y > this.winH) item.extraY -= this.wrapH;
        if (dirY < 0 && y + item.h < 0) item.extraY += this.wrapH;

        x = item.x + s.current.x + item.extraX + px;
        y = item.y + s.current.y + item.extraY + py;

        const inView = x + item.w > -140 && x < this.winW + 140 && y + item.h > -140 && y < this.winH + 140;
        if (!inView) {
          if (item.visible) {
            item.visible = false;
            item.el.style.visibility = "hidden";
          }
          continue;
        }
        if (!item.visible) {
          item.visible = true;
          item.el.style.visibility = "visible";
        }

        const rot = Math.max(-7, Math.min(7, s.delta.x * 0.05)) * item.ease;
        item.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${rot.toFixed(2)}deg)`;
        const tx = (-(this.pointer.cx - 0.5) * 3.6 * item.ease).toFixed(2);
        const ty = (-(this.pointer.cy - 0.5) * 3.6 * item.ease).toFixed(2);
        item.image.style.transform = `scale(${imgScale}) translate3d(${tx}%,${ty}%,0)`;
      }

      s.last.x = s.current.x;
      s.last.y = s.current.y;
    }

    this.frame = requestAnimationFrame(this.render);
  }
}

/* ==========================================================================
   3. StormFinale — 100% GPU-Shader Cinematic Rain Walk & Soft-Glow Fireworks
      Zero blocky 3D props, zero CPU particle loops, native 120Hz uncapped!
   ========================================================================== */
const BACKDROP_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.999, 1.0);
}
`;

const BACKDROP_FRAG = `
uniform sampler2D uAlley;
uniform sampler2D uCloud;
uniform float uAlleyReady;
uniform float uCloudReady;
uniform float uAspect;
uniform float uTime;
uniform float uLookUp;
uniform float uLightning;
uniform float uFwGlow;
uniform vec2 uFwCenter;
uniform vec3 uFwColor;
varying vec2 vUv;

vec2 coverUv(vec2 uv, float imgAspect, float viewAspect) {
  vec2 res = uv - 0.5;
  if (viewAspect > imgAspect) {
    res.y *= imgAspect / viewAspect;
  } else {
    res.x *= viewAspect / imgAspect;
  }
  return res + 0.5;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  // Subtle walking zoom & breathing sway during rain walk (0..5s)
  float walkProgress = clamp(uTime / 5.4, 0.0, 1.0);
  float walkZoom = 1.0 + walkProgress * 0.13 + uLookUp * 0.05;
  float bob = sin(uTime * 3.6) * 0.0045 * (1.0 - uLookUp);
  float sway = sin(uTime * 1.45) * 0.005 * (1.0 - uLookUp * 0.5);

  // Camera tilts smoothly upward toward the night sky at t=5.06s
  vec2 uv = coverUv(vUv, 1.6, uAspect);
  uv = (uv - 0.5) / walkZoom + 0.5;
  uv.x += sway;
  uv.y += bob;

  // Alley photo scrolls smoothly downward as we tilt our head up to the open sky
  vec2 alleyUv = uv;
  alleyUv.y += uLookUp * 0.36;
  float inAlley = smoothstep(0.995, 0.74, alleyUv.y) * smoothstep(0.0, 0.04, alleyUv.y);
  vec2 clampedAlleyUv = clamp(alleyUv, vec2(0.002), vec2(0.998));

  vec3 alleyCol = vec3(0.02, 0.035, 0.055);
  if (uAlleyReady > 0.5) {
    alleyCol = texture2D(uAlley, clampedAlleyUv).rgb;
  }

  // Deep atmospheric night sky dome above the alley
  float skyGrad = smoothstep(0.0, 1.0, vUv.y);
  vec3 skyCol = mix(vec3(0.025, 0.04, 0.072), vec3(0.009, 0.017, 0.036), skyGrad);

  // Soft circular distant stars (never blocky grid squares)
  vec2 starCell = vUv * vec2(170.0, 96.0);
  vec2 starId = floor(starCell);
  vec2 starUv = fract(starCell);
  float starSeed = hash21(starId);
  if (starSeed > 0.972) {
    vec2 starPos = vec2(fract(starSeed * 31.7), fract(starSeed * 71.3)) * 0.6 + 0.2;
    float dStar = length(starUv - starPos);
    float dotStar = smoothstep(0.18, 0.0, dStar);
    float twinkle = 0.5 + 0.5 * sin(uTime * (1.8 + starSeed * 5.0) + starSeed * 40.0);
    skyCol += vec3(0.82, 0.85, 0.94) * dotStar * dotStar * twinkle * 0.55 * uLookUp * smoothstep(0.32, 0.92, vUv.y);
  }

  // Blend alley smoothly into deep sky horizon as we look up (zero bottom edge streaking)
  float alleyMask = mix(1.0, smoothstep(0.54, 0.14, vUv.y) * inAlley, uLookUp);
  vec3 base = mix(skyCol, alleyCol * mix(1.08, 0.54, uLookUp), alleyMask);

  // Volumetric storm cloud sheet lit by lightning & fireworks
  if (uCloudReady > 0.5) {
    vec2 cloudUv = coverUv(vUv, 1.6, uAspect);
    cloudUv.x += uTime * 0.0045;
    cloudUv.y = clamp(cloudUv.y - uLookUp * 0.14 + 0.08, 0.0, 1.0);
    vec3 cloudTex = texture2D(uCloud, cloudUv).rgb;
    float cloudMask = smoothstep(0.18, 0.88, vUv.y);
    base += cloudTex * vec3(0.45, 0.62, 0.88) * (0.08 + uLightning * 0.78) * cloudMask;
    // Warm cloud illumination from bursting fireworks
    float distFw = length((vUv - uFwCenter) * vec2(uAspect, 1.0));
    float fwCloud = exp(-distFw * 2.1) * uFwGlow;
    base += cloudTex * uFwColor * fwCloud * 0.85 * cloudMask;
  }

  // Soft atmospheric radial glow behind active firework burst
  float dFw = length((vUv - uFwCenter) * vec2(uAspect, 1.0));
  base += uFwColor * exp(-dFw * 2.8) * uFwGlow * 0.22;

  // Lightning ambient flash
  base *= 1.0 + uLightning * 0.42;

  // Filmic tone curve
  base = base / (1.0 + base * 0.25);
  gl_FragColor = vec4(base, 1.0);
}
`;

const RAIN_VERT = `
attribute float aSpeed;
attribute float aLen;
attribute float aEnd;
attribute float aAlpha;
uniform float uTime;
uniform float uLookUp;
uniform float uOpacity;
varying float vAlpha;
varying float vEnd;

void main() {
  vec3 p = position;
  float span = 26.0;
  float y = mod(p.y - uTime * aSpeed, span) - 2.0;
  // Wind slant & head-up perspective drift
  float windX = -0.14 * aLen;
  float windZ = 0.08 * aLen;
  vec3 pos = vec3(p.x + windX * aEnd, y - aLen * aEnd, p.z + windZ * aEnd);
  // Gently shift rain curtain as camera looks up
  pos.y += uLookUp * 2.2;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  vAlpha = aAlpha * uOpacity;
  vEnd = aEnd;
}
`;

const RAIN_FRAG = `
uniform float uFlash;
varying float vAlpha;
varying float vEnd;
void main() {
  // Soft tapered raindrop streak (brighter near lower head, soft tail)
  float taper = sin(vEnd * 3.14159265) * 0.7 + 0.3 * vEnd;
  vec3 col = mix(vec3(0.56, 0.68, 0.78), vec3(0.86, 0.92, 1.0), uFlash);
  gl_FragColor = vec4(col, vAlpha * taper);
}
`;

/* GPU Soft-Glow Firework Particles (zero CPU per-frame loop) */
const FW_POINT_VERT = `
attribute vec3 aOrigin;
attribute vec3 aVel;
attribute vec3 aColor;
attribute float aStart;
attribute float aDur;
attribute float aDrag;
attribute float aGravity;
attribute float aSize;
attribute float aSeed;
attribute float aLoop;

uniform float uTime;
uniform float uPixelRatio;

varying vec3 vColor;
varying float vAlpha;
varying float vTwinkle;

void main() {
  float age = uTime - aStart;
  if (aLoop > 0.5 && age >= 0.0) {
    age = mod(age, aLoop);
  }

  if (age < 0.0 || age > aDur) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }

  float p = age / aDur;
  float dragFactor = (1.0 - exp(-aDrag * age)) / aDrag;
  vec3 pos = aOrigin + aVel * dragFactor;
  pos.y -= 0.5 * aGravity * age * age;
  // Gentle breeze drift on late embers
  pos.x += sin(aSeed * 19.0 + age * 1.4) * 0.22 * p * p;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float fade = pow(max(0.0, 1.0 - p), 1.35);
  float ignite = smoothstep(0.0, 0.06, p);
  float twinkle = 0.72 + 0.28 * sin(uTime * (16.0 + aSeed * 18.0) + aSeed * 62.0);
  // Extra sparkle on late fading embers
  float spark = p > 0.55 ? (0.55 + 0.45 * sin(uTime * 30.0 + aSeed * 130.0)) : 1.0;

  gl_PointSize = aSize * uPixelRatio * (0.55 + 0.88 * fade) * (31.0 / max(4.0, -mv.z));
  vColor = mix(vec3(1.0, 0.98, 0.92), aColor, smoothstep(0.0, 0.22, p));
  vAlpha = fade * ignite * twinkle * spark;
  vTwinkle = 1.0 - p;
}
`;

const FW_POINT_FRAG = `
varying vec3 vColor;
varying float vAlpha;
varying float vTwinkle;
void main() {
  if (vAlpha <= 0.004) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv) * 2.0;
  if (d > 1.0) discard;
  // Hot white core + rich filmic bloom halo
  float core = exp(-d * d * 9.5);
  float halo = exp(-d * 2.7) * 0.82;
  float intensity = core + halo;
  vec3 col = mix(vColor, vec3(1.0, 0.99, 0.95), core * 0.78 * vTwinkle);
  gl_FragColor = vec4(col * intensity * 1.15, intensity * vAlpha);
}
`;

/* GPU Curved Willow Firework Trails (zero CPU per-frame loop) */
const FW_TRAIL_VERT = `
attribute vec3 aOrigin;
attribute vec3 aVel;
attribute vec3 aColor;
attribute float aStart;
attribute float aDur;
attribute float aDrag;
attribute float aGravity;
attribute float aEnd;
attribute float aLoop;

uniform float uTime;
varying vec3 vColor;
varying float vAlpha;

vec3 evalPos(float t) {
  float dragFactor = (1.0 - exp(-aDrag * t)) / aDrag;
  vec3 pos = aOrigin + aVel * dragFactor;
  pos.y -= 0.5 * aGravity * t * t;
  return pos;
}

void main() {
  float age = uTime - aStart;
  if (aLoop > 0.5 && age >= 0.0) {
    age = mod(age, aLoop);
  }
  if (age < 0.0 || age > aDur) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    return;
  }

  float p = age / aDur;
  float trailLag = mix(0.18, 0.42, p);
  float sampleAge = max(0.0, age - trailLag * (1.0 - aEnd));
  vec3 pos = evalPos(sampleAge);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);

  float fade = pow(max(0.0, 1.0 - p), 1.65);
  vColor = aColor;
  vAlpha = fade * (0.12 + 0.88 * aEnd) * 0.58;
}
`;

const FW_TRAIL_FRAG = `
varying vec3 vColor;
varying float vAlpha;
void main() {
  if (vAlpha <= 0.004) discard;
  gl_FragColor = vec4(vColor, vAlpha);
}
`;

/* GPU Ascending Launch Rocket Shader */
const ROCKET_VERT = `
attribute float aTail;
uniform float uProgress;
uniform vec3 uFrom;
uniform vec3 uTo;
uniform float uPixelRatio;
varying float vTail;

void main() {
  float p = clamp(uProgress - aTail * 0.14, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - p, 2.2);
  vec3 pos = mix(uFrom, uTo, ease);
  pos.x += sin(p * 3.14159) * 0.55;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = mix(10.0, 3.0, aTail) * uPixelRatio * (24.0 / max(4.0, -mv.z));
  vTail = aTail;
}
`;

const ROCKET_FRAG = `
uniform float uOpacity;
varying float vTail;
void main() {
  if (uOpacity <= 0.01) discard;
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float glow = exp(-d * d * 6.5);
  vec3 col = mix(vec3(1.0, 0.94, 0.78), vec3(0.95, 0.64, 0.34), vTail);
  gl_FragColor = vec4(col, glow * (1.0 - vTail * 0.75) * uOpacity);
}
`;

class StormFinale {
  constructor(canvas, { reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    this.active = false;
    this.muted = false;
    this.frame = 0;
    this.lastTime = 0;
    this.messageVisible = false;
    this.sceneBuilt = false;
    this.publicAsset = (p) => "./" + p;
    this.audio = this.createAudioAssets();
    this.audioTimers = [];
    this.random = createRng(7292005);
    this._lastDatasetSync = 0;

    this.boundResize = () => this.resize();
    this.boundVisibility = () => this.onVisibilityChange();
    this.render = this.render.bind(this);
    document.addEventListener("visibilitychange", this.boundVisibility);
  }

  ensureScene() {
    if (this.sceneBuilt) return;
    this.sceneBuilt = true;

    const isMobile = innerWidth <= 760;
    const dpr = Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 2);

    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: !isMobile,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearColor(0x04070b, 1);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(52, 1, 0.1, 180);
    this.camera.position.set(0, 2.2, 12);
    this.cameraTarget = new Vector3(0, 4.5, -24);

    this.buildBackdrop();
    this.buildGpuRain(isMobile);
    this.buildLightning();
    this.buildGpuFireworks(isMobile, dpr);
    this.resize();
    addEventListener("resize", this.boundResize);
    this.renderState(0);
  }

  createAudioAssets() {
    const make = (src, { loop = false, volume = 1 } = {}) => {
      const a = new Audio();
      a.preload = "none";
      a.loop = loop;
      a.volume = volume;
      a.muted = this.muted;
      a.src = src;
      return a;
    };
    return {
      musicBox: make(this.publicAsset("assets/audio/music-box.mp3"), { loop: true, volume: 0.2 }),
      rain: make(this.publicAsset("assets/audio/rain-real-loop-v1.mp3"), { loop: true, volume: 0 }),
      thunder: make(this.publicAsset("assets/audio/thunder-real-v1.mp3"), { volume: 0.68 }),
      firework: make(this.publicAsset("assets/audio/firework-distance-main-v2.mp3"), { volume: 0.96 }),
      fireworkLeft: make(this.publicAsset("assets/audio/firework-distance-left-v2.mp3"), { volume: 0.56 }),
      fireworkRight: make(this.publicAsset("assets/audio/firework-distance-right-v2.mp3"), { volume: 0.5 }),
    };
  }

  startMusicBox() {
    if (this.muted) return;
    this.audio.musicBox.volume = this.active ? 0.1 : 0.2;
    this.playAudio("musicBox");
  }

  playAudio(key, { restart = false } = {}) {
    const a = this.audio[key];
    if (!a) return;
    if (restart) {
      try {
        a.currentTime = 0;
      } catch {}
    }
    const label = "audio" + key[0].toUpperCase() + key.slice(1);
    a.play()
      .then(() => {
        document.body.dataset[label] = "playing";
      })
      .catch(() => {
        document.body.dataset[label] = "blocked";
      });
  }

  playFinaleAudio() {
    if (this.muted) return;
    this.audio.rain.volume = 0;
    this.fadeAudio(this.audio.musicBox, 0, 720, { pauseAtEnd: true, datasetKey: "musicBox" });
    this.playAudio("rain", { restart: true });
    this.fadeAudio(this.audio.rain, 0.72, 1200);

    const schedule = (key, delay) => {
      const id = setTimeout(() => {
        if (this.active && !this.muted) this.playAudio(key, { restart: true });
      }, delay);
      this.audioTimers.push(id);
    };
    schedule("thunder", 4900);
    schedule("firework", 6350);
    schedule("fireworkLeft", 6900);
    schedule("fireworkRight", 7400);
  }

  fadeAudio(audio, targetVol, duration, { pauseAtEnd = false, datasetKey = "" } = {}) {
    const startAt = performance.now();
    const startVol = audio.volume;
    const step = (now) => {
      if (!this.active || this.muted) return;
      const p = clamp01((now - startAt) / duration);
      audio.volume = startVol + (targetVol - startVol) * easeInOutCubic(p);
      if (p < 1) {
        requestAnimationFrame(step);
      } else if (pauseAtEnd) {
        audio.pause();
        audio.currentTime = 0;
        if (datasetKey) {
          document.body.dataset["audio" + datasetKey[0].toUpperCase() + datasetKey.slice(1)] = "stopped";
        }
      }
    };
    requestAnimationFrame(step);
  }

  stopFinaleAudio() {
    this.audioTimers.forEach(clearTimeout);
    this.audioTimers.length = 0;
    for (const key of ["rain", "thunder", "firework", "fireworkLeft", "fireworkRight"]) {
      const a = this.audio[key];
      a.pause();
      try {
        a.currentTime = 0;
      } catch {}
      document.body.dataset["audio" + key[0].toUpperCase() + key.slice(1)] = "stopped";
    }
    this.audio.musicBox.volume = 0.2;
  }

  buildBackdrop() {
    this.backdropUniforms = {
      uAlley: { value: null },
      uCloud: { value: null },
      uAlleyReady: { value: 0 },
      uCloudReady: { value: 0 },
      uAspect: { value: innerWidth / Math.max(1, innerHeight) },
      uTime: { value: 0 },
      uLookUp: { value: 0 },
      uLightning: { value: 0 },
      uFwGlow: { value: 0 },
      uFwCenter: { value: new Vector2(0.5, 0.65) },
      uFwColor: { value: new Color(0xffc980) },
    };
    const mat = new ShaderMaterial({
      uniforms: this.backdropUniforms,
      vertexShader: BACKDROP_VERT,
      fragmentShader: BACKDROP_FRAG,
      depthWrite: false,
      depthTest: false,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    quad.renderOrder = -10;
    this.scene.add(quad);

    const loader = new TextureLoader();
    loader.load(this.publicAsset("assets/storm-alley-backplate-v1.webp"), (tex) => {
      tex.colorSpace = SRGBColorSpace;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      this.backdropUniforms.uAlley.value = tex;
      this.backdropUniforms.uAlleyReady.value = 1;
      if (!this.active) this.renderState(0);
    });
    loader.load(this.publicAsset("assets/storm-cloud-bank-v1.webp"), (tex) => {
      tex.colorSpace = SRGBColorSpace;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      this.backdropUniforms.uCloud.value = tex;
      this.backdropUniforms.uCloudReady.value = 1;
    });
  }

  buildGpuRain(isMobile) {
    const count = isMobile ? 1050 : 2200;
    const pos = new Float32Array(count * 6);
    const speed = new Float32Array(count * 2);
    const len = new Float32Array(count * 2);
    const end = new Float32Array(count * 2);
    const alpha = new Float32Array(count * 2);

    for (let i = 0; i < count; i++) {
      const layer = this.random();
      const x = (this.random() - 0.5) * 32;
      const y = this.random() * 26;
      const z = 4 - layer * 28;
      const spd = 13 + (1 - layer) * 18 + this.random() * 6;
      const l = 0.35 + (1 - layer) * 0.72 + this.random() * 0.25;
      const a = 0.14 + (1 - layer) * 0.34;

      const pIdx = i * 6;
      pos[pIdx] = x;
      pos[pIdx + 1] = y;
      pos[pIdx + 2] = z;
      pos[pIdx + 3] = x;
      pos[pIdx + 4] = y;
      pos[pIdx + 5] = z;

      const vIdx = i * 2;
      speed[vIdx] = speed[vIdx + 1] = spd;
      len[vIdx] = len[vIdx + 1] = l;
      end[vIdx] = 0;
      end[vIdx + 1] = 1;
      alpha[vIdx] = alpha[vIdx + 1] = a;
    }

    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("aSpeed", new BufferAttribute(speed, 1));
    geo.setAttribute("aLen", new BufferAttribute(len, 1));
    geo.setAttribute("aEnd", new BufferAttribute(end, 1));
    geo.setAttribute("aAlpha", new BufferAttribute(alpha, 1));

    this.rainUniforms = {
      uTime: { value: 0 },
      uLookUp: { value: 0 },
      uOpacity: { value: 0 },
      uFlash: { value: 0 },
    };
    const mat = new ShaderMaterial({
      uniforms: this.rainUniforms,
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      transparent: true,
      depthWrite: false,
      blending: 1,
    });
    const lines = new LineSegments(geo, mat);
    lines.frustumCulled = false;
    this.scene.add(lines);
  }

  buildLightning() {
    const segs = [];
    const pushSeg = (a, b) => segs.push(a.x, a.y, a.z, b.x, b.y, b.z);
    let cur = new Vector3(-6.2, 16.5, -26);
    const trunk = [cur.clone()];
    for (let i = 0; i < 12; i++) {
      const next = new Vector3(
        cur.x + (this.random() - 0.44) * 1.4,
        cur.y - (0.65 + this.random() * 0.55),
        cur.z + (this.random() - 0.5) * 0.3
      );
      pushSeg(cur, next);
      trunk.push(next.clone());
      cur = next;
    }
    for (const idx of [3, 6, 8]) {
      const dir = idx % 2 ? 1 : -1;
      let b = trunk[idx].clone();
      for (let i = 0; i < 4; i++) {
        const next = b.clone().add(new Vector3(dir * (0.45 + this.random() * 0.7), -(0.4 + this.random() * 0.55), 0));
        pushSeg(b, next);
        b = next;
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(segs, 3));
    this.lightningGlowMat = new LineBasicMaterial({ color: 0x9ec8f2, transparent: true, opacity: 0, blending: 2, depthWrite: false });
    this.lightningCoreMat = new LineBasicMaterial({ color: 0xf4f9ff, transparent: true, opacity: 0, blending: 2, depthWrite: false });
    this.scene.add(new LineSegments(geo, this.lightningGlowMat), new LineSegments(geo, this.lightningCoreMat));
  }

  buildGpuFireworks(isMobile, dpr) {
    // 1. Ascending golden rocket with soft comet trail (t = 6.35 .. 8.2s)
    const rocketSteps = 22;
    const rocketPos = new Float32Array(rocketSteps * 3);
    const rocketTail = new Float32Array(rocketSteps);
    for (let i = 0; i < rocketSteps; i++) rocketTail[i] = i / (rocketSteps - 1);
    const rocketGeo = new BufferGeometry();
    rocketGeo.setAttribute("position", new BufferAttribute(rocketPos, 3));
    rocketGeo.setAttribute("aTail", new BufferAttribute(rocketTail, 1));
    this.rocketUniforms = {
      uProgress: { value: 0 },
      uFrom: { value: new Vector3(0.4, 3.5, -24) },
      uTo: { value: new Vector3(0.5, 16.4, -24) },
      uOpacity: { value: 0 },
      uPixelRatio: { value: dpr },
    };
    const rocketPts = new Points(
      rocketGeo,
      new ShaderMaterial({
        uniforms: this.rocketUniforms,
        vertexShader: ROCKET_VERT,
        fragmentShader: ROCKET_FRAG,
        transparent: true,
        depthWrite: false,
        blending: 2,
      })
    );
    rocketPts.frustumCulled = false;
    this.scene.add(rocketPts);

    // 2. Unified GPU bursts: 3 grand hero bursts + 3 gentle looping ambient finale bursts
    const scale = isMobile ? 0.58 : 1.0;
    this.burstMeta = [
      // Hero 1: Grand Champagne Gold & Ivory Chrysanthemum (center-high)
      {
        origin: [0.5, 16.4, -24],
        start: 8.2,
        dur: 5.0,
        loop: 0,
        count: Math.round(1600 * scale),
        speed: [6.4, 15.6],
        drag: 0.9,
        gravity: 2.25,
        size: 18.0,
        palette: [0xffe0a3, 0xfff5dc, 0xf2b578, 0xe89970],
        screenPos: [0.51, 0.7],
      },
      // Hero 2: Warm Rose Amber Peony (left-high)
      {
        origin: [-8.2, 15.2, -27],
        start: 8.76,
        dur: 4.5,
        loop: 0,
        count: Math.round(920 * scale),
        speed: [5.0, 12.2],
        drag: 0.94,
        gravity: 2.1,
        size: 15.0,
        palette: [0xffc694, 0xf7a49e, 0xfff0d8, 0xe6b97a],
        screenPos: [0.27, 0.66],
      },
      // Hero 3: Silver Moonlight & Gold Willow (right-high)
      {
        origin: [8.6, 14.8, -28],
        start: 9.22,
        dur: 4.6,
        loop: 0,
        count: Math.round(960 * scale),
        speed: [5.2, 12.6],
        drag: 0.92,
        gravity: 2.15,
        size: 15.5,
        palette: [0xfff0c8, 0xdcebf7, 0xf0be7a, 0xffe4b8],
        screenPos: [0.74, 0.64],
      },
      // Continuous post-climax ambient fireworks (keep sky alive & dreamy forever!)
      {
        origin: [-6.8, 16.2, -30],
        start: 12.2,
        dur: 4.4,
        loop: 9.0,
        count: Math.round(520 * scale),
        speed: [4.5, 10.6],
        drag: 0.96,
        gravity: 1.95,
        size: 13.5,
        palette: [0xffd89c, 0xfff2d6, 0xe8a87e],
        screenPos: [0.31, 0.68],
      },
      {
        origin: [7.2, 16.8, -31],
        start: 15.2,
        dur: 4.4,
        loop: 9.0,
        count: Math.round(520 * scale),
        speed: [4.4, 10.4],
        drag: 0.96,
        gravity: 1.95,
        size: 13.5,
        palette: [0xffe4b2, 0xd8e8f5, 0xf2ba7e],
        screenPos: [0.7, 0.7],
      },
      {
        origin: [0.2, 17.5, -32],
        start: 18.2,
        dur: 4.6,
        loop: 9.0,
        count: Math.round(600 * scale),
        speed: [4.8, 11.4],
        drag: 0.94,
        gravity: 2.0,
        size: 14.2,
        palette: [0xffe0a8, 0xf6b2a2, 0xfff6e2],
        screenPos: [0.5, 0.72],
      },
    ];

    const totalPts = this.burstMeta.reduce((acc, b) => acc + b.count, 0);
    const pOrigin = new Float32Array(totalPts * 3);
    const pVel = new Float32Array(totalPts * 3);
    const pCol = new Float32Array(totalPts * 3);
    const pStart = new Float32Array(totalPts);
    const pDur = new Float32Array(totalPts);
    const pDrag = new Float32Array(totalPts);
    const pGrav = new Float32Array(totalPts);
    const pSize = new Float32Array(totalPts);
    const pSeed = new Float32Array(totalPts);
    const pLoop = new Float32Array(totalPts);
    const pDummy = new Float32Array(totalPts * 3);

    // 45% of particles also get curved willow trails
    const trailStride = 2;
    const totalTrails = Math.ceil(totalPts / trailStride);
    const tOrigin = new Float32Array(totalTrails * 6);
    const tVel = new Float32Array(totalTrails * 6);
    const tCol = new Float32Array(totalTrails * 6);
    const tStart = new Float32Array(totalTrails * 2);
    const tDur = new Float32Array(totalTrails * 2);
    const tDrag = new Float32Array(totalTrails * 2);
    const tGrav = new Float32Array(totalTrails * 2);
    const tEnd = new Float32Array(totalTrails * 2);
    const tLoop = new Float32Array(totalTrails * 2);
    const tDummy = new Float32Array(totalTrails * 6);

    let pi = 0;
    let ti = 0;
    for (const b of this.burstMeta) {
      const cols = b.palette.map((hex) => new Color(hex));
      for (let i = 0; i < b.count; i++) {
        // Spherical Fibonacci + jitter shell distribution for realistic 3D peony volume
        const u = this.random() * 2 - 1;
        const theta = this.random() * Math.PI * 2;
        const rShell = i < b.count * 0.72 ? 0.84 + this.random() * 0.18 : 0.32 + this.random() * 0.48;
        const rad = Math.sqrt(Math.max(0, 1 - u * u));
        const spd = (b.speed[0] + this.random() * (b.speed[1] - b.speed[0])) * rShell;

        const vx = rad * Math.cos(theta) * spd;
        const vy = u * spd * 0.92;
        const vz = rad * Math.sin(theta) * spd * 0.45;
        const col = cols[i % cols.length];
        const dur = b.dur * (0.78 + this.random() * 0.28);

        const k = pi * 3;
        pOrigin[k] = b.origin[0];
        pOrigin[k + 1] = b.origin[1];
        pOrigin[k + 2] = b.origin[2];
        pVel[k] = vx;
        pVel[k + 1] = vy;
        pVel[k + 2] = vz;
        pCol[k] = col.r;
        pCol[k + 1] = col.g;
        pCol[k + 2] = col.b;
        pStart[pi] = b.start;
        pDur[pi] = dur;
        pDrag[pi] = b.drag * (0.9 + this.random() * 0.22);
        pGrav[pi] = b.gravity;
        pSize[pi] = b.size * (0.62 + this.random() * 0.65);
        pSeed[pi] = this.random();
        pLoop[pi] = b.loop;

        if (pi % trailStride === 0 && ti < totalTrails) {
          const tk = ti * 6;
          tOrigin[tk] = tOrigin[tk + 3] = b.origin[0];
          tOrigin[tk + 1] = tOrigin[tk + 4] = b.origin[1];
          tOrigin[tk + 2] = tOrigin[tk + 5] = b.origin[2];
          tVel[tk] = tVel[tk + 3] = vx;
          tVel[tk + 1] = tVel[tk + 4] = vy;
          tVel[tk + 2] = tVel[tk + 5] = vz;
          tCol[tk] = tCol[tk + 3] = col.r;
          tCol[tk + 1] = tCol[tk + 4] = col.g;
          tCol[tk + 2] = tCol[tk + 5] = col.b;
          const tv = ti * 2;
          tStart[tv] = tStart[tv + 1] = b.start;
          tDur[tv] = tDur[tv + 1] = dur * 0.88;
          tDrag[tv] = tDrag[tv + 1] = pDrag[pi];
          tGrav[tv] = tGrav[tv + 1] = b.gravity;
          tEnd[tv] = 0;
          tEnd[tv + 1] = 1;
          tLoop[tv] = tLoop[tv + 1] = b.loop;
          ti++;
        }
        pi++;
      }
    }

    const ptGeo = new BufferGeometry();
    ptGeo.setAttribute("position", new BufferAttribute(pDummy, 3));
    ptGeo.setAttribute("aOrigin", new BufferAttribute(pOrigin, 3));
    ptGeo.setAttribute("aVel", new BufferAttribute(pVel, 3));
    ptGeo.setAttribute("aColor", new BufferAttribute(pCol, 3));
    ptGeo.setAttribute("aStart", new BufferAttribute(pStart, 1));
    ptGeo.setAttribute("aDur", new BufferAttribute(pDur, 1));
    ptGeo.setAttribute("aDrag", new BufferAttribute(pDrag, 1));
    ptGeo.setAttribute("aGravity", new BufferAttribute(pGrav, 1));
    ptGeo.setAttribute("aSize", new BufferAttribute(pSize, 1));
    ptGeo.setAttribute("aSeed", new BufferAttribute(pSeed, 1));
    ptGeo.setAttribute("aLoop", new BufferAttribute(pLoop, 1));

    this.fwPointUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: dpr },
    };
    const fwPoints = new Points(
      ptGeo,
      new ShaderMaterial({
        uniforms: this.fwPointUniforms,
        vertexShader: FW_POINT_VERT,
        fragmentShader: FW_POINT_FRAG,
        transparent: true,
        depthWrite: false,
        blending: 2,
      })
    );
    fwPoints.frustumCulled = false;

    const trGeo = new BufferGeometry();
    trGeo.setAttribute("position", new BufferAttribute(tDummy, 3));
    trGeo.setAttribute("aOrigin", new BufferAttribute(tOrigin, 3));
    trGeo.setAttribute("aVel", new BufferAttribute(tVel, 3));
    trGeo.setAttribute("aColor", new BufferAttribute(tCol, 3));
    trGeo.setAttribute("aStart", new BufferAttribute(tStart, 1));
    trGeo.setAttribute("aDur", new BufferAttribute(tDur, 1));
    trGeo.setAttribute("aDrag", new BufferAttribute(tDrag, 1));
    trGeo.setAttribute("aGravity", new BufferAttribute(tGrav, 1));
    trGeo.setAttribute("aEnd", new BufferAttribute(tEnd, 1));
    trGeo.setAttribute("aLoop", new BufferAttribute(tLoop, 1));

    this.fwTrailUniforms = { uTime: { value: 0 } };
    const fwTrails = new LineSegments(
      trGeo,
      new ShaderMaterial({
        uniforms: this.fwTrailUniforms,
        vertexShader: FW_TRAIL_VERT,
        fragmentShader: FW_TRAIL_FRAG,
        transparent: true,
        depthWrite: false,
        blending: 2,
      })
    );
    fwTrails.frustumCulled = false;

    this.scene.add(fwTrails, fwPoints);
  }

  resize() {
    if (!this.renderer) return;
    const w = innerWidth;
    const h = innerHeight;
    const isMobile = w <= 760;
    const dpr = Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.backdropUniforms.uAspect.value = w / Math.max(1, h);
    this.fwPointUniforms.uPixelRatio.value = dpr;
    this.rocketUniforms.uPixelRatio.value = dpr;
    this.renderState(this.active ? this.lastTime : 0);
  }

  renderState(t) {
    if (!this.renderer) return;
    this.lastTime = t;

    const lookUp = easeInOutCubic(invLerp(t, 5.05, 1.3));
    const launchP = invLerp(t, 6.35, 1.85);
    const launching = launchP > 0 && t < 8.22;

    // Gentle camera pan & tilt up toward the firework sky
    const sway = this.reducedMotion ? 0 : Math.sin(t * 1.1) * 0.16;
    this.camera.position.set(sway * (1 - lookUp * 0.4), 2.2 + lookUp * 1.2, 12.0 - Math.min(t * 0.18, 1.4));
    this.cameraTarget.set(0, 3.6 + lookUp * 9.8, -24);
    this.camera.lookAt(this.cameraTarget);

    // Lightning pulse synced with thunder audio (~4.9s - 5.3s)
    const preFlash = clamp01(1 - Math.abs(t - 4.78) / 0.45) * 0.16;
    const bolt1 = clamp01(1 - Math.abs(t - 5.05) / 0.1);
    const bolt2 = clamp01(1 - Math.abs(t - 5.22) / 0.08) * 0.56;
    const bolt = Math.max(bolt1, bolt2);
    const stormFlash = clamp01(preFlash + bolt);

    this.lightningCoreMat.opacity = bolt;
    this.lightningGlowMat.opacity = bolt * 0.55;

    // Compute aggregate sky glow from active firework bursts (pure scalar math, ~0.005ms)
    let fwGlow = 0;
    let glowX = 0.5;
    let glowY = 0.68;
    let glowHex = 0xffc980;
    for (const b of this.burstMeta) {
      let age = t - b.start;
      if (b.loop > 0 && age >= 0) age = age % b.loop;
      if (age >= 0 && age < 1.35) {
        const strength = (1 - age / 1.35) ** 1.6 * (b.loop > 0 ? 0.58 : 1.0);
        if (strength > fwGlow) {
          fwGlow = strength;
          glowX = b.screenPos[0];
          glowY = b.screenPos[1];
          glowHex = b.palette[0];
        }
      }
    }

    // Update GPU uniforms (zero buffer uploads!)
    this.backdropUniforms.uTime.value = t;
    this.backdropUniforms.uLookUp.value = lookUp;
    this.backdropUniforms.uLightning.value = stormFlash;
    this.backdropUniforms.uFwGlow.value = fwGlow;
    this.backdropUniforms.uFwCenter.value.set(glowX, glowY);
    this.backdropUniforms.uFwColor.value.setHex(glowHex);

    this.rainUniforms.uTime.value = t;
    this.rainUniforms.uLookUp.value = lookUp;
    this.rainUniforms.uOpacity.value = (this.reducedMotion ? 0.25 : 0.62) * clamp01((t - 0.05) / 0.6);
    this.rainUniforms.uFlash.value = clamp01(stormFlash * 0.8 + fwGlow * 0.45);

    this.rocketUniforms.uProgress.value = launchP;
    this.rocketUniforms.uOpacity.value = launching ? 1.0 : 0.0;

    this.fwPointUniforms.uTime.value = t;
    this.fwTrailUniforms.uTime.value = t;

    const now = performance.now();
    if (now - this._lastDatasetSync > 250 || t === 0) {
      this._lastDatasetSync = now;
      document.body.dataset.stormLookUp = lookUp.toFixed(3);
      document.body.dataset.stormLightning = bolt.toFixed(3);
      document.body.dataset.stormTime = t.toFixed(3);
      document.body.dataset.stormFirework = launchP.toFixed(3);
    }

    this.renderer.render(this.scene, this.camera);
  }

  setMuted(muted) {
    this.muted = muted;
    Object.values(this.audio).forEach((a) => {
      a.muted = muted;
    });
    if (!muted) {
      if (this.active) this.playAudio("rain");
      else this.startMusicBox();
    }
  }

  onVisibilityChange() {
    if (!this.active) return;
    if (document.hidden) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else if (!this.frame && !this.reducedMotion) {
      this.frame = requestAnimationFrame(this.render);
    }
  }

  play() {
    if (this.active) return;
    this.ensureScene();
    this.active = true;
    this.startedAt = performance.now();
    this.lastTime = 0;
    this.messageVisible = false;

    document.body.classList.add("storm-sequence");
    document.body.classList.remove("storm-message-visible");
    document.querySelector("#stormMessage")?.setAttribute("aria-hidden", "true");

    this.playFinaleAudio();

    if (this.reducedMotion) {
      this.revealMessage();
      this.renderState(9.4);
      return;
    }
    this.frame = requestAnimationFrame(this.render);
  }

  reset() {
    this.active = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.messageVisible = false;
    document.body.classList.remove("storm-sequence", "storm-message-visible");
    document.querySelector("#stormMessage")?.setAttribute("aria-hidden", "true");
    this.stopFinaleAudio();
    if (this.sceneBuilt) this.renderState(0);
  }

  render(now) {
    if (!this.active) return;
    const t = (now - this.startedAt) / 1000;
    // Uncapped native refresh rate (full 120Hz smooth!)
    this.renderState(t);
    if (t >= 11.4 && !this.messageVisible) this.revealMessage();
    this.frame = requestAnimationFrame(this.render);
  }

  revealMessage() {
    this.messageVisible = true;
    document.body.classList.add("storm-message-visible");
    const el = document.querySelector("#stormMessage");
    if (!el) return;
    el.setAttribute("aria-hidden", "false");
    const p = el.querySelector("p");
    if (p) p.textContent = "七凉，生日快乐喵";
    this.audio.rain.volume = 0.58;
  }
}

/* ==========================================================================
   4. GiftStage — Minimalist Zero-Text Photo Gift (120Hz Compositor Only)
   ========================================================================== */
class GiftStage {
  constructor(stageEl, handleEl, { reducedMotion = false, onOpen = () => {}, onAudioUnlock = () => {} } = {}) {
    this.stage = stageEl;
    this.handle = handleEl;
    this.closedPhoto = document.querySelector("#giftPhotoClosed");
    this.openPhoto = document.querySelector("#giftPhotoOpen");
    this.reducedMotion = reducedMotion;
    this.onOpen = onOpen;
    this.onAudioUnlock = onAudioUnlock;
    this.progress = 0;
    this.dragging = false;
    this.opened = false;
    this.startX = 0;
    this.startProgress = 0;
    this.bind();
    this.update();
  }

  bind() {
    const onDown = (e) => {
      if (this.opened || this.dragging || (e.button !== undefined && e.button !== 0)) return;
      if (e.target.closest("#secretHeart")) return;
      this.dragging = true;
      this.startX = e.clientX;
      this.startProgress = this.progress;
      document.body.classList.add("is-gift-dragging");
      e.currentTarget?.setPointerCapture?.(e.pointerId);
      this.startFriction();
    };
    const onMove = (e) => {
      if (!this.dragging || this.opened) return;
      const dist = Math.max(100, Math.min(innerWidth * 0.22, 240));
      const mult = e.pointerType === "touch" ? 1.28 : 1;
      this.setProgress(this.startProgress + (Math.abs(e.clientX - this.startX) / dist) * mult);
    };
    const onUp = (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      document.body.classList.remove("is-gift-dragging");
      this.stopFriction();
      if (Math.abs((e?.clientX ?? this.startX) - this.startX) < 10 && !this.opened) {
        this.complete();
        return;
      }
      if (this.progress > 0.5) {
        this.complete();
      } else {
        gsap.to(this, { progress: 0, duration: 0.72, ease: "elastic.out(1, 0.55)", onUpdate: () => this.update() });
      }
    };

    this.handle.addEventListener("pointerdown", onDown);
    this.stage.addEventListener("pointerdown", onDown);
    addEventListener("pointermove", onMove, { passive: true });
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onUp);

    this.handle.addEventListener("keydown", (e) => {
      if (["ArrowRight", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        this.setProgress(this.progress + 0.14);
      } else if (["ArrowLeft", "ArrowDown"].includes(e.key)) {
        e.preventDefault();
        this.setProgress(this.progress - 0.14);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this.complete();
      }
    });
  }

  setProgress(v) {
    this.progress = clamp01(v);
    this.update();
    if (this.progress >= 0.56) this.complete();
  }

  update() {
    const p = this.progress;
    this.handle.style.setProperty("--gift-progress", p.toFixed(3));
    if (this.closedPhoto && this.openPhoto) {
      const t = clamp01((p - 0.14) / 0.78);
      this.closedPhoto.style.opacity = String(1 - t);
      this.closedPhoto.style.transform = `translate3d(${(-p * 1.8).toFixed(2)}%,${(p * 0.5).toFixed(2)}%,0) scale(${(1 + p * 0.018).toFixed(4)}) rotate(${(-p * 0.35).toFixed(2)}deg)`;
      this.openPhoto.style.opacity = String(t);
      this.openPhoto.style.transform = `translate3d(${((1 - t) * 2.5).toFixed(2)}%,${((1 - t) * 0.8).toFixed(2)}%,0) scale(${(0.965 + t * 0.035).toFixed(4)})`;
    }
  }

  complete() {
    if (this.opened) return;
    this.opened = true;
    this.stopFriction();
    this.onAudioUnlock();
    this.handle.disabled = true;
    document.body.classList.add("gift-opening");
    if (this.reducedMotion) {
      this.progress = 1;
      this.update();
      this.onOpen();
      return;
    }
    gsap
      .timeline()
      .to(this, { progress: 1, duration: 0.44, ease: "power2.out", onUpdate: () => this.update() })
      .call(this.onOpen, [], 0.62);
  }

  startFriction() {
    if (this.reducedMotion) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.audioContext ||= new Ctx();
    if (this.audioContext.state === "suspended") this.audioContext.resume().catch(() => {});
    const len = Math.floor(this.audioContext.sampleRate * 0.7);
    const buf = this.audioContext.createBuffer(1, len, this.audioContext.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = (Math.random() * 2 - 1) * (0.24 + Math.sin(i * 0.017) * 0.08);
    }
    const src = this.audioContext.createBufferSource();
    const filter = this.audioContext.createBiquadFilter();
    const gain = this.audioContext.createGain();
    src.buffer = buf;
    src.loop = true;
    filter.type = "bandpass";
    filter.frequency.value = 1050;
    filter.Q.value = 0.65;
    gain.gain.value = 0.035;
    src.connect(filter).connect(gain).connect(this.audioContext.destination);
    src.start();
    this.frictionSource = src;
  }

  stopFriction() {
    try {
      this.frictionSource?.stop();
    } catch {}
    this.frictionSource = null;
  }
}

/* ==========================================================================
   5. Experience Controller
   ========================================================================== */
const assetUrl = (name) => new URL(name, import.meta.url).href;
const IMG_OPENING = assetUrl("opening-BpYN14ce.jpg");
const IMG_FIRST_LIGHT = assetUrl("first-light-Cv2_6zMF.jpg");
const IMG_COAST = assetUrl("coast-uLd8JpGS.jpg");
const IMG_MEADOW = assetUrl("meadow-pLzhwoA2.jpg");
const IMG_DUSK = assetUrl("dusk-DQK89EgV.jpg");
const IMG_CLOSE = assetUrl("close-qELVdVBf.jpg");
const IMG_WINTER = assetUrl("winter-BUC-3aR8.jpg");
const IMG_FIREWORKS = assetUrl("fireworks-BS7UyfrE.jpg");
const IMG_EPILOGUE = assetUrl("epilogue-DWoMPp7e.jpg");

const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;
const PHASES = ["gift", "portal", "memory", "light", "finale"];
const PHASE_LABELS = ["GIFT", "CALIBRATION", "MEMORY FIELD", "HIDDEN LIGHT", "RAIN WALK"];

const params = new URLSearchParams(location.search);
const recipient = (params.get("to")?.trim() || "你").slice(0, 18);
const initialPhaseParam = params.get("phase");
document.querySelectorAll("[data-recipient]").forEach((el) => {
  el.textContent = recipient;
});

const stormFinale = new StormFinale(document.querySelector("#stormCanvas"), { reducedMotion: REDUCED_MOTION });
const giftStage = new GiftStage(document.querySelector("#gift"), document.querySelector("#giftRibbon"), {
  reducedMotion: REDUCED_MOTION,
  onOpen: () => goToPhase(1),
  onAudioUnlock: () => stormFinale.startMusicBox(),
});
const atmosphere = new AtmosphereScene(document.querySelector("#atmosphere"));

const portalEl = document.querySelector("#portal");
portalEl?.style.setProperty("--scope-fireworks", `url("${IMG_FIREWORKS}")`);
portalEl?.style.setProperty("--scope-opening", `url("${IMG_OPENING}")`);
portalEl?.style.setProperty("--scope-close", `url("${IMG_CLOSE}")`);
portalEl?.style.setProperty("--scope-dusk", `url("${IMG_DUSK}")`);

const MEMORY_SOURCES = [
  { src: IMG_OPENING, alt: "水面烟火中的合影", date: "01.01 / 00:09", caption: "我们站在新一年的第一束光里。" },
  { src: IMG_FIRST_LIGHT, alt: "夜色里靠近的合影", date: "10.22 / 03:30", caption: "原来虚拟世界也会留下真实温度。" },
  { src: IMG_COAST, alt: "明亮山野合影", date: "11.25 / 01:59", caption: "有一天，我们好像走到了世界边缘。" },
  { src: IMG_MEADOW, alt: "夜间草地合影", date: "11.25 / 02:09", caption: "认真和胡闹，都被同样认真地记住。" },
  { src: IMG_DUSK, alt: "云海暮色中的合影", date: "11.25 / 02:34", caption: "世界变暗的时候，我们刚好还在。" },
  { src: IMG_CLOSE, alt: "贴近镜头的合影", date: "11.25 / 23:54", caption: "镜头比我们更早知道距离正在消失。" },
  { src: IMG_WINTER, alt: "冬日房间合影", date: "12.20 / 06:13", caption: "普通的一天，也值得多留一盏灯。" },
  { src: IMG_FIREWORKS, alt: "烟花水面合影", date: "01.01 / 00:09", caption: "有些烟火不是结束，是坐标重新开始。" },
  { src: IMG_EPILOGUE, alt: "霓虹近景", date: "01.04 / 17:17", caption: "下一次睁眼，又会是一个新世界。" },
];

const memoryField = new MemoryField({
  el: document.querySelector("#memoryGrid"),
  sources: MEMORY_SOURCES,
  onFocus: openPhotoLightbox,
});

document.querySelector(".light-fallback")?.style.setProperty("--light-fallback-image", `url("${IMG_CLOSE}")`);

const phaseIndexEl = document.querySelector("#phaseIndex");
const phaseLabelEl = document.querySelector("#phaseLabel");
const transitionMask = document.querySelector(".transition-mask");
const secretHeartBtn = document.querySelector("#secretHeart");
const secretKeypadShell = document.querySelector("#secretKeypadShell");
const secretKeypad = document.querySelector("#secretKeypad");
const secretCodeReadout = document.querySelector("#secretCodeReadout");
const secretKeypadStatus = document.querySelector("#secretKeypadStatus");
const secretRoomOverlay = document.querySelector("#secretRoomOverlay");

let currentPhase = 0;
let isTransitioning = false;
let activeTimeline = null;
let transitionSeq = 0;
let lightRoomInstance = null;
let lightRoomPromise = null;
let lightRoomWanted = false;
let secretCode = "";
let secretRoomInstance = null;
let secretRoomPromise = null;
let prevFocusEl = null;

function setActivePhaseNodes(nodes, activeIndex) {
  for (const [idx, node] of [...nodes].entries()) {
    const active = idx === activeIndex;
    node.classList.toggle("is-active", active);
    node.inert = !active;
    node.setAttribute("aria-hidden", String(!active));
  }
}

function updateSecretReadout() {
  [...secretCodeReadout.children].forEach((span, idx) => {
    span.textContent = secretCode[idx] || "";
  });
  secretCodeReadout.setAttribute("aria-label", `已输入 ${secretCode.length} 位`);
}

function closeSecretKeypad({ restoreFocus = true } = {}) {
  if (!secretKeypadShell.classList.contains("is-open")) return;
  secretKeypadShell.classList.remove("is-open");
  secretKeypadShell.setAttribute("aria-hidden", "true");
  secretKeypadShell.inert = true;
  secretCode = "";
  secretKeypadStatus.textContent = "";
  secretKeypad.classList.remove("is-error");
  updateSecretReadout();
  if (restoreFocus) secretHeartBtn?.focus();
}

function openSecretKeypad() {
  if (currentPhase !== 0 || isTransitioning) return;
  prevFocusEl = document.activeElement;
  secretCode = "";
  updateSecretReadout();
  secretKeypadStatus.textContent = "";
  secretKeypadShell.inert = false;
  secretKeypadShell.setAttribute("aria-hidden", "false");
  secretKeypadShell.classList.add("is-open");
  secretKeypadShell.querySelector("[data-secret-digit]")?.focus();
}

async function openSecretRoom() {
  closeSecretKeypad({ restoreFocus: false });
  secretRoomOverlay.inert = false;
  secretRoomOverlay.setAttribute("aria-hidden", "false");
  secretRoomOverlay.classList.add("is-open");
  document.body.classList.add("secret-room-open");
  atmosphere.setActive(false);

  secretRoomPromise ||= import("./secret-room.js?v=20261212-cinema").then(({ SecretRoom }) => {
    secretRoomInstance = new SecretRoom(document.querySelector("#secretRoomCanvas"), {
      reducedMotion: REDUCED_MOTION,
    });
    return secretRoomInstance;
  });
  (await secretRoomPromise).open();
  document.querySelector("#closeSecretRoom")?.focus();
}

function closeSecretRoom() {
  if (!secretRoomOverlay.classList.contains("is-open")) return;
  secretRoomInstance?.close();
  secretRoomOverlay.classList.remove("is-open");
  secretRoomOverlay.setAttribute("aria-hidden", "true");
  secretRoomOverlay.inert = true;
  document.body.classList.remove("secret-room-open");
  (prevFocusEl || secretHeartBtn)?.focus?.();
}

function submitSecretCode() {
  if (String(secretCode).replace(/\D/g, "").slice(0, 3) === "729") {
    secretKeypadStatus.textContent = "坐标已解锁。";
    setTimeout(openSecretRoom, REDUCED_MOTION ? 0 : 180);
    return;
  }
  secretKeypadStatus.textContent = secretCode.length < 3 ? "需要三位数字。" : "不是这个数字。";
  secretKeypad.classList.remove("is-error");
  void secretKeypad.offsetWidth;
  secretKeypad.classList.add("is-error");
  if (secretCode.length >= 3) {
    secretCode = "";
    updateSecretReadout();
  }
}

function setLightRoomActive(active) {
  lightRoomWanted = active;
  if (!active) {
    lightRoomInstance?.setActive(false);
    return;
  }
  lightRoomPromise ||= import("./light-room.js?v=20261212-cinema")
    .then(({ LightRoom }) => {
      lightRoomInstance = new LightRoom(document.querySelector("#lightCanvas"));
      return lightRoomInstance;
    })
    .catch((err) => {
      console.warn("3D LightRoom fallback enabled.", err);
      document.documentElement.classList.add("light-failed");
      const helpSpan = document.querySelector(".light-help span");
      if (helpSpan) helpSpan.innerHTML = "当前设备使用静态光室<br>祝福内容仍然完整保留";
      return null;
    });
  lightRoomPromise.then((room) => room?.setActive(lightRoomWanted));
}

function syncUrlPhase(index, replace = false) {
  const url = new URL(location.href);
  if (index === 0) url.searchParams.delete("phase");
  else url.searchParams.set("phase", PHASES[index]);
  history[replace ? "replaceState" : "pushState"]({ phase: PHASES[index] }, "", url);
}

function setTransitioning(busy) {
  isTransitioning = busy;
  document.body.classList.toggle("is-transitioning", busy);
  document.querySelector("#experience").setAttribute("aria-busy", String(busy));
  for (const btn of document.querySelectorAll("#enterExperience, #giftRibbon, #enterPortal, #openLightRoom")) {
    btn.disabled = busy;
  }
}

function applyPhase(index, { syncUrl = false, replace = false } = {}) {
  if (currentPhase === 4 && index !== 4) stormFinale.reset();
  if (index !== 0) {
    closeSecretKeypad({ restoreFocus: false });
    closeSecretRoom();
  }
  currentPhase = index;
  setActivePhaseNodes(document.querySelectorAll(".phase"), index);
  phaseIndexEl.textContent = String(index).padStart(2, "0");
  phaseLabelEl.textContent = PHASE_LABELS[index];

  // Background WebGL dust runs ONLY on Phase 01 Portal (keeps Phase 02 at pure 120Hz)
  atmosphere.setActive(index === 1);
  memoryField.setActive(index === 2);
  setLightRoomActive(index === 3);

  document.body.dataset.phase = PHASES[index];
  document.body.classList.toggle("gift-scene-active", index === 0);
  if (index === 4) stormFinale.play();
  if (syncUrl) syncUrlPhase(index, replace);
}

/* Smooth cinematic darkroom fade transition (replaces harsh lime wipe) */
function goToPhase(index, { syncUrl = true, replace = false } = {}) {
  if (index < 0 || index >= PHASES.length) return;
  if (index === currentPhase) {
    if (syncUrl) syncUrlPhase(index, replace);
    return;
  }
  activeTimeline?.kill();
  const seq = ++transitionSeq;

  if (REDUCED_MOTION) {
    applyPhase(index, { syncUrl, replace });
    gsap.set(transitionMask, { autoAlpha: 0 });
    setTransitioning(false);
    return;
  }

  setTransitioning(true);
  activeTimeline = gsap.timeline({
    onComplete: () => {
      if (seq === transitionSeq) setTransitioning(false);
    },
  });
  activeTimeline
    .to(transitionMask, { autoAlpha: 1, duration: 0.28, ease: "power2.in" })
    .call(() => applyPhase(index, { syncUrl, replace }))
    .to(transitionMask, { autoAlpha: 0, duration: index === 4 ? 0.72 : 0.48, delay: 0.06, ease: "power2.out" });
}

function openPhotoLightbox(item) {
  if (document.querySelector(".focus-view")) return;
  const modal = document.createElement("div");
  modal.className = "focus-view";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", `${item.date}，${item.caption}`);
  modal.innerHTML = `<div class="focus-backdrop"></div><figure><img src="${item.src}" alt="${item.alt}"><figcaption><span>${item.date}</span><p>${item.caption}</p></figcaption></figure><button type="button" aria-label="关闭照片">×</button>`;

  const prev = document.activeElement;
  document.body.append(modal);
  memoryField.setActive(false);

  const close = () => {
    removeEventListener("keydown", onKey);
    gsap.to(modal, {
      opacity: 0,
      scale: 0.97,
      duration: REDUCED_MOTION ? 0 : 0.28,
      ease: "power2.in",
      onComplete: () => {
        modal.remove();
        if (currentPhase === 2) memoryField.setActive(true);
        prev?.focus?.();
      },
    });
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };

  modal.querySelector("button").addEventListener("click", close);
  modal.querySelector(".focus-backdrop").addEventListener("click", close);
  addEventListener("keydown", onKey);
  modal.querySelector("button").focus();

  gsap.fromTo(modal, { opacity: 0 }, { opacity: 1, duration: REDUCED_MOTION ? 0 : 0.34 });
  gsap.fromTo(
    modal.querySelector("figure"),
    { scale: 0.88, y: 14 },
    { scale: 1, y: 0, duration: REDUCED_MOTION ? 0 : 0.56, ease: "expo.out" }
  );
}

/* ---------------- Event Bindings ---------------- */
document.querySelector("#enterExperience").addEventListener("click", () => giftStage.complete());
document.querySelector("#enterPortal").addEventListener("click", () => goToPhase(2));
document.querySelector("#openLightRoom").addEventListener("click", () => goToPhase(3));

const finaleHref = `?to=${encodeURIComponent(recipient)}&phase=finale`;
document.querySelector("#openFinale").href = finaleHref;
document.querySelector("#navNext").href = finaleHref;
for (const link of document.querySelectorAll("#openFinale, #navNext")) {
  link.addEventListener("click", (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    goToPhase(4);
  });
}

document.querySelector('[data-go="portal"]').addEventListener("click", () => {
  if (isTransitioning) return;
  stormFinale.startMusicBox();
  goToPhase(1);
});

const soundToggleBtn = document.querySelector("#soundToggle");
let isMuted = false;
soundToggleBtn.addEventListener("click", () => {
  isMuted = !isMuted;
  stormFinale.setMuted(isMuted);
  soundToggleBtn.setAttribute("aria-pressed", String(isMuted));
  soundToggleBtn.setAttribute("aria-label", isMuted ? "开启音乐盒与环境声" : "关闭音乐盒与环境声");
  soundToggleBtn.querySelector("span").textContent = isMuted ? "MUSIC OFF" : "MUSIC BOX";
  if (!isMuted && !stormFinale.active) stormFinale.startMusicBox();
});

addEventListener(
  "pointerdown",
  () => {
    if (isMuted) return;
    if (stormFinale.active && document.body.dataset.audioRain === "blocked") {
      stormFinale.playAudio("rain");
    } else if (!stormFinale.active && currentPhase > 0 && document.body.dataset.audioMusicBox !== "playing") {
      stormFinale.startMusicBox();
    }
  },
  { passive: true, once: true }
);

document.querySelector("#replayButton").addEventListener("click", () => {
  stormFinale.reset();
  setTransitioning(false);
  stormFinale.play();
});

secretHeartBtn.addEventListener("click", openSecretKeypad);
document.querySelectorAll("[data-secret-close]").forEach((el) => el.addEventListener("click", () => closeSecretKeypad()));
document.querySelectorAll("[data-secret-digit]").forEach((el) =>
  el.addEventListener("click", () => {
    if (secretCode.length >= 3) return;
    secretCode += el.dataset.secretDigit;
    secretKeypadStatus.textContent = "";
    updateSecretReadout();
  })
);
document.querySelector("[data-secret-clear]").addEventListener("click", () => {
  secretCode = "";
  secretKeypadStatus.textContent = "";
  updateSecretReadout();
});
document.querySelector("[data-secret-enter]").addEventListener("click", submitSecretCode);
document.querySelector("#closeSecretRoom").addEventListener("click", closeSecretRoom);

addEventListener("keydown", (e) => {
  if (secretRoomOverlay.classList.contains("is-open")) {
    if (e.key === "Escape") closeSecretRoom();
    return;
  }
  if (!secretKeypadShell.classList.contains("is-open")) return;
  if (/^\d$/.test(e.key) && secretCode.length < 3) {
    secretCode += e.key;
    secretKeypadStatus.textContent = "";
    updateSecretReadout();
  } else if (e.key === "Backspace") {
    secretCode = secretCode.slice(0, -1);
    updateSecretReadout();
  } else if (e.key === "Enter") {
    submitSecretCode();
  } else if (e.key === "Escape") {
    closeSecretKeypad();
  }
});

// 120Hz frame-rate-independent custom cursor (pure translate3d, zero gsap tween overhead)
const cursorEl = document.querySelector(".cursor");
if (cursorEl && matchMedia("(hover: hover) and (pointer: fine)").matches) {
  let tx = innerWidth / 2;
  let ty = innerHeight / 2;
  let cx = tx;
  let cy = ty;
  let cursorFrame = 0;
  let lastT = performance.now();

  const tickCursor = (now) => {
    const dt = Math.min(0.033, (now - lastT) / 1000 || 0.0083);
    lastT = now;
    const a = 1 - Math.exp(-22 * dt);
    cx += (tx - cx) * a;
    cy += (ty - cy) * a;
    cursorEl.style.transform = `translate3d(${cx.toFixed(1)}px,${cy.toFixed(1)}px,0)`;
    if (Math.abs(tx - cx) > 0.25 || Math.abs(ty - cy) > 0.25) {
      cursorFrame = requestAnimationFrame(tickCursor);
    } else {
      cursorFrame = 0;
    }
  };

  addEventListener(
    "pointermove",
    (e) => {
      tx = e.clientX;
      ty = e.clientY;
      if (!cursorFrame) {
        lastT = performance.now();
        cursorFrame = requestAnimationFrame(tickCursor);
      }
    },
    { passive: true }
  );

  document.querySelectorAll("button, a").forEach((el) => {
    el.addEventListener("pointerenter", () => cursorEl.classList.add("is-hovering"));
    el.addEventListener("pointerleave", () => cursorEl.classList.remove("is-hovering"));
  });
}

addEventListener("popstate", () => {
  const p = new URLSearchParams(location.search).get("phase");
  applyPhase(Math.max(0, PHASES.indexOf(p)));
});

const startPhase = Math.max(0, PHASES.indexOf(initialPhaseParam));
applyPhase(startPhase);
if (startPhase === 1 && !REDUCED_MOTION) {
  gsap.from(".portal-copy > *", { y: 40, opacity: 0, duration: 1.05, stagger: 0.1, ease: "expo.out", delay: 0.16 });
  gsap.from(".scope-layer", { scale: 0.62, opacity: 0, duration: 1.35, stagger: 0.1, ease: "expo.out" });
}
