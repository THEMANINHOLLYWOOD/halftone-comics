"use client";

// "Glass": Nano Banana 3 makes see-through glass on a transparent background,
// then reads the same picture for surface directions, depth and the light the
// glass would throw. A small WebGL shader puts it all over any backdrop: the
// backdrop bends and splits into colour through the glass, the glass casts a
// soft shadow and caustics, and the light follows your finger or your phone.

import { useEffect, useRef, useState } from "react";
import { loadImage } from "@/lib/lab/client";

const VERT = `#version 300 es
in vec2 p; out vec2 vUv;
void main(){ vUv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.,1.); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uGlass, uNormal, uDepth, uCaus, uBg;
uniform int uMode;
uniform float uAspect, uTime, uBend, uCausOn;
uniform vec2 uTilt;
uniform vec3 uLight;

vec3 backdrop(vec2 uv){
  vec2 p = vec2(uv.x * uAspect, uv.y);
  vec3 paper = vec3(0.945, 0.93, 0.895);
  if (uMode == 3) return texture(uBg, clamp(uv, 0.0, 1.0)).rgb;
  if (uMode == 0) {
    float s = step(0.5, fract((p.x + p.y) / 0.07));
    return mix(paper, vec3(0.07), s * 0.92);
  }
  if (uMode == 1) {
    vec2 g = abs(fract(p * 8.0) - 0.5);
    vec2 f = abs(fract(p * 40.0) - 0.5);
    float line = smoothstep(0.47, 0.5, max(g.x, g.y));
    float fine = smoothstep(0.44, 0.5, max(f.x, f.y));
    vec3 c = paper - fine * 0.07;
    return mix(c, vec3(0.85, 0.27, 0.2), line * 0.85);
  }
  vec3 c = mix(vec3(0.03, 0.04, 0.09), vec3(0.13, 0.05, 0.18), uv.y);
  for (int i = 0; i < 14; i++) {
    float fi = float(i);
    vec2 q = vec2(fract(sin(fi * 12.9898) * 43758.5453) * uAspect, fract(sin(fi * 78.233) * 12345.678));
    float r = 0.035 + 0.06 * fract(fi * 0.371);
    vec3 col = 0.55 + 0.45 * cos(6.2831 * (fi * 0.13 + vec3(0.0, 0.33, 0.67)));
    c += col * smoothstep(r, r * 0.55, length(p - q)) * 0.55;
  }
  return c;
}

// The backdrop as the glass sees it: with the glass's shadow and the light it focuses.
vec3 scene(vec2 uv){
  vec3 c = backdrop(uv);
  vec2 off = vec2(-uLight.x, uLight.y) * 0.05;
  float a = texture(uGlass, uv - off).a;
  c *= 1.0 - 0.26 * smoothstep(0.0, 0.6, a);
  vec3 k = texture(uCaus, uv - (off - vec2(0.02, 0.02)) * 1.4).rgb;
  c += k * 1.3 * uCausOn * (0.85 + 0.15 * sin(uTime * 1.3 + uv.x * 18.0));
  return c;
}

void main(){
  vec2 par = uTilt * 0.02;
  vec2 bgUv = vUv + par * 0.4;
  float dep = texture(uDepth, vUv - par).r;
  vec2 gUv = vUv - par * (0.6 + dep);
  vec4 g = texture(uGlass, gUv);
  vec3 base = scene(bgUv);
  float cover = smoothstep(0.015, 0.1, g.a);
  if (cover <= 0.0) { o = vec4(base, 1.0); return; }
  vec3 n = normalize(texture(uNormal, gUv).rgb * 2.0 - 1.0);
  float th = 0.35 + 0.65 * dep;
  vec2 bend = vec2(n.x, -n.y) * uBend * (0.05 + 0.07 * th);
  vec3 refr = vec3(scene(bgUv - bend * 0.93).r, scene(bgUv - bend).g, scene(bgUv - bend * 1.09).b);
  vec3 L = normalize(uLight);
  float fres = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 70.0);
  vec3 tint = mix(vec3(1.0), g.rgb / (max(max(g.r, g.g), g.b) + 0.001), 0.15);
  // The painted glass often comes back nearly opaque, so read it as light and shade over
  // the refracted backdrop instead of pasting it on top: dark facet lines darken what is
  // behind, bright glints add, and the backdrop always shows through.
  float lum = dot(g.rgb, vec3(0.299, 0.587, 0.114));
  float shade = mix(1.0, clamp(lum * 1.25, 0.25, 1.15), 0.55);
  vec3 col = refr * tint * shade * (0.96 - 0.08 * th);
  col += max(lum - 0.8, 0.0) * 1.6;
  col += spec * 0.8 + fres * 0.18;
  o = vec4(mix(base, col, cover), 1.0);
}`;

function texture(gl: WebGL2RenderingContext, unit: number, source: TexImageSource | null) {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 0]));
  return t;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
  return s;
}

type Backdrop = "stripes" | "chart" | "night" | "photo";
const MODES: Record<Backdrop, number> = { stripes: 0, chart: 1, night: 2, photo: 3 };
const OFF = "This browser has 3D turned off. Turn on hardware acceleration, or open it on your phone.";

export interface GlassMaps {
  glass: string;
  normal: string;
  depth?: string;
  caustic?: string;
  backdrop?: string;
}

