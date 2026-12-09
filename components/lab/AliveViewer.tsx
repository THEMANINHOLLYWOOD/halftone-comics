"use client";

// "Bring to life": one picture plus the depth and surface-normal maps Nano
// Banana 3 read from it. The picture tilts in 2.5D, the light follows your
// finger, and moss, ivy and spray paint grow along the real surfaces: they
// stop at edges where the depth jumps, and favour the way each surface faces.

import { useCallback, useEffect, useRef, useState } from "react";
import { loadImage } from "@/lib/lab/client";

type Mode = "look" | "moss" | "ivy" | "spray";

const VERT = `#version 300 es
in vec2 p; out vec2 vUv;
void main(){ vUv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.,1.); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uColor, uDepth, uNormal, uPaint;
uniform vec2 uTilt; uniform vec3 uLight;
void main(){
  vec2 dir = uTilt * 0.04;
  vec2 cur = vUv;
  for (int i = 0; i < 10; i++) { float d = texture(uDepth, cur).r; cur = vUv - dir * (d - 0.45); }
  vec2 uv = clamp(cur, 0.001, 0.999);
  vec3 col = texture(uColor, uv).rgb;
  vec3 n = normalize(texture(uNormal, uv).rgb * 2.0 - 1.0);
  vec3 L = normalize(uLight);
  float ndl = max(dot(n, L), 0.0);
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);
  vec3 lit = col * (0.6 + 0.55 * ndl) + spec * 0.1;
  vec4 paint = texture(uPaint, uv);
  vec3 pl = paint.rgb * (0.5 + 0.7 * ndl) + spec * 0.05;
  o = vec4(mix(lit, pl, paint.a), 1.0);
}`;

const SPRAY_COLORS = ["#d6321a", "#f2c14e", "#2f80ed", "#ffffff", "#111111"];

interface Maps {
  w: number;
  h: number;
  depth: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  nz: Float32Array;
}

interface Sim {
  maps: Maps;
  moss: Float32Array;
  mossFront: number[];
  mossImg: ImageData;
  mossCanvas: HTMLCanvasElement;
  ivyCanvas: HTMLCanvasElement;
  sprayCanvas: HTMLCanvasElement;
  paint: HTMLCanvasElement;
  ivy: { x: number; y: number; dx: number; dy: number; life: number; step: number }[];
  drips: { x: number; y: number; life: number; color: string }[];
  tilt: [number, number];
  target: [number, number];
  dirty: boolean;
  idle: number;
}

