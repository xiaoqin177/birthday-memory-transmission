import {
  Vector2,
  Scene,
  SRGBColorSpace,
  SphereGeometry,
  MeshStandardMaterial,
  PlaneGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MathUtils,
  Vector3,
  LinearFilter,
  HemisphereLight,
  WebGLRenderer,
  Color,
  Raycaster,
  PointLight,
  PerspectiveCamera,
  CanvasTexture,
  MeshBasicMaterial,
  ShaderMaterial,
} from "./vendor-three-gsap.js";

const REVEAL_HOLD_MS = 950;
const DECAY_PER_SEC = 0.2;

const SECRET_SPOTS = [
  { selector: ".surface-photo-a", digit: "7", corner: "br" },
  { selector: ".surface-photo-b", digit: "2", corner: "tl" },
  { selector: ".surface-photo-c", digit: "9", corner: "rm" },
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

function parseRotationRad(transformStr) {
  if (!transformStr || transformStr === "none") return 0;
  const m = transformStr.match(/matrix\(([^)]+)\)/);
  if (!m) return 0;
  const parts = m[1].split(",").map(Number);
  return Math.atan2(parts[1] || 0, parts[0] || 1);
}

function drawCoverImage(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || w;
  const ih = img.naturalHeight || h;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function createDigitPlane(digit) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 256, 256);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(255, 186, 112, 0.92)";
  ctx.shadowBlur = 26;
  ctx.fillStyle = "#ffecd2";
  ctx.font = '700 144px "IBM Plex Mono", monospace';
  ctx.fillText(digit, 128, 132);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;

  const mat = new MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.015,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new Mesh(new PlaneGeometry(1.15, 1.15), mat);
  mesh.position.z = 0.06;
  return { mesh, mat };
}

