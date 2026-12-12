const REVEAL_HOLD_MS = 650;
const DECAY_PER_SEC = 0.08;

const SECRET_SPOTS = [
  { selector: ".surface-photo-a", digit: "7" },
  { selector: ".surface-photo-b", digit: "2" },
  { selector: ".surface-photo-c", digit: "9" },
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

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export class LightRoom {
  constructor(stageEl) {
    this.stage = stageEl;
    this.surface = stageEl.querySelector("#lightSurface");
    this.lampEl = stageEl.querySelector("#lightLamp");
    this.helpEl = document.querySelector(".light-help span");
    this.active = false;
    this.running = false;
    this.dragging = false;
    this.pointerId = undefined;
    this.frame = 0;
    this.lastTime = 0;

    // Normalized viewport coordinates [0..1]
    this.target = { x: 0.5, y: 0.44 };
    this.current = { x: 0.5, y: 0.44 };
    this.vel = { x: 0, y: 0 };
    this.angle = 0;

    this.secretDigits = [];
    this.secretCodeFound = false;
    this.lastFoundCount = -1;

    this.boundResize = () => this.resize();
    this.boundDown = (e) => this.onPointerDown(e);
    this.boundMove = (e) => this.onPointerMove(e);
    this.boundUp = (e) => this.onPointerUp(e);
    this.boundVisibility = () => this.onVisibilityChange();
    this.render = this.render.bind(this);

    this.installAdditionalRecords();
    this.installSecretCode();
    this.bind();
    this.resize();
    this.stage.classList.add("is-ready");
  }

  installAdditionalRecords() {
    if (!this.surface || this.surface.querySelector(".top-records")) return;
    const container = document.createElement("div");
    container.className = "top-records";
    container.setAttribute("aria-hidden", "true");
    for (const [speaker, text] of EXTRA_TOP_RECORDS) {
      const span = document.createElement("span");
      span.dataset.speaker = speaker;
      span.textContent = text;
      container.append(span);
    }
    this.surface.append(container);
  }

  installSecretCode() {
    if (!this.surface) return;
    this.secretDigits = [];
    for (const spot of SECRET_SPOTS) {
      const photo = this.surface.querySelector(spot.selector);
      if (!photo) continue;
      let badge = photo.querySelector(".light-photo-code");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "light-photo-code";
        badge.dataset.secretPhotoDigit = spot.digit;
        badge.setAttribute("aria-hidden", "true");
        badge.textContent = spot.digit;
        photo.append(badge);
      }
      this.secretDigits.push({
        ...spot,
        photo,
        badge,
        progress: 0,
        found: false,
        rect: null,
      });
    }
  }

  bind() {
    addEventListener("resize", this.boundResize);
    document.addEventListener("visibilitychange", this.boundVisibility);
    this.stage.addEventListener("pointerdown", this.boundDown);
    addEventListener("pointermove", this.boundMove, { passive: false });
    addEventListener("pointerup", this.boundUp);
    addEventListener("pointercancel", this.boundUp);
  }

  setActive(active) {
    if (this.active === active) return;
    this.active = active;
    if (active) {
      this.resize();
      this.running = true;
      this.lastTime = performance.now();
      this.applyVisuals();
      if (!this.frame) this.frame = requestAnimationFrame(this.render);
    } else {
      this.dragging = false;
      this.running = false;
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
    }
  }

  resize() {
    if (!this.surface) return;
    const vw = innerWidth;
    const vh = innerHeight;
    const baseW = vw <= 760 ? 720 : 1440;
    const baseH = vw <= 760 ? 1180 : 900;
    const padX = vw <= 760 ? 0.96 : 0.94;
    const padY = vw <= 760 ? 0.9 : 0.9;
    const scale = Math.min((vw * padX) / baseW, (vh * padY) / baseH);
    this.surface.style.setProperty("--surface-scale", scale.toFixed(4));
    this.cachePhotoRects();
  }

  cachePhotoRects() {
    for (const item of this.secretDigits) {
      item.rect = item.photo.getBoundingClientRect();
    }
  }

  onVisibilityChange() {
    if (!this.active) return;
    if (document.hidden) {
      this.running = false;
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else if (!this.frame) {
      this.running = true;
      this.lastTime = performance.now();
      this.frame = requestAnimationFrame(this.render);
    }
  }

  setTargetFromEvent(e) {
    const nx = clamp(e.clientX / Math.max(1, innerWidth), 0.04, 0.96);
    const ny = clamp(e.clientY / Math.max(1, innerHeight), 0.08, 0.94);
    this.vel.x = (nx - this.target.x) * 0.35;
    this.vel.y = (ny - this.target.y) * 0.35;
    this.target.x = nx;
    this.target.y = ny;
  }

  onPointerDown(e) {
    if (!this.active) return;
    if (e.target.closest("a, button")) return;
    this.dragging = true;
    this.pointerId = e.pointerId;
    this.stage.setPointerCapture?.(e.pointerId);
    this.cachePhotoRects();
    this.setTargetFromEvent(e);
  }

  onPointerMove(e) {
    if (!this.active) return;
    if (this.dragging) {
      e.preventDefault();
      this.setTargetFromEvent(e);
    } else if (e.pointerType === "mouse") {
      // Gentle hover follow on desktop so users don't even have to fight dragging
      this.target.x = clamp(e.clientX / Math.max(1, innerWidth), 0.05, 0.95);
      this.target.y = clamp(e.clientY / Math.max(1, innerHeight), 0.08, 0.94);
    }
  }

  onPointerUp(e) {
    if (!this.dragging) return;
    if (this.pointerId !== undefined && e.pointerId !== this.pointerId) return;
    this.dragging = false;
    if (this.pointerId !== undefined && this.stage.hasPointerCapture?.(this.pointerId)) {
      this.stage.releasePointerCapture(this.pointerId);
    }
    this.pointerId = undefined;
  }

  render(now) {
    if (!this.running || !this.active) {
      this.frame = 0;
      return;
    }
    const dt = Math.min(0.033, (now - this.lastTime) / 1000 || 0.016);
    this.lastTime = now;

    if (!this.dragging) {
      this.vel.x *= 0.9;
      this.vel.y *= 0.9;
      this.target.x = clamp(this.target.x + this.vel.x * dt * 12, 0.05, 0.95);
      this.target.y = clamp(this.target.y + this.vel.y * dt * 12, 0.08, 0.94);
    }

    const follow = this.dragging ? 0.24 : 0.14;
    const prevX = this.current.x;
    this.current.x += (this.target.x - this.current.x) * follow;
    this.current.y += (this.target.y - this.current.y) * follow;

    const targetAngle = clamp((prevX - this.current.x) * 420, -18, 18);
    this.angle += (targetAngle - this.angle) * 0.14;

    this.applyVisuals();
    this.updateSecretDigits(dt);

    this.frame = requestAnimationFrame(this.render);
  }

  applyVisuals() {
    const px = this.current.x * innerWidth;
    const py = this.current.y * innerHeight;
    this.stage.style.setProperty("--lamp-x", `${px.toFixed(1)}px`);
    this.stage.style.setProperty("--lamp-y", `${py.toFixed(1)}px`);
    this.stage.style.setProperty("--lamp-hue", `${Math.round(28 + this.current.x * 16)}`);

    if (this.lampEl) {
      const lampY = Math.max(54, py - 88);
      this.lampEl.style.transform = `translate3d(${px.toFixed(1)}px, ${lampY.toFixed(1)}px, 0) rotate(${this.angle.toFixed(2)}deg)`;
    }
  }

  updateSecretDigits(dt) {
    if (!this.secretDigits.length) return;
    const lx = this.current.x * innerWidth;
    const ly = this.current.y * innerHeight;
    const beamRadius = Math.max(190, Math.min(innerWidth, innerHeight) * 0.32);

    let foundCount = 0;
    for (const item of this.secretDigits) {
      if (!item.rect || item.rect.width === 0) item.rect = item.photo.getBoundingClientRect();
      const r = item.rect;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const rx = Math.max(r.width * 0.72, beamRadius * 0.65);
      const ry = Math.max(r.height * 0.72, beamRadius * 0.65);
      const dist = Math.hypot((lx - cx) / rx, (ly - cy) / ry);
      const light = clamp(1 - dist * 0.85, 0, 1);
      const lit = light > 0.28;

      if (!item.found) {
        const delta = lit ? (dt * 1000) / REVEAL_HOLD_MS : -dt * DECAY_PER_SEC;
        item.progress = clamp(item.progress + delta, 0, 1);
        if (item.progress >= 0.999) {
          item.progress = 1;
          item.found = true;
        }
      }
      if (item.found) foundCount++;

      const reveal = item.found ? 1 : item.progress ** 1.15;
      const opacity = clamp(light * 0.55 + reveal * 0.95, 0, 1);
      item.badge.style.opacity = opacity.toFixed(3);
      item.badge.style.setProperty("--digit-reveal", reveal.toFixed(3));
      item.badge.dataset.revealed = item.found ? "true" : "false";
    }

    const allFound = foundCount === this.secretDigits.length;
    if (foundCount !== this.lastFoundCount) {
      this.lastFoundCount = foundCount;
      this.secretCodeFound = allFound;
      this.stage.classList.toggle("all-secrets-found", allFound);
      document.body.dataset.secretCodeFound = String(allFound);
      document.body.dataset.secretCodeDigits = this.secretDigits
        .filter((d) => d.found)
        .map((d) => d.digit)
        .join("");

      if (this.helpEl) {
        if (allFound) {
          this.helpEl.innerHTML = `三处数字已全部点亮<br><strong>7 · 2 · 9</strong>（回到礼盒左上角）`;
        } else {
          const dots = this.secretDigits.map((d) => (d.found ? d.digit : "·")).join(" ");
          this.helpEl.innerHTML = `移动或拖动灯具照亮三张照片<br>已发现坐标：${dots}`;
        }
      }
    }
    document.body.dataset.secretCodeProgress = this.secretDigits.map((d) => d.progress.toFixed(3)).join(",");
  }
}