function pixels(img: HTMLImageElement, w: number, h: number): Uint8ClampedArray {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

function texture(gl: WebGL2RenderingContext, unit: number, source: TexImageSource) {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  return t;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
  return s;
}

const rand = (a: number) => {
  const x = Math.sin(a * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

export function AliveViewer({ color, depth, normal }: { color: string; depth: string; normal: string }) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>("look");
  const [spray, setSpray] = useState(SPRAY_COLORS[0]);
  const [shape, setShape] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ width: number; height: number } | null>(null);
  // Fit the picture inside its box by measuring, so tall and wide pictures both fill it on any phone.
  useEffect(() => {
    const el = frame.current;
    if (!el || !shape) return;
    const measure = () => {
      const k = Math.min(el.clientWidth / shape.w, el.clientHeight / shape.h);
      if (k > 0) setFit({ width: Math.floor(shape.w * k), height: Math.floor(shape.h * k) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shape]);
  const modeRef = useRef(mode);
  const sprayRef = useRef(spray);
  useEffect(() => {
    modeRef.current = mode;
    sprayRef.current = spray;
  }, [mode, spray]);

  // Everything the loop touches lives in one ref, so React never re-renders per frame.
  const sim = useRef<Sim | null>(null);
  const reset = useRef<() => void>(() => {});

  useEffect(() => {
    let stop = false;
    let raf = 0;
    (async () => {
      try {
        const [ci, di, ni] = await Promise.all([loadImage(color), loadImage(depth), loadImage(normal)]);
        if (stop) return;
        const W = ci.naturalWidth;
        const H = ci.naturalHeight;
        setShape({ w: W, h: H });
        const sw = Math.min(480, W);
        const sh = Math.round((sw * H) / W);
        const dp = pixels(di, sw, sh);
        const np = pixels(ni, sw, sh);
        const n = sw * sh;
        const maps: Maps = { w: sw, h: sh, depth: new Float32Array(n), nx: new Float32Array(n), ny: new Float32Array(n), nz: new Float32Array(n) };
        for (let i = 0; i < n; i += 1) {
          maps.depth[i] = (dp[i * 4] + dp[i * 4 + 1] + dp[i * 4 + 2]) / 765;
          let x = np[i * 4] / 127.5 - 1;
          let y = np[i * 4 + 1] / 127.5 - 1;
          let z = np[i * 4 + 2] / 127.5 - 1;
          const l = Math.hypot(x, y, z) || 1;
          x /= l;
          y /= l;
          z /= l;
          maps.nx[i] = x;
          maps.ny[i] = y;
          maps.nz[i] = z;
        }
        const mk = (w: number, h: number) => {
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          return c;
        };
        const pw = sw * 2;
        const ph = sh * 2;
        const mossCanvas = mk(sw, sh);
        sim.current = {
          maps,
          moss: new Float32Array(n),
          mossFront: [],
          mossImg: mossCanvas.getContext("2d")!.createImageData(sw, sh),
          mossCanvas,
          ivyCanvas: mk(pw, ph),
          sprayCanvas: mk(pw, ph),
          paint: mk(pw, ph),
          ivy: [],
          drips: [],
          tilt: [0, 0],
          target: [0, 0],
          dirty: true,
          idle: 0,
        };
        reset.current = () => {
          const s = sim.current!;
          s.moss.fill(0);
          s.mossFront = [];
          s.mossImg.data.fill(0);
          s.mossCanvas.getContext("2d")!.clearRect(0, 0, sw, sh);
          s.ivyCanvas.getContext("2d")!.clearRect(0, 0, pw, ph);
          s.sprayCanvas.getContext("2d")!.clearRect(0, 0, pw, ph);
          s.ivy = [];
          s.drips = [];
          s.dirty = true;
        };

        const c = canvas.current!;
        const gl = c.getContext("webgl2", { antialias: false, premultipliedAlpha: false });
        if (!gl) throw new Error("This browser can't show 3D. Try another one.");
        const prog = gl.createProgram()!;
        gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
        gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(prog);
        gl.useProgram(prog);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, "p");
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        texture(gl, 0, ci);
        texture(gl, 1, di);
        texture(gl, 2, ni);
        const paintTex = texture(gl, 3, sim.current.paint);
        ["uColor", "uDepth", "uNormal", "uPaint"].forEach((u, i) => gl.uniform1i(gl.getUniformLocation(prog, u), i));
        const uTilt = gl.getUniformLocation(prog, "uTilt");
        const uLight = gl.getUniformLocation(prog, "uLight");

        let frame = 0;
        const loop = () => {
          if (stop) return;
          frame += 1;
          const s = sim.current!;
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const rw = Math.round(c.clientWidth * dpr);
          const rh = Math.round(c.clientHeight * dpr);
          if (c.width !== rw || c.height !== rh) {
            c.width = rw;
            c.height = rh;
          }
          // A slow sway when nobody is touching it, so it reads as 3D straight away.
          s.idle += 1;
          if (s.idle > 90 && modeRef.current === "look") {
            const t = performance.now() / 1000;
            s.target = [Math.sin(t * 0.6) * 0.6, Math.cos(t * 0.45) * 0.35];
          }
          s.tilt[0] += (s.target[0] - s.tilt[0]) * 0.12;
          s.tilt[1] += (s.target[1] - s.tilt[1]) * 0.12;
          growMoss(s);
          growIvy(s);
          growDrips(s);
          if (s.dirty && frame % 2 === 0) {
            s.mossCanvas.getContext("2d")!.putImageData(s.mossImg, 0, 0);
            const p = s.paint.getContext("2d")!;
            p.clearRect(0, 0, s.paint.width, s.paint.height);
            p.imageSmoothingEnabled = true;
            p.drawImage(s.mossCanvas, 0, 0, s.paint.width, s.paint.height);
            p.drawImage(s.sprayCanvas, 0, 0);
            p.drawImage(s.ivyCanvas, 0, 0);
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, paintTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s.paint);
            s.dirty = false;
          }
          gl.viewport(0, 0, c.width, c.height);
          gl.uniform2f(uTilt, s.tilt[0], s.tilt[1]);
          gl.uniform3f(uLight, -s.tilt[0] * 0.9, s.tilt[1] * 0.9 + 0.25, 0.85);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't start the viewer.");
      }
    })();
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
    };
  }, [color, depth, normal]);

  /** Where a touch lands on the surface (undoing the tilt), in sim cells. */
  const cellAt = useCallback((e: React.PointerEvent) => {
    const s = sim.current;
    const c = canvas.current;
    if (!s || !c) return null;
    const r = c.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width;
    const v = (e.clientY - r.top) / r.height;
    const { w, h, depth: D } = s.maps;
    let cu = u;
    let cv = v;
    for (let i = 0; i < 8; i += 1) {
      const x = Math.min(w - 1, Math.max(0, Math.round(cu * (w - 1))));
      const y = Math.min(h - 1, Math.max(0, Math.round(cv * (h - 1))));
      const d = D[y * w + x];
      cu = u - s.tilt[0] * 0.04 * (d - 0.45);
      cv = v - s.tilt[1] * 0.04 * (d - 0.45);
    }
    return { x: Math.min(w - 1, Math.max(0, Math.round(cu * (w - 1)))), y: Math.min(h - 1, Math.max(0, Math.round(cv * (h - 1)))), u, v };
  }, []);

  const down = useRef<{ x: number; y: number } | null>(null);

  const act = (e: React.PointerEvent, first: boolean) => {
    const s = sim.current;
    if (!s) return;
    s.idle = 0;
    const m = modeRef.current;
    if (m === "look") {
      const c = canvas.current!.getBoundingClientRect();
      s.target = [((e.clientX - c.left) / c.width - 0.5) * 2, ((e.clientY - c.top) / c.height - 0.5) * 2];
      return;
    }
    const cell = cellAt(e);
    if (!cell) return;
    if (m === "moss") seedMoss(s, cell.x, cell.y);
    if (m === "ivy" && (first || Math.random() < 0.08)) seedIvy(s, cell.x, cell.y);
    if (m === "spray") sprayAt(s, cell.x, cell.y, sprayRef.current, first ? null : down.current);
    down.current = { x: cell.x, y: cell.y };
  };

  const tiltWithPhone = async () => {
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    try {
      if (DOE?.requestPermission && (await DOE.requestPermission()) !== "granted") return;
    } catch {
      return;
    }
    window.addEventListener("deviceorientation", (ev) => {
      const s = sim.current;
      if (!s || modeRef.current !== "look") return;
      s.idle = 0;
      s.target = [Math.max(-1, Math.min(1, (ev.gamma ?? 0) / 30)), Math.max(-1, Math.min(1, ((ev.beta ?? 45) - 45) / 30))];
    });
    setMode("look");
  };

  const modes: { key: Mode; name: string }[] = [
    { key: "look", name: "Look" },
    { key: "moss", name: "Moss" },
    { key: "ivy", name: "Ivy" },
    { key: "spray", name: "Spray" },
  ];

  return (
    <div ref={host} className="relative flex h-full w-full flex-col items-center justify-center">
      {error ? (
        <p className="px-6 text-center text-sm text-mute">{error}</p>
      ) : (
        <div ref={frame} className="relative flex min-h-0 w-full flex-1 items-center justify-center">
          <canvas
            ref={canvas}
            className="touch-none rounded-xl shadow-[0_10px_40px_rgb(0_0_0/0.18)]"
            style={fit ? { width: fit.width, height: fit.height } : { width: 1, height: 1, opacity: 0 }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              down.current = null;
              act(e, true);
            }}
            onPointerMove={(e) => {
              if (e.buttons || e.pointerType === "touch" || modeRef.current === "look") act(e, false);
            }}
            onPointerUp={() => (down.current = null)}
          />
        </div>
      )}
      <div className="mt-3 flex shrink-0 flex-wrap items-center justify-center gap-1.5">
        <div className="glass flex items-center gap-1 rounded-full p-1">
          {modes.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setMode(m.key)}
              className={`h-9 rounded-full px-3.5 text-[13px] font-medium transition ${mode === m.key ? "bg-ink text-white" : "text-ink"}`}
            >
              {m.name}
            </button>
          ))}
          <button type="button" onClick={() => reset.current()} className="h-9 rounded-full px-3 text-[13px] text-mute" aria-label="Clear the paint">
            Reset
          </button>
        </div>
        {mode === "spray" && (
          <div className="glass flex items-center gap-1.5 rounded-full p-1.5">
            {SPRAY_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Spray colour ${c}`}
                onClick={() => setSpray(c)}
                className={`h-7 w-7 rounded-full border ${spray === c ? "border-ink ring-2 ring-ink ring-offset-1" : "border-line"}`}
                style={{ background: c }}
              />
            ))}
          </div>
        )}
        {mode === "look" && typeof window !== "undefined" && "DeviceOrientationEvent" in window && (
          <button type="button" onClick={tiltWithPhone} className="glass h-11 rounded-full px-4 text-[13px] font-medium">
            Tilt with phone
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The growth, on the CPU at a few hundred pixels across.



const MOSS = [
  [58, 92, 34],
  [84, 122, 44],
  [112, 148, 58],
  [46, 74, 30],
  [138, 160, 72],
];

function paintMoss(s: Sim, i: number) {
  const a = Math.min(1, s.moss[i]);
  const k = MOSS[Math.floor(rand(i) * MOSS.length)];
  const d = s.mossImg.data;
  d[i * 4] = k[0];
  d[i * 4 + 1] = k[1];
  d[i * 4 + 2] = k[2];
  d[i * 4 + 3] = Math.round(a * (200 + rand(i + 7) * 55));
}

function seedMoss(s: Sim, x: number, y: number) {
  const { w, h } = s.maps;
  const r = 3;
  for (let dy = -r; dy <= r; dy += 1)
    for (let dx = -r; dx <= r; dx += 1) {
      const px = x + dx;
      const py = y + dy;
      if (px < 0 || py < 0 || px >= w || py >= h || dx * dx + dy * dy > r * r) continue;
      const i = py * w + px;
      if (s.moss[i] === 0) s.mossFront.push(i);
      s.moss[i] = Math.max(s.moss[i], 0.7);
      paintMoss(s, i);
    }
  s.dirty = true;
}

function growMoss(s: Sim) {
  if (!s.mossFront.length) return;
  const { w, h, depth: D, ny, nz } = s.maps;
  const tries = Math.min(900, s.mossFront.length * 3);
  for (let t = 0; t < tries; t += 1) {
    const at = Math.floor(Math.random() * s.mossFront.length);
    const i = s.mossFront[at];
    const x = i % w;
    const y = (i - x) / w;
    const nxp = x + Math.floor(Math.random() * 3) - 1;
    const nyp = y + Math.floor(Math.random() * 3) - 1;
    if (nxp < 0 || nyp < 0 || nxp >= w || nyp >= h) continue;
    const j = nyp * w + nxp;
    // Moss stays on its surface (no jump across a depth edge) and loves faces that point up.
    if (Math.abs(D[j] - D[i]) > 0.035) continue;
    const up = Math.max(0, ny[j]);
    const chance = 0.05 + up * 0.55 + Math.max(0, nz[j]) * 0.08;
    if (Math.random() > chance) continue;
    if (s.moss[j] === 0) s.mossFront.push(j);
    s.moss[j] = Math.min(1.2, s.moss[j] + 0.35);
    paintMoss(s, j);
    s.dirty = true;
  }
  // Old cells retire so growth keeps moving outward, and it slows down after a while.
  if (s.mossFront.length > 6000) s.mossFront.splice(0, s.mossFront.length - 6000);
  if (Math.random() < 0.02) s.mossFront.splice(0, Math.ceil(s.mossFront.length * 0.02));
}

function seedIvy(s: Sim, x: number, y: number) {
  if (s.ivy.length > 70) return;
  for (let k = 0; k < 2; k += 1) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
    s.ivy.push({ x, y, dx: Math.cos(a), dy: Math.sin(a), life: 260 + Math.random() * 200, step: 0 });
  }
}

function growIvy(s: Sim) {
  if (!s.ivy.length) return;
  const { w, h, depth: D, nx, ny, nz } = s.maps;
  const ctx = s.ivyCanvas.getContext("2d")!;
  const k = s.ivyCanvas.width / w;
  const next: typeof s.ivy = [];
  for (const v of s.ivy) {
    for (let step = 0; step < 2; step += 1) {
      const i = Math.round(v.y) * w + Math.round(v.x);
      // Climb upward, bend with the surface, wander a little.
      const tx = -nx[i] * 0.25;
      const ty = -0.35 + ny[i] * 0.15;
      v.dx = v.dx * 0.82 + tx * 0.12 + (Math.random() - 0.5) * 0.35;
      v.dy = v.dy * 0.82 + ty * 0.12 + (Math.random() - 0.5) * 0.25;
      const l = Math.hypot(v.dx, v.dy) || 1;
      v.dx /= l;
      v.dy /= l;
      const sp = 0.6 + Math.max(0, nz[i]) * 0.5;
      let x2 = v.x + v.dx * sp;
      let y2 = v.y + v.dy * sp;
      if (x2 < 1 || y2 < 1 || x2 >= w - 1 || y2 >= h - 1) {
        v.life = 0;
        break;
      }
      const j = Math.round(y2) * w + Math.round(x2);
      if (Math.abs(D[j] - D[i]) > 0.04) {
        // An edge: turn along it instead of crossing.
        const a = Math.atan2(v.dy, v.dx) + (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2);
        v.dx = Math.cos(a);
        v.dy = Math.sin(a);
        x2 = v.x;
        y2 = v.y;
        v.life -= 8;
        continue;
      }
      ctx.strokeStyle = "rgba(52,74,30,0.95)";
      ctx.lineWidth = Math.max(1, 1.6 * k * (0.5 + 0.5 * Math.max(0.2, nz[i])));
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(v.x * k, v.y * k);
      ctx.lineTo(x2 * k, y2 * k);
      ctx.stroke();
      v.step += 1;
      if (v.step % 5 === 0) {
        // A leaf, foreshortened by how much the surface faces away.
        const side = v.step % 10 === 0 ? 1 : -1;
        const ang = Math.atan2(v.dy, v.dx) + side * 1.1;
        const size = (2.6 + Math.random() * 2.2) * k;
        ctx.save();
        ctx.translate(x2 * k + Math.cos(ang) * size * 0.8, y2 * k + Math.sin(ang) * size * 0.8);
        ctx.rotate(ang);
        ctx.scale(1, 0.35 + 0.65 * Math.max(0.15, nz[j]));
        ctx.fillStyle = ["#3f6b2a", "#4e7f30", "#2f5420", "#5f9438"][Math.floor(Math.random() * 4)];
        ctx.beginPath();
        ctx.ellipse(0, 0, size, size * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (Math.random() < 0.012 && s.ivy.length + next.length < 80) next.push({ x: x2, y: y2, dx: -v.dy, dy: v.dx, life: v.life * 0.6, step: 0 });
      v.x = x2;
      v.y = y2;
      v.life -= 1;
      s.dirty = true;
    }
    if (v.life > 0) next.push(v);
  }
  s.ivy = next;
}

function sprayAt(s: Sim, x: number, y: number, color: string, from: { x: number; y: number } | null) {
  const { w, h, depth: D, nx, ny, nz } = s.maps;
  const ctx = s.sprayCanvas.getContext("2d")!;
  const k = s.sprayCanvas.width / w;
  const i0 = y * w + x;
  const d0 = D[i0];
  // The spray spreads like a cone hitting the surface: stretched along the way it tilts.
  const tilt = Math.max(0.25, nz[i0]);
  const ax = Math.atan2(-ny[i0], nx[i0]);
  const points = from ? 3 : 1;
  ctx.fillStyle = color;
  for (let p = 0; p < points; p += 1) {
    const cx = from ? from.x + ((x - from.x) * (p + 1)) / points : x;
    const cy = from ? from.y + ((y - from.y) * (p + 1)) / points : y;
    for (let n = 0; n < 70; n += 1) {
      const r = Math.pow(Math.random(), 1.6) * 7;
      const a = Math.random() * Math.PI * 2;
      let ox = Math.cos(a) * r;
      let oy = Math.sin(a) * r * tilt;
      const c = Math.cos(ax);
      const sn = Math.sin(ax);
      [ox, oy] = [ox * c - oy * sn, ox * sn + oy * c];
      const px = Math.round(cx + ox);
      const py = Math.round(cy + oy);
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      if (Math.abs(D[py * w + px] - d0) > 0.05) continue; // paint stays on this surface
      ctx.globalAlpha = 0.35 + Math.random() * 0.5;
      ctx.beginPath();
      ctx.arc(px * k, py * k, (0.4 + Math.random() * 0.9) * k, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // On a wall (facing sideways or at us, not up), heavy paint drips.
  if (Math.abs(ny[i0]) < 0.45 && Math.random() < 0.06 && s.drips.length < 40) s.drips.push({ x, y, life: 20 + Math.random() * 50, color });
  s.dirty = true;
}

function growDrips(s: Sim) {
  if (!s.drips.length) return;
  const { w, h, depth: D } = s.maps;
  const ctx = s.sprayCanvas.getContext("2d")!;
  const k = s.sprayCanvas.width / w;
  s.drips = s.drips.filter((d) => {
    const i = Math.round(d.y) * w + Math.round(d.x);
    const y2 = d.y + 0.5;
    if (y2 >= h - 1) return false;
    const j = Math.round(y2) * w + Math.round(d.x);
    if (Math.abs(D[j] - D[i]) > 0.03) return false;
    ctx.strokeStyle = d.color;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 0.9 * k;
    ctx.beginPath();
    ctx.moveTo(d.x * k, d.y * k);
    ctx.lineTo(d.x * k, y2 * k);
    ctx.stroke();
    ctx.globalAlpha = 1;
    d.y = y2;
    d.life -= 1;
    s.dirty = true;
    return d.life > 0;
  });
}
