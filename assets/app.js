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
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  SRGBColorSpace,
  FogExp2,
  MeshBasicMaterial,
  TextureLoader,
  HemisphereLight,
  DirectionalLight,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  BoxGeometry,
  Matrix4,
  Quaternion,
  Euler,
  CylinderGeometry,
  PointLight,
  Group,
  SphereGeometry,
  TubeGeometry,
  CatmullRomCurve3,
  LineBasicMaterial,
  LineSegments,
  PointsMaterial,
  Line,
} from "./vendor-three-gsap.js";

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOutCubic = (v) => 1 - (1 - clamp01(v)) ** 3;
const easeInOutCubic = (v) => (v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2);
const invLerp = (v, start, dur) => clamp01((v - start) / dur);

function createRng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 4294967296);
}

/* ---------------- 1. Background Atmosphere (pauses when obscured) ---------------- */
class AtmosphereScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.active = false;
    this.pointer = new Vector2(0, 0);
    this.target = new Vector2(0, 0);
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.25));
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(45, 1, 0.1, 100);
    this.camera.position.z = 8;
    this.startedAt = performance.now();
    this.frame = 0;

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
    const count = innerWidth < 700 ? 600 : 1200;
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const r = 2.2 + Math.random() * 7;
      const a = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r + (Math.random() - 0.5) * 2;
      pos[i * 3 + 1] = Math.sin(a) * r * 0.58 + (Math.random() - 0.5) * 2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 8;
      size[i] = Math.random();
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
        uColor: { value: new Color(0x6c8cff) },
      },
      vertexShader: `attribute float aSize; uniform float uTime; varying float vAlpha; void main(){
        vec3 p=position; float wave=sin(uTime*.25+p.x*.55+p.y*.3); p.z+=wave*.16;
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_PointSize=(1.4+aSize*3.2)*(10./-mv.z);
        gl_Position=projectionMatrix*mv; vAlpha=.18+aSize*.6;
      }`,
      fragmentShader: `uniform vec3 uColor; varying float vAlpha; void main(){
        vec2 uv=gl_PointCoord-.5; float d=length(uv); float a=smoothstep(.5,0.,d)*vAlpha;
        vec3 c=mix(uColor*.72,uColor*1.28,gl_PointCoord.x); gl_FragColor=vec4(c,a);
      }`,
    });
    this.points = new Points(geo, mat);
    this.scene.add(this.points);

    const plane = new Mesh(
      new PlaneGeometry(18, 12),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uPointer: { value: this.pointer },
        },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `uniform float uTime; uniform vec2 uPointer; varying vec2 vUv;
          float n(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
          void main(){
            vec2 p=vUv-.5; float glow=.14/(length(p-uPointer*.12)+.08);
            float bands=sin((p.x+p.y*.5+uTime*.012)*26.)*.5+.5;
            float grain=n(vUv*900.+uTime);
            vec3 col=mix(vec3(.01,.015,.03),vec3(.1,.01,.18),bands*.12)+vec3(.02,.13,.2)*glow*.18;
            gl_FragColor=vec4(col,.68+grain*.025);
          }`,
      })
    );
    plane.position.z = -3;
    this.scene.add(plane);
    this.plane = plane;
  }

  setPhase(index) {
    const colors = [0x6c8cff, 0xc127ff, 0xff4d7d, 0xffc38a];
    this.points.material.uniforms.uColor.value.set(colors[index] || colors[0]);
  }

  setActive(active) {
    if (this.active === active) return;
    this.active = active;
    this.canvas.style.visibility = active ? "visible" : "hidden";
    if (active && !document.hidden) {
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
    if (this.active && !this.frame) this.render();
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false);
  }

  render = () => {
    if (!this.active) {
      this.frame = 0;
      return;
    }
    const t = (performance.now() - this.startedAt) / 1000;
    this.pointer.lerp(this.target, 0.035);
    this.points.material.uniforms.uTime.value = t;
    this.plane.material.uniforms.uTime.value = t;
    this.points.rotation.z = t * 0.008;
    this.points.rotation.x += (this.pointer.y * 0.08 - this.points.rotation.x) * 0.03;
    this.points.rotation.y += (this.pointer.x * 0.1 - this.points.rotation.y) * 0.03;
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.render);
  };
}