/* Single-pass physical spotlight cone shader for 120Hz crisp 2x rendering */
const WALL_VERTEX = `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WALL_FRAGMENT = `
uniform sampler2D uMap;
uniform vec3 uSpotPos;
uniform vec3 uSpotTarget;
uniform vec3 uSpotColor;
uniform float uAmbient;
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vec4 tex = texture2D(uMap, vUv);
  vec3 toFrag = vWorldPos - uSpotPos;
  float dist = length(toFrag);
  vec3 lightDir = toFrag / max(dist, 0.0001);
  vec3 spotDir = normalize(uSpotTarget - uSpotPos);

  float cosAngle = dot(lightDir, spotDir);
  // Crisp soft-edged cone (~35 deg outer, creamy penumbra)
  float cone = smoothstep(0.72, 0.96, cosAngle);
  float core = smoothstep(0.90, 0.995, cosAngle);

  // Surface facing factor (wall normal is +Z)
  float ndl = max(0.0, -lightDir.z);
  float atten = 28.0 / (dist * dist + 5.2);

  // Subtle ambient + warm spotlight illumination + soft core bloom
  vec3 ambient = tex.rgb * vec3(0.042, 0.044, 0.056) * (uAmbient / 0.045);
  vec3 lit = tex.rgb * uSpotColor * (cone * 1.15 + core * 0.48) * ndl * atten;
  vec3 airGlow = uSpotColor * core * 0.065 * atten;

  vec3 col = ambient + lit + airGlow;
  // Gentle filmic shoulder so highlights stay creamy
  col = col / (1.0 + col * 0.24);
  gl_FragColor = vec4(col, 1.0);
}
`;

export class LightRoom {
  constructor(canvas) {
    this.canvas = canvas;
    this.source = document.querySelector("#lightSurface");
    this.installAdditionalRecords();

    this.active = false;
    this.ready = false;
    this.running = false;
    this.initPromise = null;
    this.dragging = false;
    this.pointerId = undefined;

    this.pointer = new Vector2();
    this.raycaster = new Raycaster();
    this.lampTarget = new Vector3(0, 1, 4.1);
    this.lampCurrent = new Vector3(0, 1, 4.1);
    this.spotPos = new Vector3(0, 0.65, 4.1);
    this.spotTarget = new Vector3(0, -2.05, 0);
    this.spotColor = new Color(0xffc389);
    this.velocity = new Vector3();
    this._tmpVec = new Vector3();
    this._tmpColor = new Color();
    this._lastDatasetSync = 0;

    this.secretDigits = [];
    this.secretCodeFound = false;
    this.bakedMode = "";
    this.pageWidth = 0;
    this.pageHeight = 10;

    this.boundMove = (e) => this.onPointerMove(e);
    this.boundDown = (e) => this.onPointerDown(e);
    this.boundUp = (e) => this.onPointerUp(e);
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
      await document.fonts.ready;
      await Promise.all([...this.source.querySelectorAll("img")].map((img) => this.waitForImage(img)));
      this.buildScene();
      this.bakeWallTexture();
      this.bind();
      this.ready = true;
      this.canvas.classList.add("is-ready");
      return true;
    } catch (err) {
      console.warn("3D LightRoom fallback enabled.", err);
      document.documentElement.classList.add("light-failed");
      const helpSpan = document.querySelector(".light-help span");
      if (helpSpan) helpSpan.innerHTML = "当前设备使用静态光室<br>祝福内容仍然完整保留";
      return false;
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

  bakeWallTexture() {
    const isMobile = innerWidth <= 760;
    const mode = isMobile ? "mobile" : "desktop";
    if (this.bakedMode === mode && this.wallTexture) return;
    this.bakedMode = mode;

    const src = this.source;
    src.classList.add("is-measuring");
    const rootRect = src.getBoundingClientRect();
    const W = Math.round(rootRect.width) || (isMobile ? 720 : 1440);
    const H = Math.round(rootRect.height) || (isMobile ? 1180 : 900);
    // Crisp 2x Retina bake on desktop, lighter 1.4x on mobile
    const bakeScale = isMobile ? 1.4 : 2.0;

    const off = document.createElement("canvas");
    off.width = Math.round(W * bakeScale);
    off.height = Math.round(H * bakeScale);
    const ctx = off.getContext("2d");
    ctx.scale(bakeScale, bakeScale);

    // 1. Background + 60px subtle grid
    ctx.fillStyle = "#08080c";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(242, 236, 225, 0.045)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 60) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, H);
    }
    for (let y = 0; y <= H; y += 60) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
    }
    ctx.stroke();

    // 2. Orbit rings (.surface-orbit)
    const orbitEl = src.querySelector(".surface-orbit");
    if (orbitEl) {
      const r = orbitEl.getBoundingClientRect();
      const cx = r.left - rootRect.left + r.width / 2;
      const cy = r.top - rootRect.top + r.height / 2;
      const rad = r.width / 2;
      ctx.save();
      ctx.strokeStyle = "rgba(230, 185, 122, 0.3)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = "rgba(242, 236, 225, 0.16)";
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(20, rad - 55), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(20, rad - 150), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Three memory photos
    const pageW = (W / H) * this.pageHeight;
    const pageH = this.pageHeight;
    const toWorldX = (px) => (px / W - 0.5) * pageW;
    const toWorldY = (py) => (0.5 - py / H) * pageH;

    const spotMetrics = new Map();
    for (const fig of src.querySelectorAll(".surface-photo")) {
      const img = fig.querySelector("img");
      if (!img || !img.naturalWidth) continue;
      const cs = getComputedStyle(fig);
      const angle = parseRotationRad(cs.transform);
      const fw = parseFloat(cs.width) || fig.offsetWidth;
      const fh = parseFloat(cs.height) || fig.offsetHeight;
      const fr = fig.getBoundingClientRect();
      const cx = fr.left - rootRect.left + fr.width / 2;
      const cy = fr.top - rootRect.top + fr.height / 2;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = "#111";
      ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
      drawCoverImage(ctx, img, -fw / 2, -fh / 2, fw, fh);
      ctx.strokeStyle = "rgba(242, 236, 225, 0.1)";
      ctx.lineWidth = 1;
      ctx.strokeRect(-fw / 2, -fh / 2, fw, fh);
      ctx.restore();

      for (const s of SECRET_SPOTS) {
        if (fig.matches(s.selector)) {
          let bx = cx;
          let by = cy;
          if (s.corner === "br") {
            bx = cx + fw * 0.34;
            by = cy + fh * 0.3;
          } else if (s.corner === "tl") {
            bx = cx - fw * 0.3;
            by = cy - fh * 0.33;
          } else if (s.corner === "rm") {
            bx = cx + fw * 0.34;
            by = cy;
          }
          spotMetrics.set(s.digit, {
            x: toWorldX(cx),
            y: toWorldY(cy),
            radiusX: Math.max(1.8, (fw / W) * pageW * 0.62),
            radiusY: Math.max(1.4, (fh / H) * pageH * 0.62),
            badgeX: toWorldX(bx),
            badgeY: toWorldY(by),
          });
        }
      }
    }

    // 4. Header & Footer
    const drawTextLines = (el, { align = "left", shadow = null } = {}) => {
      const cs = getComputedStyle(el);
      if (cs.display === "none") return;
      const r = el.getBoundingClientRect();
      const x = r.left - rootRect.left;
      const y = r.top - rootRect.top;
      const fontSize = parseFloat(cs.fontSize) || 14;
      const lineH = parseFloat(cs.lineHeight) || fontSize * 1.25;
      const rawText = el.innerHTML.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
      const lines = rawText.split("\n").map((s) => s.trim()).filter(Boolean);

      ctx.save();
      ctx.font = `${cs.fontWeight} ${fontSize}px ${cs.fontFamily}`;
      ctx.fillStyle = cs.color || "#eceae5";
      ctx.textBaseline = "top";
      ctx.textAlign = align;
      if (shadow) {
        ctx.shadowColor = shadow.color;
        ctx.shadowBlur = shadow.blur;
        ctx.shadowOffsetY = shadow.y || 0;
      }
      const tx = align === "center" ? x + r.width / 2 : align === "right" ? x + r.width : x;
      lines.forEach((line, idx) => ctx.fillText(line, tx, y + idx * lineH));
      ctx.restore();
    };

    const headSpans = src.querySelectorAll(".surface-head > span");
    if (headSpans[0]) drawTextLines(headSpans[0], { align: "left" });
    if (headSpans[1]) drawTextLines(headSpans[1], { align: "right" });
    const headStrong = src.querySelector(".surface-head > strong");
    if (headStrong) drawTextLines(headStrong, { align: "center" });

    const footSpans = src.querySelectorAll(".surface-foot > span");
    if (footSpans[0]) drawTextLines(footSpans[0], { align: "left" });
    if (footSpans[1]) drawTextLines(footSpans[1], { align: "right" });

    // 5. Chat fragments & top records
    const drawClusterSpans = (spans) => {
      for (const sp of spans) {
        const cs = getComputedStyle(sp);
        if (cs.display === "none") continue;
        const r = sp.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const cx = r.left - rootRect.left + r.width / 2;
        const cy = r.top - rootRect.top + r.height / 2;
        const angle = parseRotationRad(cs.transform);
        const fontSize = parseFloat(cs.fontSize) || 12;
        const isVertical = cs.writingMode && cs.writingMode.startsWith("vertical");

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.font = `${cs.fontWeight} ${fontSize}px ${cs.fontFamily}`;
        ctx.fillStyle = cs.color || "#fffbf2d6";
        ctx.shadowColor = "rgba(0, 0, 0, 0.95)";
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 1;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        const text = sp.textContent || "";
        if (isVertical) {
          const chars = [...text];
          const step = fontSize * 1.15;
          const startY = -((chars.length - 1) * step) / 2;
          chars.forEach((ch, i) => ctx.fillText(ch, 0, startY + i * step));
        } else {
          ctx.fillText(text, 0, 0);
        }
        ctx.restore();
      }
    };

    const fragContainer = src.querySelector(".light-fragments");
    if (fragContainer && getComputedStyle(fragContainer).display !== "none") {
      drawClusterSpans(fragContainer.querySelectorAll("span"));
    }
    const topRec = src.querySelector(".top-records");
    if (topRec && getComputedStyle(topRec).display !== "none" && !isMobile) {
      drawClusterSpans(topRec.querySelectorAll("span"));
    }

    // 6. Three main hidden lines
    for (const p of src.querySelectorAll(".hidden-line")) {
      const cs = getComputedStyle(p);
      drawTextLines(p, {
        align: cs.textAlign === "right" ? "right" : "left",
        shadow: { color: "rgba(0, 0, 0, 0.88)", blur: 18, y: 2 },
      });
    }

    src.classList.remove("is-measuring");

    if (this.wallTexture) this.wallTexture.dispose();
    this.wallTexture = new CanvasTexture(off);
    this.wallTexture.colorSpace = SRGBColorSpace;
    this.wallTexture.minFilter = LinearFilter;
    this.wallTexture.magFilter = LinearFilter;
    this.wallTexture.generateMipmaps = false;
    this.wallTexture.needsUpdate = true;

    this.wallMaterial.uniforms.uMap.value = this.wallTexture;

    if (this.pageWidth !== pageW) {
      this.page.geometry.dispose();
      this.page.geometry = new PlaneGeometry(pageW, pageH);
      this.pageWidth = pageW;
    }

    for (const item of this.secretDigits) {
      const m = spotMetrics.get(item.digit);
      if (!m) continue;
      item.x = m.x;
      item.y = m.y;
      item.radiusX = m.radiusX;
      item.radiusY = m.radiusY;
      item.mesh.position.set(m.badgeX, m.badgeY, 0.06);
    }

    this.updateCameraFit();
  }

  buildScene() {
    const isMobile = innerWidth <= 760;
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: !isMobile,
      alpha: false,
      powerPreference: "high-performance",
    });
    // Desktop 2x Retina priority, mobile 1.25x smooth fallback
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearColor(0x040408, 1);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(38, 1, 0.1, 60);
    this.camera.position.set(0, 0, 14.8);

    // Single-pass GLSL spotlight wall material (huge 120Hz GPU savings)
    this.wallMaterial = new ShaderMaterial({
      uniforms: {
        uMap: { value: null },
        uSpotPos: { value: this.spotPos },
        uSpotTarget: { value: this.spotTarget },
        uSpotColor: { value: this.spotColor },
        uAmbient: { value: 0.045 },
      },
      vertexShader: WALL_VERTEX,
      fragmentShader: WALL_FRAGMENT,
    });
    this.page = new Mesh(new PlaneGeometry(16, 10), this.wallMaterial);
    this.scene.add(this.page);

    // 3D secret digits overlaid cleanly at photo corners
    this.secretDigits = SECRET_SPOTS.map((spot) => {
      const { mesh, mat } = createDigitPlane(spot.digit);
      this.scene.add(mesh);
      return {
        ...spot,
        x: 0,
        y: 0,
        radiusX: 2.2,
        radiusY: 1.6,
        mesh,
        mat,
        progress: 0,
        found: false,
      };
    });

    // Lightweight lights purely to sculpt the 3D metal lamp shade
    this.scene.add(new HemisphereLight(0x52586c, 0x050508, 0.45));
    this.bulbLight = new PointLight(0xffb574, 2.2, 4.0, 2);
    this.scene.add(this.bulbLight);

    // Original 3D hanging metal lamp
    this.lamp = new Group();
    const cord = new Mesh(
      new CylinderGeometry(0.018, 0.018, 2.8, 10),
      new MeshStandardMaterial({ color: 0x16161c, roughness: 0.45, metalness: 0.8 })
    );
    cord.position.y = 1.4;
    const shade = new Mesh(
      new CylinderGeometry(0.2, 0.72, 0.46, 48, 1, true),
      new MeshStandardMaterial({ color: 0x18181f, roughness: 0.24, metalness: 0.86, side: 2 })
    );
    shade.position.y = -0.15;
    const bulb = new Mesh(
      new SphereGeometry(0.13, 24, 16),
      new MeshBasicMaterial({ color: 0xfff0ce })
    );
    bulb.position.y = -0.33;
    this.lamp.add(cord, shade, bulb);
    this.scene.add(this.lamp);
  }

  updateCameraFit() {
    if (!this.renderer || !this.pageWidth) return;
    const w = innerWidth;
    const h = innerHeight;
    const isMobile = w <= 760;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isMobile ? 1.25 : 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const vFov = MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const distV = this.pageHeight / 2 / Math.tan(vFov / 2);
    const distH = this.pageWidth / 2 / Math.tan(hFov / 2);
    this.camera.position.z = Math.max(distV, distH) + 1.1;
    this.camera.updateProjectionMatrix();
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
    const wantMode = innerWidth <= 760 ? "mobile" : "desktop";
    if (this.bakedMode !== wantMode) {
      this.bakeWallTexture();
    } else {
      this.updateCameraFit();
    }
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

  onPointerUp(e) {
    if (!this.dragging) return;
    if (this.pointerId !== undefined && e && e.pointerId !== this.pointerId) return;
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
    this._tmpVec.set(hit.point.x, Math.min(4.4, hit.point.y + 2.85), 4.15);
    this.velocity.copy(this._tmpVec).sub(this.lampTarget).multiplyScalar(0.14);
    this.lampTarget.copy(this._tmpVec);
  }

  render = () => {
    if (!this.running || !this.renderer) return;
    const now = performance.now();
    const dt = Math.min(0.033, (now - this.clock) / 1000 || 0.0083);
    this.clock = now;

    // Frame-rate independent pendulum physics (identical feel on 60Hz & 120Hz)
    if (!this.dragging) {
      this.velocity.y -= 1.8 * dt;
      this.velocity.multiplyScalar(Math.exp(-0.92 * dt));
      this.lampTarget.addScaledVector(this.velocity, dt * 26);
      this.lampTarget.x += (0 - this.lampTarget.x) * (1 - Math.exp(-0.15 * dt));
      this.lampTarget.y += (1.4 - this.lampTarget.y) * (1 - Math.exp(-0.18 * dt));
      const maxX = Math.max(3.6, this.pageWidth * 0.42);
      this.lampTarget.x = MathUtils.clamp(this.lampTarget.x, -maxX, maxX);
      this.lampTarget.y = MathUtils.clamp(this.lampTarget.y, -2.5, 4.5);
    }

    const followAlpha = 1 - Math.exp(-(this.dragging ? 12.0 : 4.8) * dt);
    this.lampCurrent.lerp(this.lampTarget, followAlpha);
    this.lamp.position.copy(this.lampCurrent);

    const rotAlpha = 1 - Math.exp(-5.0 * dt);
    const rotX = (this.lampTarget.y - this.lampCurrent.y) * 0.14;
    const rotZ = -(this.lampTarget.x - this.lampCurrent.x) * 0.11;
    this.lamp.rotation.x += (rotX - this.lamp.rotation.x) * rotAlpha;
    this.lamp.rotation.z += (rotZ - this.lamp.rotation.z) * rotAlpha;

    this.spotPos.set(this.lampCurrent.x, this.lampCurrent.y - 0.35, this.lampCurrent.z);
    this.spotTarget.set(this.lampCurrent.x * 0.98, this.lampCurrent.y - 3.05, 0);
    this.bulbLight.position.copy(this.spotPos);

    this.updateSecretDigits(dt, now);

    // Subtle warm-to-cool spotlight color shift across the wall
    const hueT = MathUtils.clamp(this.lampCurrent.x / 12 + 0.5, 0, 1);
    this._tmpColor.setHSL(0.06 + hueT * 0.54, 0.62, 0.72);
    this.spotColor.lerp(this._tmpColor, 1 - Math.exp(-2.2 * dt));
    this.bulbLight.color.copy(this.spotColor);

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
        (this.spotTarget.x - item.x) / item.radiusX,
        (this.spotTarget.y - item.y) / item.radiusY
      );
      const light = MathUtils.clamp(1 - dist, 0, 1);
      const lit = light > 0.32;

      if (!item.found) {
        const delta = lit ? (dt * 1000) / REVEAL_HOLD_MS : -dt * DECAY_PER_SEC;
        const next = MathUtils.clamp(item.progress + delta, 0, 1);
        if (next !== item.progress) {
          item.progress = next;
          changed = true;
        }
        if (item.progress >= 0.999) {
          item.progress = 1;
          item.found = true;
          changed = true;
        }
      }

      const reveal = item.found ? 1 : item.progress ** 1.3;
      item.mat.opacity = MathUtils.clamp(0.014 + light * 0.24 + reveal * 0.94, 0, 1);
      item.mesh.scale.setScalar(0.92 + reveal * 0.14);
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