export function GlassViewer({ glass, normal, depth, caustic, backdrop }: GlassMaps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState<{ w: number; h: number } | null>(null);
  const [fit, setFit] = useState<{ width: number; height: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bg, setBg] = useState<Backdrop>(backdrop ? "photo" : "stripes");
  const [caus, setCaus] = useState(true);
  const state = useRef({ tilt: [0, 0], target: [0, 0], idle: 0, mode: MODES[backdrop ? "photo" : "stripes"], caus: 1 });

  useEffect(() => {
    state.current.mode = MODES[bg];
    state.current.caus = caus ? 1 : 0;
  }, [bg, caus]);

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

  useEffect(() => {
    let stop = false;
    let raf = 0;
    (async () => {
      try {
        const [gi, ni, di, ci, bi] = await Promise.all([
          loadImage(glass),
          loadImage(normal),
          depth ? loadImage(depth).catch(() => null) : null,
          caustic ? loadImage(caustic).catch(() => null) : null,
          backdrop ? loadImage(backdrop).catch(() => null) : null,
        ]);
        if (stop) return;
        setShape({ w: gi.naturalWidth, h: gi.naturalHeight });
        const c = canvas.current!;
        let gl: WebGL2RenderingContext | null = null;
        try {
          gl = c.getContext("webgl2", { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
        } catch {
          gl = null;
        }
        if (!gl) throw new Error(OFF);
        c.addEventListener("webglcontextlost", () => setError(OFF));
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
        texture(gl, 0, gi);
        texture(gl, 1, ni);
        texture(gl, 2, di);
        texture(gl, 3, ci);
        texture(gl, 4, bi);
        ["uGlass", "uNormal", "uDepth", "uCaus", "uBg"].forEach((u, i) => gl!.uniform1i(gl!.getUniformLocation(prog, u), i));
        const u = (name: string) => gl!.getUniformLocation(prog, name);
        const uMode = u("uMode");
        const uAspect = u("uAspect");
        const uTime = u("uTime");
        const uBend = u("uBend");
        const uCausOn = u("uCausOn");
        const uTilt = u("uTilt");
        const uLight = u("uLight");
        gl.uniform1f(uAspect, gi.naturalWidth / gi.naturalHeight);
        gl.uniform1f(uBend, 1);
        const hasCaus = !!ci;

        const loop = () => {
          if (stop || !gl) return;
          const s = state.current;
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const rw = Math.round(c.clientWidth * dpr);
          const rh = Math.round(c.clientHeight * dpr);
          if (rw > 1 && (c.width !== rw || c.height !== rh)) {
            c.width = rw;
            c.height = rh;
          }
          // A slow sway when nobody is touching it, so the glass reads as glass straight away.
          s.idle += 1;
          if (s.idle > 90) {
            const t = performance.now() / 1000;
            s.target = [Math.sin(t * 0.5) * 0.7, Math.cos(t * 0.37) * 0.45];
          }
          s.tilt[0] += (s.target[0] - s.tilt[0]) * 0.1;
          s.tilt[1] += (s.target[1] - s.tilt[1]) * 0.1;
          gl.viewport(0, 0, c.width, c.height);
          gl.uniform1i(uMode, s.mode === 3 && !bi ? 0 : s.mode);
          gl.uniform1f(uCausOn, hasCaus ? s.caus : 0);
          gl.uniform1f(uTime, performance.now() / 1000);
          gl.uniform2f(uTilt, s.tilt[0], s.tilt[1]);
          gl.uniform3f(uLight, -0.45 - s.tilt[0] * 0.6, 0.45 + s.tilt[1] * 0.6, 0.8);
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
  }, [glass, normal, depth, caustic, backdrop]);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    state.current.idle = 0;
    state.current.target = [((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2];
  };

  const tiltWithPhone = async () => {
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    try {
      if (DOE?.requestPermission && (await DOE.requestPermission()) !== "granted") return;
    } catch {
      return;
    }
    window.addEventListener("deviceorientation", (ev) => {
      state.current.idle = 0;
      state.current.target = [Math.max(-1, Math.min(1, (ev.gamma ?? 0) / 30)), Math.max(-1, Math.min(1, ((ev.beta ?? 45) - 45) / 30))];
    });
  };

  const save = () => {
    const c = canvas.current;
    if (!c) return;
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = "playground-glass.png";
    a.click();
  };

  const chips: { key: Backdrop; name: string }[] = [
    ...(backdrop ? [{ key: "photo" as const, name: "Your photo" }] : []),
    { key: "stripes", name: "Stripes" },
    { key: "chart", name: "Grid" },
    { key: "night", name: "Night" },
  ];

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center">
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
              point(e);
            }}
            onPointerMove={point}
          />
        </div>
      )}
      <div className="mt-3 flex shrink-0 flex-wrap items-center justify-center gap-1.5">
        <div className="glass flex items-center gap-1 rounded-full p-1">
          {chips.map((m) => (
            <button key={m.key} type="button" onClick={() => setBg(m.key)} className={`h-9 rounded-full px-3 text-[13px] font-medium transition ${bg === m.key ? "bg-ink text-white" : "text-ink"}`}>
              {m.name}
            </button>
          ))}
        </div>
        <div className="glass flex items-center gap-1 rounded-full p-1">
          {caustic && (
            <button type="button" onClick={() => setCaus((x) => !x)} className={`h-9 rounded-full px-3 text-[13px] font-medium ${caus ? "bg-ink text-white" : "text-ink"}`}>
              Caustics
            </button>
          )}
          <button type="button" onClick={save} className="h-9 rounded-full px-3 text-[13px] font-medium text-ink">
            PNG ↓
          </button>
        </div>
        {typeof window !== "undefined" && "DeviceOrientationEvent" in window && (
          <button type="button" onClick={tiltWithPhone} className="glass h-11 rounded-full px-4 text-[13px] font-medium">
            Tilt with phone
          </button>
        )}
      </div>
    </div>
  );
}