/* ---------------- 2. Memory Field (idle-skip + viewport cull) ---------------- */
class MemoryField {
  constructor({ el, sources, onFocus }) {
    this.el = el;
    this.sources = sources;
    this.onFocus = onFocus;
    this.active = false;
    this.items = [];
    this.frame = 0;
    this.resizeFrame = 0;
    this.needsLayout = true;
    this.lastSize = { width: 0, height: 0 };
    this.scroll = {
      ease: 0.075,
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

    for (const d of mapped) {
      for (const ox of [0, this.tile.w]) {
        for (const oy of [0, this.tile.h]) {
          this.createItem(d, ox, oy);
        }
      }
    }

    this.wrapW = this.tile.w * 2;
    this.wrapH = this.tile.h * 2;
    const initX = rx === null ? -this.winW * 0.12 : rx * this.tile.w;
    const initY = ry === null ? -this.winH * 0.18 : ry * this.tile.h;
    this.scroll.current.x = this.scroll.target.x = this.scroll.last.x = initX;
    this.scroll.current.y = this.scroll.target.y = this.scroll.last.y = initY;
    this.needsLayout = true;

    gsap.fromTo(
      this.items.map((item) => item.wrapper),
      { scale: 0.78, opacity: 0 },
      { scale: 1, opacity: 1, duration: 1.4, stagger: { each: 0.015, from: "random" }, ease: "expo.out" }
    );
  }

  createItem(d, ox, oy) {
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

    this.el.append(article);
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
    });
  }

  onWheel(e) {
    if (!this.active) return;
    e.preventDefault();
    this.scroll.target.x -= e.deltaX * 0.42;
    this.scroll.target.y -= e.deltaY * 0.42;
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

  render() {
    if (!this.active) {
      this.frame = 0;
      return;
    }

    const s = this.scroll;
    const moveDiff =
      Math.abs(s.target.x - s.current.x) +
      Math.abs(s.target.y - s.current.y) +
      Math.abs(s.delta.x) +
      Math.abs(s.delta.y) +
      Math.abs(this.pointer.x - this.pointer.cx) * 100 +
      Math.abs(this.pointer.y - this.pointer.cy) * 100 +
      Math.abs(this.pointer.pressed - this.pointer.cPressed) * 100;

    if (this.needsLayout || this.drag.active || moveDiff > 0.08) {
      this.needsLayout = false;
      s.current.x += (s.target.x - s.current.x) * s.ease;
      s.current.y += (s.target.y - s.current.y) * s.ease;
      s.delta.x += (s.current.x - s.last.x - s.delta.x) * 0.055;
      s.delta.y += (s.current.y - s.last.y - s.delta.y) * 0.055;
      this.pointer.cx += (this.pointer.x - this.pointer.cx) * 0.045;
      this.pointer.cy += (this.pointer.y - this.pointer.cy) * 0.045;
      this.pointer.cPressed += (this.pointer.pressed - this.pointer.cPressed) * 0.065;

      const dirX = s.current.x > s.last.x ? 1 : -1;
      const dirY = s.current.y > s.last.y ? 1 : -1;
      const imgScale = (1.12 + this.pointer.cPressed * 0.12).toFixed(3);

      for (const item of this.items) {
        const px = s.delta.x * 4.5 * item.ease + (this.pointer.cx - 0.5) * item.w * 0.25;
        const py = s.delta.y * 4.5 * item.ease + (this.pointer.cy - 0.5) * item.h * 0.25;
        let x = item.x + s.current.x + item.extraX + px;
        let y = item.y + s.current.y + item.extraY + py;

        if (dirX > 0 && x > this.winW) item.extraX -= this.wrapW;
        if (dirX < 0 && x + item.w < 0) item.extraX += this.wrapW;
        if (dirY > 0 && y > this.winH) item.extraY -= this.wrapH;
        if (dirY < 0 && y + item.h < 0) item.extraY += this.wrapH;

        x = item.x + s.current.x + item.extraX + px;
        y = item.y + s.current.y + item.extraY + py;

        const rot = Math.max(-8, Math.min(8, s.delta.x * 0.055)) * item.ease;
        item.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${rot.toFixed(2)}deg)`;

        const inView = x + item.w > -120 && x < this.winW + 120 && y + item.h > -120 && y < this.winH + 120;
        if (inView) {
          const tx = (-(this.pointer.cx - 0.5) * 4 * item.ease).toFixed(2);
          const ty = (-(this.pointer.cy - 0.5) * 4 * item.ease).toFixed(2);
          item.image.style.transform = `scale(${imgScale}) translate3d(${tx}%,${ty}%,0)`;
        }
      }

      s.last.x = s.current.x;
      s.last.y = s.current.y;
    }

    this.frame = requestAnimationFrame(this.render);
  }
}

/* ---------------- 3. Rain Walk Finale (lazy WebGL + zero per-frame GC) ---------------- */
function createUnitBoxGeo() {
  const geo = new BufferGeometry();
  geo.setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5,
        -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5,
        0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5,
        -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5,
        0.5, -0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5,
      ],
      3
    )
  );
  geo.setAttribute(
    "normal",
    new Float32BufferAttribute(
      [
        0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
        -1, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
        0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
      ],
      3
    )
  );
  return geo;
}

function createCityMesh(blocks) {
  const mesh = new InstancedMesh(createUnitBoxGeo(), new MeshLambertMaterial({ vertexColors: true }), blocks.length);
  const dummy = new Object3D();
  blocks.forEach((b, i) => {
    dummy.position.set(b.x, b.height / 2, b.z);
    dummy.scale.set(b.width, b.height, b.depth);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, new Color(b.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

const TIMELINE = Object.freeze({
  lookUpStart: 5.06,
  lookUpDuration: 1.05,
  umbrellaStart: 5.1,
  umbrellaDuration: 0.98,
  fireworkLaunchStart: 6.35,
  fireworkLaunchDuration: 1.95,
  fireworkVisibleProgress: 0.08,
});

function sampleTimeline(t) {
  const lookUp = easeInOutCubic(invLerp(t, TIMELINE.lookUpStart, TIMELINE.lookUpDuration));
  const umbrellaSweep = easeInOutCubic(invLerp(t, TIMELINE.umbrellaStart, TIMELINE.umbrellaDuration));
  const fireworkLaunchProgress = invLerp(t, TIMELINE.fireworkLaunchStart, TIMELINE.fireworkLaunchDuration);
  return {
    lookUp,
    umbrellaSweep,
    fireworkLaunchProgress,
    fireworkVisible: fireworkLaunchProgress > TIMELINE.fireworkVisibleProgress,
  };
}

class StormFinale {
  constructor(canvas, { reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    this.active = false;
    this.muted = false;
    this.frame = 0;
    this.lastTime = 0;
    this.lastRenderAt = 0;
    this.messageVisible = false;
    this.messageSettled = false;
    this.sceneBuilt = false;
    this.publicAsset = (p) => "./" + p;
    this.audio = this.createAudioAssets();
    this.audioTimers = [];
    this.random = createRng(7292005);

    // Pre-allocated math objects to avoid per-frame GC spikes
    this._dripMatrix = new Matrix4();
    this._dripQuat = new Quaternion();
    this._dripPos = new Vector3();
    this._dripScale = new Vector3();
    this._lastDatasetSync = 0;

    this.boundResize = () => this.resize();
    this.boundVisibility = () => this.onVisibilityChange();
    this.render = this.render.bind(this);
    document.addEventListener("visibilitychange", this.boundVisibility);
  }

  ensureScene() {
    if (this.sceneBuilt) return;
    this.sceneBuilt = true;
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = 4;
    this.renderer.toneMappingExposure = 0.74;
    this.renderer.setClearColor(0x020507, 1);

    this.scene = new Scene();
    this.scene.background = new Color(0x020507);
    this.scene.fog = new FogExp2(0x03070a, 0.014);
    this.camera = new PerspectiveCamera(52, 1, 0.1, 170);
    this.cameraTarget = new Vector3();

    this.buildAlley();
    this.buildEaves();
    this.buildUtilities();
    this.buildRain();
    this.buildLightning();
    this.buildFirework();
    this.buildMessage();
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
      firework: make(this.publicAsset("assets/audio/firework-distance-main-v2.mp3"), { volume: 0.98 }),
      fireworkLeft: make(this.publicAsset("assets/audio/firework-distance-left-v2.mp3"), { volume: 0.56 }),
      fireworkRight: make(this.publicAsset("assets/audio/firework-distance-right-v2.mp3"), { volume: 0.48 }),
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
    this.fadeAudio(this.audio.rain, 0.74, 1200);

    const schedule = (key, delay) => {
      const id = setTimeout(() => {
        if (this.active && !this.muted) this.playAudio(key, { restart: true });
      }, delay);
      this.audioTimers.push(id);
    };
    schedule("thunder", 4950);
    schedule("firework", 6300);
    schedule("fireworkLeft", 6860);
    schedule("fireworkRight", 7320);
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

  buildAlley() {
    this.skyMaterial = new MeshBasicMaterial({ color: 0x35414b, fog: false, toneMapped: false });
    this.skyGlowMaterial = new MeshBasicMaterial({
      color: 0xaec8db,
      transparent: true,
      opacity: 0,
      blending: 1,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const skyGeo = new PlaneGeometry(170, 113.3);
    const sky = new Mesh(skyGeo, this.skyMaterial);
    sky.position.set(0, 20, -93);
    const glow = new Mesh(skyGeo, this.skyGlowMaterial);
    glow.position.set(0, 20, -92.8);
    this.scene.add(sky, glow);

    const loader = new TextureLoader();
    loader.load(this.publicAsset("assets/storm-alley-backplate-v1.webp"), (tex) => {
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
      this.skyMaterial.map = tex;
      this.skyMaterial.needsUpdate = true;
      if (!this.active) this.renderState(0);
    });
    loader.load(this.publicAsset("assets/storm-cloud-bank-v1.webp"), (tex) => {
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
      this.skyGlowMaterial.map = tex;
      this.skyGlowMaterial.alphaMap = tex;
      this.skyGlowMaterial.needsUpdate = true;
    });

    this.hemi = new HemisphereLight(0x62788b, 0x070404, 0.44);
    this.scene.add(this.hemi);
    const dir = new DirectionalLight(0x70889a, 0.42);
    dir.position.set(-8, 14, 6);
    this.scene.add(dir);

    this.roadMaterial = new MeshPhysicalMaterial({
      color: 0x151c2f,
      roughness: 0.2,
      metalness: 0.55,
      clearcoat: 1,
      clearcoatRoughness: 0.18,
      emissive: 0x101820,
      emissiveIntensity: 0.018,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const road = new Mesh(new PlaneGeometry(9.8, 132), this.roadMaterial);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0, -55);
    this.scene.add(road);

    const walkMat = new MeshStandardMaterial({ color: 0x303536, roughness: 0.74, metalness: 0.18, transparent: true, opacity: 0.28, depthWrite: false });
    const curbMat = new MeshStandardMaterial({ color: 0x666866, roughness: 0.68, metalness: 0.12, transparent: true, opacity: 0.32, depthWrite: false });
    for (const side of [-1, 1]) {
      const walk = new Mesh(new BoxGeometry(2.2, 0.18, 72), walkMat);
      walk.position.set(side * 6, 0.06, -27);
      const curb = new Mesh(new BoxGeometry(0.16, 0.28, 72), curbMat);
      curb.position.set(side * 4.98, 0.12, -27);
      this.scene.add(walk, curb);
    }

    const blocks = [];
    const warmWin = [];
    const coolWin = [];
    for (let i = 0; i < 3; i++) {
      const z = -4.5 - i * 7.15;
      for (const side of [-1, 1]) {
        const w = 4.1 + this.random() * 2.5;
        const d = 5.4 + this.random() * 2.8;
        const h = 5.2 + this.random() * 4.8;
        const offset = 5.18 + this.random() * 0.28;
        const x = side * (offset + w / 2);
        const color = new Color().setHSL(0.54 + this.random() * 0.035, 0.1, 0.12 + this.random() * 0.08);
        blocks.push({ x, z, width: w, height: h, depth: d, color });

        const cols = Math.max(2, Math.floor(d / 1.45));
        const rows = Math.max(2, Math.floor(h / 1.35));
        for (let c = 0; c < cols; c++) {
          for (let r = 0; r < rows; r++) {
            if (this.random() < 0.62) continue;
            const win = {
              x: side * (offset - 0.012),
              y: 0.82 + r * 1.18,
              z: z - d * 0.35 + c * ((d * 0.7) / Math.max(1, cols - 1)),
              side,
              scale: 0.72 + this.random() * 0.32,
            };
            (this.random() > 0.25 ? warmWin : coolWin).push(win);
          }
        }
      }
    }

    this.city = createCityMesh(blocks);
    this.city.material.transparent = true;
    this.city.material.opacity = 0.22;
    this.city.material.depthWrite = false;
    this.scene.add(this.city);

    this.windowWarm = this.createWindows(warmWin, 0xd0a46c, 0.1);
    this.windowCool = this.createWindows(coolWin, 0x94b2d1, 0.07);
    this.scene.add(this.windowWarm, this.windowCool);

    const roofMat = new MeshStandardMaterial({ color: 0x111517, roughness: 0.58, metalness: 0.34 });
    blocks.forEach((b) => {
      const roof = new Mesh(new BoxGeometry(b.width + 0.5, 0.32, b.depth + 0.55), roofMat);
      roof.position.set(b.x, b.height + 0.11, b.z);
      roof.rotation.z = (b.x < 0 ? -1 : 1) * 0.035;
      this.scene.add(roof);
    });

    const puddles = new InstancedMesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({ color: 0x8fa7be, transparent: true, opacity: 0.03, depthWrite: false, blending: 2 }),
      60
    );
    const m = new Matrix4();
    const q = new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0));
    for (let i = 0; i < 60; i++) {
      m.compose(
        new Vector3((this.random() - 0.5) * 8.4, 0.012, 5 - this.random() * 116),
        q,
        new Vector3(0.2 + this.random() * 1.25, 0.6 + this.random() * 3.5, 1)
      );
      puddles.setMatrixAt(i, m);
    }
    puddles.instanceMatrix.needsUpdate = true;
    this.scene.add(puddles);
    this.buildStreetLights();
  }

  createWindows(list, color, opacity) {
    const mesh = new InstancedMesh(
      new PlaneGeometry(0.5, 0.67),
      new MeshBasicMaterial({ color, transparent: true, opacity, toneMapped: false, depthWrite: false }),
      list.length
    );
    const dummy = new Object3D();
    list.forEach((w, i) => {
      dummy.position.set(w.x, w.y, w.z);
      dummy.rotation.set(0, w.side < 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      dummy.scale.setScalar(w.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  }

  buildStreetLights() {
    const poleMat = new MeshStandardMaterial({ color: 0x202426, roughness: 0.55, metalness: 0.72 });
    const bulbMat = new MeshBasicMaterial({ color: 0xe6b96f, toneMapped: false });
    const glowMat = new MeshBasicMaterial({ color: 0xd39952, transparent: true, opacity: 0.24, blending: 2, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? -1 : 1;
      const z = -5.5 - i * 9.1;
      const pole = new Mesh(new CylinderGeometry(0.045, 0.075, 5.6, 8), poleMat);
      pole.position.set(side * 4.72, 2.8, z);
      const arm = new Mesh(new BoxGeometry(0.92, 0.055, 0.055), poleMat);
      arm.position.set(side * 4.3, 5.36, z);
      const lamp = new Mesh(new BoxGeometry(0.26, 0.24, 0.28), bulbMat);
      lamp.position.set(side * 3.88, 5.19, z);
      this.scene.add(pole, arm, lamp);

      if (i < 2) {
        const light = new PointLight(0xe2a85d, 13, 14, 2);
        light.position.copy(lamp.position);
        this.scene.add(light);
      }

      const pool = new Mesh(new PlaneGeometry(0.52, 5.8), glowMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(side * 3.55, 0.02, z + 1.3);
      this.scene.add(pool);
    }

    const vend = new Group();
    const body = new Mesh(
      new BoxGeometry(1.15, 2.25, 0.7),
      new MeshStandardMaterial({ color: 0x9ba6a2, roughness: 0.32, metalness: 0.42, emissive: 0x26373a, emissiveIntensity: 0.35 })
    );
    body.position.set(5.22, 1.22, -14.4);
    const front = new Mesh(
      new PlaneGeometry(0.88, 1.55),
      new MeshBasicMaterial({ color: 0xbad3cf, transparent: true, opacity: 0.52, toneMapped: false })
    );
    front.position.set(4.855, 1.3, -14.4);
    front.rotation.y = -Math.PI / 2;
    vend.add(body, front);
    this.scene.add(vend);
  }

  buildEaves() {
    const darkMat = new MeshStandardMaterial({ color: 0x0e1112, roughness: 0.72, metalness: 0.28 });
    const trimMat = new MeshStandardMaterial({ color: 0x181b1c, roughness: 0.52, metalness: 0.52 });
    const roof = new Mesh(new BoxGeometry(17.5, 0.5, 3.8), darkMat);
    roof.position.set(0, 8.75, -7.5);
    const gutter = new Mesh(new BoxGeometry(17.8, 0.3, 0.34), trimMat);
    gutter.position.set(0, 8.32, -5.72);
    this.scene.add(roof, gutter);

    for (let i = 0; i < 13; i++) {
      const beam = new Mesh(new BoxGeometry(0.12, 0.12, 3.65), trimMat);
      beam.position.set(-7.8 + i * 1.3, 8.42, -7.55);
      this.scene.add(beam);
    }
    for (const side of [-1, 1]) {
      const overhang = new Mesh(new BoxGeometry(3.5, 0.32, 7.2), darkMat);
      overhang.position.set(side * 6.2, 5.05, -1.5);
      overhang.rotation.z = side * 0.045;
      const wall = new Mesh(new BoxGeometry(2.7, 8.2, 11), new MeshStandardMaterial({ color: 0x111619, roughness: 0.84 }));
      wall.position.set(side * 7.15, 4.1, 2.2);
      this.scene.add(overhang, wall);
    }

    const dripMat = new MeshBasicMaterial({ color: 0xc7d6dd, transparent: true, opacity: 0.32, toneMapped: false });
    this.eaveDrips = new InstancedMesh(new SphereGeometry(0.026, 6, 4), dripMat, 30);
    this.eaveDropData = [];
    for (let i = 0; i < 30; i++) {
      this.eaveDropData.push({
        x: -8.2 + i * 0.56 + (this.random() - 0.5) * 0.18,
        z: -5.48 + (this.random() - 0.5) * 0.22,
        phase: this.random(),
        speed: 0.72 + this.random() * 0.75,
      });
    }
    this.scene.add(this.eaveDrips);
  }

  buildUtilities() {
    const poleMat = new MeshStandardMaterial({ color: 0x171a1b, roughness: 0.72, metalness: 0.42 });
    const poles = [
      { side: 1, z: -8 },
      { side: 1, z: -27 },
      { side: 1, z: -48 },
      { side: -1, z: -18 },
      { side: -1, z: -39 },
      { side: -1, z: -61 },
    ];
    for (const p of poles) {
      const x = p.side * 5.05;
      const post = new Mesh(new CylinderGeometry(0.075, 0.12, 9.2, 8), poleMat);
      post.position.set(x, 4.6, p.z);
      const bar = new Mesh(new BoxGeometry(2.3, 0.11, 0.12), poleMat);
      bar.position.set(x, 8.05, p.z);
      this.scene.add(post, bar);
      if (p.z === -8) {
        const trans = new Mesh(new CylinderGeometry(0.42, 0.42, 1.12, 12), poleMat);
        trans.rotation.z = Math.PI / 2;
        trans.position.set(x - p.side * 0.48, 6.65, p.z);
        this.scene.add(trans);
      }
    }

    const wireMat = new MeshStandardMaterial({ color: 0x080a0a, roughness: 0.6, metalness: 0.5 });
    const addWire = (pts) => {
      this.scene.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), 32, 0.018, 4, false), wireMat));
    };
    for (const side of [-1, 1]) {
      const x = side * 5.05;
      for (const offset of [-0.72, 0, 0.72]) {
        addWire([
          new Vector3(x + offset, 8.05, side > 0 ? -8 : -18),
          new Vector3(x + offset, 6.9, -32),
          new Vector3(x + offset, 7.45, side > 0 ? -48 : -61),
        ]);
      }
    }
    addWire([new Vector3(-5.05, 8.05, -18), new Vector3(-1.5, 6.45, -29), new Vector3(5.05, 8.05, -48)]);
    addWire([new Vector3(5.05, 7.8, -8), new Vector3(1.7, 6.1, -22), new Vector3(-5.05, 7.8, -39)]);
  }

  buildRain() {
    const count = innerWidth < 720 ? 950 : 1400;
    this.rainDrops = [];
    const arr = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      this.rainDrops.push({
        x: (this.random() - 0.5) * 27,
        y: this.random() * 25,
        z: 8 - this.random() * 112,
        speed: 14 + this.random() * 23,
        length: 0.25 + this.random() * 0.86,
      });
    }
    this.rainGeometry = new BufferGeometry();
    this.rainGeometry.setAttribute("position", new BufferAttribute(arr, 3));
    this.rainMaterial = new LineBasicMaterial({ color: 0x91a7b4, transparent: true, opacity: 0, depthWrite: false });
    this.rainLines = new LineSegments(this.rainGeometry, this.rainMaterial);
    this.scene.add(this.rainLines);
  }

  buildLightning() {
    const segs = [];
    const pushSeg = (a, b) => segs.push(a.x, a.y, a.z, b.x, b.y, b.z);
    let cur = new Vector3(-10.4, 25.8, -76);
    const trunk = [cur.clone()];
    for (let i = 0; i < 14; i++) {
      const next = new Vector3(
        cur.x + (this.random() - 0.43) * 2.1,
        cur.y - (0.86 + this.random() * 0.72),
        cur.z + (this.random() - 0.5) * 0.45
      );
      pushSeg(cur, next);
      trunk.push(next.clone());
      cur = next;
    }
    for (const idx of [3, 5, 8, 10]) {
      const dir = idx % 2 ? 1 : -1;
      let b = trunk[idx].clone();
      const steps = idx < 7 ? 5 : 3;
      for (let i = 0; i < steps; i++) {
        const next = b
          .clone()
          .add(new Vector3(dir * (0.7 + this.random() * 1.05) + (this.random() - 0.5) * 0.45, -(0.55 + this.random() * 0.78), (this.random() - 0.5) * 0.55));
        pushSeg(b, next);
        b = next;
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(segs, 3));
    this.lightningGlowMaterial = new LineBasicMaterial({ color: 0xa8d3ef, transparent: true, opacity: 0, blending: 2, depthWrite: false, toneMapped: false });
    this.lightningCoreMaterial = new LineBasicMaterial({ color: 0xf4f9ff, transparent: true, opacity: 0, blending: 2, depthWrite: false, toneMapped: false });
    this.scene.add(new LineSegments(geo, this.lightningGlowMaterial), new LineSegments(geo, this.lightningCoreMaterial));

    this.lightningLight = new PointLight(0xb7d8ef, 0, 105, 1.45);
    this.lightningLight.position.set(-7, 17, -42);
    this.scene.add(this.lightningLight);
  }

  buildFirework() {
    this.fireworkOrigin = new Vector3(0.8, 20.4, -43);
    this.launchGeometry = new BufferGeometry();
    this.launchGeometry.setAttribute("position", new Float32BufferAttribute([this.fireworkOrigin.x, 0.2, this.fireworkOrigin.z], 3));
    this.launchMaterial = new PointsMaterial({ color: 0xffe4a6, size: 0.34, transparent: true, opacity: 0, blending: 2, depthWrite: false });
    this.scene.add(new Points(this.launchGeometry, this.launchMaterial));

    this.trailGeometry = new BufferGeometry();
    this.trailGeometry.setAttribute(
      "position",
      new Float32BufferAttribute([this.fireworkOrigin.x, 0, this.fireworkOrigin.z, this.fireworkOrigin.x, 0, this.fireworkOrigin.z], 3)
    );
    this.trailMaterial = new LineBasicMaterial({ color: 0xe2af61, transparent: true, opacity: 0, blending: 2, depthWrite: false });
    this.scene.add(new Line(this.trailGeometry, this.trailMaterial));

    this.fireworkShells = [
      this.createFireworkShell({
        origin: this.fireworkOrigin,
        start: 8.2,
        duration: 4.8,
        count: 900,
        speed: [7.8, 16.8],
        gravity: 3.8,
        pointSize: 0.23,
        coreSize: 1.25,
        flashStrength: 108,
        flashDistance: 105,
        palette: [0xffd47a, 0xfff4c4, 0xe8f4f8, 0xf3a47d],
      }),
      this.createFireworkShell({
        origin: new Vector3(-11.8, 20.8, -51),
        start: 8.76,
        duration: 4.05,
        count: 480,
        speed: [5.2, 11.4],
        gravity: 3.25,
        pointSize: 0.17,
        coreSize: 0.82,
        flashStrength: 74,
        flashDistance: 82,
        palette: [0xffbe68, 0xffeab5, 0xf4c898],
      }),
      this.createFireworkShell({
        origin: new Vector3(12.2, 18.4, -55),
        start: 9.22,
        duration: 3.9,
        count: 520,
        speed: [5.5, 12.1],
        gravity: 3.45,
        pointSize: 0.18,
        coreSize: 0.86,
        flashStrength: 82,
        flashDistance: 88,
        palette: [0xe9f7fb, 0xffe190, 0xf0a860],
      }),
    ];
    this.fireworkIllumination = 0;
  }

  createFireworkShell({ origin, start, duration, count, speed, gravity, pointSize, coreSize, flashStrength, flashDistance, palette }) {
    const vel = new Float32Array(count * 3);
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const colors = palette.map((hex) => new Color(hex));
    for (let i = 0; i < count; i++) {
      const a = this.random() * Math.PI * 2;
      const ring = i < count * 0.72 ? 0.78 + this.random() * 0.22 : 0.38 + this.random() * 0.38;
      const spd = (speed[0] + this.random() * (speed[1] - speed[0])) * ring;
      const zBias = (this.random() - 0.5) * 0.52;
      vel[i * 3] = Math.cos(a) * spd;
      vel[i * 3 + 1] = Math.sin(a) * spd;
      vel[i * 3 + 2] = zBias * spd;
      const c = colors[i % colors.length];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(pos, 3));
    geometry.setAttribute("color", new BufferAttribute(col, 3));
    const material = new PointsMaterial({ size: pointSize, vertexColors: true, transparent: true, opacity: 0, blending: 2, depthWrite: false });
    const points = new Points(geometry, material);

    const trailGeometry = new BufferGeometry();
    trailGeometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 6), 3));
    const trailMaterial = new LineBasicMaterial({ color: palette[0], transparent: true, opacity: 0, blending: 2, depthWrite: false });
    const trails = new LineSegments(trailGeometry, trailMaterial);

    const coreGeo = new BufferGeometry();
    coreGeo.setAttribute("position", new Float32BufferAttribute(origin.toArray(), 3));
    const coreMaterial = new PointsMaterial({ color: 0xfff8d8, size: coreSize, transparent: true, opacity: 0, blending: 2, depthWrite: false });
    const core = new Points(coreGeo, coreMaterial);

    const flash = new PointLight(0xffc928, 0, flashDistance, 1.35);
    flash.position.copy(origin);
    this.scene.add(points, trails, core, flash);

    return {
      origin: origin.clone(),
      start,
      duration,
      gravity,
      flashStrength,
      velocity: vel,
      geometry,
      material,
      trailGeometry,
      trailMaterial,
      coreMaterial,
      flash,
      wasActive: false,
    };
  }

  buildMessage() {
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 280;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '900 104px "Microsoft YaHei", sans-serif';
    ctx.fillText("七凉，生日快乐喵", 600, 108);
    ctx.font = "600 29px monospace";
    ctx.fillText("咕咕嘎嘎 · 2005.07.29", 600, 216);

    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    const pts = [];
    for (let y = 0; y < c.height; y += 7) {
      for (let x = 0; x < c.width; x += 7) {
        if (data[(y * c.width + x) * 4 + 3] > 120) pts.push({ x, y });
      }
    }
    const maxPts = 1400;
    const sampled = pts.length <= maxPts ? pts : Array.from({ length: maxPts }, (_, i) => pts[Math.floor((i * pts.length) / maxPts)]);
    const scale = 0.0136;

    this.messageStart = new Float32Array(sampled.length * 3);
    this.messageTarget = new Float32Array(sampled.length * 3);
    const cur = new Float32Array(sampled.length * 3);
    sampled.forEach((p, i) => {
      const k = i * 3;
      this.messageStart[k] = (this.random() - 0.5) * 1.1;
      this.messageStart[k + 1] = 8.9 + (this.random() - 0.5) * 1.1;
      this.messageStart[k + 2] = -23 + (this.random() - 0.5) * 1.4;
      this.messageTarget[k] = (p.x - 600) * scale;
      this.messageTarget[k + 1] = 9.6 - p.y * scale;
      this.messageTarget[k + 2] = -23 + Math.sin(p.x * 0.04) * 0.12;
      cur[k] = this.messageStart[k];
      cur[k + 1] = this.messageStart[k + 1];
      cur[k + 2] = this.messageStart[k + 2];
    });
    this.messageGeometry = new BufferGeometry();
    this.messageGeometry.setAttribute("position", new BufferAttribute(cur, 3));
    this.messageMaterial = new PointsMaterial({ color: 0xddebed, size: 0.068, transparent: true, opacity: 0, blending: 2, depthWrite: false });
    this.messagePoints = new Points(this.messageGeometry, this.messageMaterial);
    this.scene.add(this.messagePoints);
  }

  resize() {
    if (!this.renderer) return;
    this.width = innerWidth;
    this.height = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.45));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderState(this.active ? this.lastTime || 9 : 0);
  }

  updateRain(t) {
    const arr = this.rainGeometry.attributes.position.array;
    const drops = this.rainDrops;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      const y = (((d.y - t * d.speed) % 25) + 25) % 25;
      const k = i * 6;
      arr[k] = d.x;
      arr[k + 1] = y;
      arr[k + 2] = d.z;
      arr[k + 3] = d.x - 0.065;
      arr[k + 4] = y - d.length;
      arr[k + 5] = d.z + 0.13;
    }
    this.rainGeometry.attributes.position.needsUpdate = true;

    const drips = this.eaveDropData;
    for (let i = 0; i < drips.length; i++) {
      const d = drips[i];
      const p = (t * d.speed + d.phase) % 1;
      this._dripPos.set(d.x, 8.1 - p * 1.5, d.z);
      this._dripScale.set(0.7, 2.1 + p * 1.5, 0.7);
      this._dripMatrix.compose(this._dripPos, this._dripQuat, this._dripScale);
      this.eaveDrips.setMatrixAt(i, this._dripMatrix);
    }
    this.eaveDrips.instanceMatrix.needsUpdate = true;
  }

  updateFirework(t, tl = sampleTimeline(t)) {
    const p = tl.fireworkLaunchProgress;
    const launching = p > 0 && t < 8.22;
    if (launching) {
      const y = 0.3 + easeInOutCubic(p) * (this.fireworkOrigin.y - 0.3);
      const lp = this.launchGeometry.attributes.position.array;
      lp[1] = y;
      this.launchGeometry.attributes.position.needsUpdate = true;

      const tp = this.trailGeometry.attributes.position.array;
      tp[0] = this.fireworkOrigin.x;
      tp[1] = y;
      tp[2] = this.fireworkOrigin.z;
      tp[3] = this.fireworkOrigin.x;
      tp[4] = Math.max(0.2, y - 2.4);
      tp[5] = this.fireworkOrigin.z;
      this.trailGeometry.attributes.position.needsUpdate = true;

      this.launchMaterial.opacity = tl.fireworkVisible ? 1 : 0;
      this.trailMaterial.opacity = tl.fireworkVisible ? 0.94 : 0;
    } else if (this.launchMaterial.opacity !== 0 || this.trailMaterial.opacity !== 0) {
      this.launchMaterial.opacity = 0;
      this.trailMaterial.opacity = 0;
    }

    let maxFlash = 0;
    for (const s of this.fireworkShells) {
      const localT = t - s.start;
      const prog = clamp01(localT / s.duration);
      const active = localT >= 0 && prog < 1;

      if (!active) {
        if (s.wasActive) {
          s.wasActive = false;
          s.material.opacity = 0;
          s.trailMaterial.opacity = 0;
          s.coreMaterial.opacity = 0;
          s.flash.intensity = 0;
        }
        continue;
      }

      s.wasActive = true;
      const eased = easeOutCubic(prog);
      const posArr = s.geometry.attributes.position.array;
      const trailArr = s.trailGeometry.attributes.position.array;
      const count = posArr.length / 3;
      const tailFactor = 0.72 + prog * 0.2;
      const grav = prog * prog * s.gravity;

      for (let i = 0; i < count; i++) {
        const k = i * 3;
        const px = s.origin.x + s.velocity[k] * eased;
        const py = s.origin.y + s.velocity[k + 1] * eased - grav;
        const pz = s.origin.z + s.velocity[k + 2] * eased;
        posArr[k] = px;
        posArr[k + 1] = py;
        posArr[k + 2] = pz;

        const m = i * 6;
        trailArr[m] = s.origin.x + (px - s.origin.x) * tailFactor;
        trailArr[m + 1] = s.origin.y + (py - s.origin.y) * tailFactor;
        trailArr[m + 2] = s.origin.z + (pz - s.origin.z) * tailFactor;
        trailArr[m + 3] = px;
        trailArr[m + 4] = py;
        trailArr[m + 5] = pz;
      }
      s.geometry.attributes.position.needsUpdate = true;
      s.trailGeometry.attributes.position.needsUpdate = true;

      const fade = (1 - prog) ** 0.42;
      const flicker = 0.82 + Math.sin(t * 19 + s.start * 7) * 0.18;
      s.material.opacity = fade * flicker;
      s.trailMaterial.opacity = fade * fade * 0.94;
      s.coreMaterial.opacity = Math.max(0, 1 - localT * 3.15);
      const flash = Math.max(0, 1 - localT / 0.68);
      s.flash.intensity = flash * s.flashStrength;
      if (flash > maxFlash) maxFlash = flash;
    }
    this.fireworkIllumination = maxFlash;
  }

  updateMessage(t) {
    if (t < 10.4) {
      if (this.messageMaterial.opacity !== 0) this.messageMaterial.opacity = 0;
      this.messageSettled = false;
      return;
    }
    const morph = easeInOutCubic(clamp01((t - 10.7) / 2.35));
    const fadeIn = clamp01((t - 10.45) / 0.6);

    if (this.messageSettled && morph >= 1) return;

    const arr = this.messageGeometry.attributes.position.array;
    const count = arr.length / 3;
    const inv = 1 - morph;
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      arr[k] = this.messageStart[k] * inv + this.messageTarget[k] * morph + Math.sin(t * 2.2 + i * 0.17) * 0.11 * inv;
      arr[k + 1] = this.messageStart[k + 1] * inv + this.messageTarget[k + 1] * morph + Math.cos(t * 1.8 + i * 0.11) * 0.08 * inv;
      arr[k + 2] = this.messageStart[k + 2] * inv + this.messageTarget[k + 2] * morph;
    }
    this.messageGeometry.attributes.position.needsUpdate = true;
    this.messageMaterial.opacity = fadeIn * (0.58 - morph * 0.3);
    if (morph >= 1 && fadeIn >= 1) this.messageSettled = true;
  }

  renderState(t) {
    if (!this.renderer) return;
    this.lastTime = t;
    const tl = sampleTimeline(t);
    const lookUp = tl.lookUp;
    const bob = this.reducedMotion ? 0 : Math.sin(t * 5.2) * 0.025;
    const camZ = 8.4 - Math.min(t * 0.58, 4.7);

    this.camera.position.set(Math.sin(t * 2.15) * 0.055, 1.72 + bob, camZ);
    this.cameraTarget.set(-1.8 * lookUp + Math.sin(t * 1.1) * 0.05, 2.15 + lookUp * 12.2, -29 - lookUp * 20);
    this.camera.lookAt(this.cameraTarget);

    const shake = clamp01(1 - Math.abs(t - 8.22) / 0.24);
    this.camera.rotation.z += this.reducedMotion ? 0 : Math.sin(t * 2.55) * 0.0025 + shake * 0.0035;

    const preFlash = clamp01(1 - Math.abs(t - 4.76) / 0.52) * 0.13;
    const bolt1 = clamp01(1 - Math.abs(t - 5.05) / 0.105);
    const bolt2 = clamp01(1 - Math.abs(t - 5.22) / 0.08) * 0.52;
    const bolt = Math.max(bolt1, bolt2);
    const stormGlow = clamp01(preFlash + bolt);

    this.lightningCoreMaterial.opacity = bolt;
    this.lightningGlowMaterial.opacity = bolt * 0.58;
    this.lightningLight.intensity = stormGlow * 118;

    this.updateFirework(t, tl);
    const fw = this.fireworkIllumination;

    this.skyMaterial.color.setRGB(0.66 + stormGlow * 0.16 + fw * 0.12, 0.66 + stormGlow * 0.16 + fw * 0.07, 0.66 + stormGlow * 0.16 + fw * 0.025);
    this.skyGlowMaterial.opacity = stormGlow * 0.86 + fw * 0.16;
    this.hemi.intensity = 0.44 + stormGlow * 0.9 + fw * 0.48;
    this.roadMaterial.emissiveIntensity = 0.018 + stormGlow * 0.19 + fw * 0.1;
    this.scene.fog.color.setRGB(0.012 + stormGlow * 0.045 + fw * 0.032, 0.027 + stormGlow * 0.065 + fw * 0.02, 0.038 + stormGlow * 0.085 + fw * 0.012);
    this.renderer.toneMappingExposure = 0.74 + stormGlow * 0.36 + fw * 0.2;

    this.updateRain(t);
    this.rainMaterial.opacity = (this.reducedMotion ? 0.22 : 0.38 + stormGlow * 0.14 + fw * 0.12) * clamp01((t - 0.08) / 0.52);
    this.updateMessage(t);

    const now = performance.now();
    if (now - this._lastDatasetSync > 200 || t === 0) {
      this._lastDatasetSync = now;
      document.body.dataset.stormLookUp = lookUp.toFixed(3);
      document.body.dataset.stormLightning = bolt.toFixed(3);
      document.body.dataset.stormTime = t.toFixed(3);
      document.body.dataset.stormFirework = tl.fireworkLaunchProgress.toFixed(3);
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
    this.lastRenderAt = 0;
    this.messageVisible = false;
    this.messageSettled = false;

    document.body.classList.add("storm-sequence");
    document.body.classList.remove("storm-message-visible");
    document.querySelector("#stormMessage")?.setAttribute("aria-hidden", "true");

    this.playFinaleAudio();

    if (this.reducedMotion) {
      this.revealMessage();
      this.renderState(14);
      return;
    }
    this.frame = requestAnimationFrame(this.render);
  }

  reset() {
    this.active = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.messageVisible = false;
    this.messageSettled = false;
    document.body.classList.remove("storm-sequence", "storm-message-visible");
    document.querySelector("#stormMessage")?.setAttribute("aria-hidden", "true");
    this.stopFinaleAudio();
    if (this.sceneBuilt) this.renderState(0);
  }

  render(now) {
    if (!this.active) return;
    const t = (now - this.startedAt) / 1000;
    // After fireworks & text finish (15.5s+), smoothly throttle idle rain to ~30fps to save GPU
    if (t > 15.5 && now - this.lastRenderAt < 33) {
      this.frame = requestAnimationFrame(this.render);
      return;
    }
    this.lastRenderAt = now;
    this.renderState(t);
    if (t >= 13.45 && !this.messageVisible) this.revealMessage();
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
    this.audio.rain.volume = 0.62;
  }
}

/* ---------------- 4. Gift Stage (lightweight DOM + GSAP, no hidden 3D WebGL) ---------------- */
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
      .to(this, { progress: 1, duration: 0.42, ease: "power2.out", onUpdate: () => this.update() })
      .call(this.onOpen, [], 0.65);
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

/* ---------------- 5. Experience Controller ---------------- */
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

  secretRoomPromise ||= import("./secret-room.js?v=20261212-3d").then(({ SecretRoom }) => {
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
  lightRoomPromise ||= import("./light-room.js?v=20261212-3d")
    .then(({ LightRoom }) => {
      lightRoomInstance = new LightRoom(document.querySelector("#lightCanvas"));
      return lightRoomInstance;
    })
    .catch((err) => {
      console.warn("HTML lighting module fallback enabled.", err);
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

  // Pause background WebGL when hidden behind opaque stages
  atmosphere.setPhase(index);
  atmosphere.setActive(index === 1 || index === 2);

  memoryField.setActive(index === 2);
  setLightRoomActive(index === 3);

  document.body.dataset.phase = PHASES[index];
  document.body.classList.toggle("gift-scene-active", index === 0);
  if (index === 4) stormFinale.play();
  if (syncUrl) syncUrlPhase(index, replace);
}

function goToPhase(index, { syncUrl = true, replace = false } = {}) {
  if (index < 0 || index >= PHASES.length) return;
  if (index === currentPhase) {
    if (syncUrl) syncUrlPhase(index, replace);
    return;
  }
  activeTimeline?.kill();
  const seq = ++transitionSeq;
  const toFinale = index === 4;

  setTransitioning(true);
  gsap.set(transitionMask, {
    autoAlpha: 1,
    clipPath: toFinale ? "inset(0%)" : "circle(150% at 50% 50%)",
    backgroundColor: toFinale ? "#05080c" : "#c7ff35",
  });
  applyPhase(index, { syncUrl, replace });

  if (REDUCED_MOTION) {
    gsap.set(transitionMask, { autoAlpha: 0 });
    setTransitioning(false);
    return;
  }

  activeTimeline = gsap.timeline({
    onComplete: () => {
      if (seq === transitionSeq) setTransitioning(false);
    },
  });
  if (toFinale) {
    activeTimeline.to(transitionMask, { autoAlpha: 0, duration: 0.78, delay: 0.12, ease: "power2.out" });
  } else {
    activeTimeline
      .to(transitionMask, { clipPath: "circle(0% at 50% 50%)", duration: 0.46, ease: "expo.inOut" })
      .to(transitionMask, { autoAlpha: 0, duration: 0.16, ease: "power2.out" });
  }
  activeTimeline.call(() => {
    if (seq === transitionSeq) setTransitioning(false);
  });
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
      scale: 0.96,
      duration: REDUCED_MOTION ? 0 : 0.32,
      ease: "power3.in",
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

  gsap.fromTo(modal, { opacity: 0 }, { opacity: 1, duration: REDUCED_MOTION ? 0 : 0.4 });
  gsap.fromTo(
    modal.querySelector("figure"),
    { scale: 0.78, rotation: -3, filter: "blur(10px)" },
    { scale: 1, rotation: 0, filter: "blur(0px)", duration: REDUCED_MOTION ? 0 : 0.75, ease: "expo.out" }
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

// Auto-unlock audio on first user gesture if user landed directly on a deep link (?phase=finale etc.)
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

// Lightweight cursor using quickTo (no per-mousemove tween allocation)
const cursorEl = document.querySelector(".cursor");
if (cursorEl && matchMedia("(hover: hover) and (pointer: fine)").matches) {
  const moveX = gsap.quickTo(cursorEl, "x", { duration: 0.16, ease: "power3.out" });
  const moveY = gsap.quickTo(cursorEl, "y", { duration: 0.16, ease: "power3.out" });
  addEventListener(
    "pointermove",
    (e) => {
      moveX(e.clientX);
      moveY(e.clientY);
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
  gsap.from(".portal-copy > *", { y: 50, opacity: 0, filter: "blur(10px)", duration: 1.25, stagger: 0.11, ease: "expo.out", delay: 0.2 });
  gsap.from(".scope-layer", { scale: 0.5, opacity: 0, duration: 1.6, stagger: 0.11, ease: "expo.out" });
}
