"use client";

// Paint a 3D model with Nano Banana 3: a clay model is rendered from four
// sides into one 2x2 sheet, the model paints all four views at once (so the
// style matches all the way round), and the paint is projected back onto the
// model from each camera, each view counting most where it faces the surface.

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { loadImage, runApi } from "@/lib/lab/client";
import { money } from "@/lib/lab/models";

type Shape = "rock" | "vase" | "mushroom" | "knot";

const SHAPES: { key: Shape; name: string }[] = [
  { key: "rock", name: "Rock" },
  { key: "vase", name: "Vase" },
  { key: "mushroom", name: "Mushroom" },
  { key: "knot", name: "Knot" },
];

const IDEAS = ["Mossy granite with lichen", "Glazed blue and white porcelain", "Weathered bronze with green patina", "Candy-striped toy plastic"];

/** Cheap smooth noise for the rock. */
function noise3(x: number, y: number, z: number) {
  return Math.sin(x * 1.7 + Math.sin(y * 2.3)) * 0.5 + Math.sin(y * 2.9 + Math.sin(z * 1.3)) * 0.3 + Math.sin(z * 3.7 + Math.sin(x * 2.1)) * 0.2;
}

function makeGeometry(shape: Shape): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  if (shape === "rock") {
    g = new THREE.IcosahedronGeometry(1, 24);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i);
      const n = noise3(v.x * 1.4, v.y * 1.4, v.z * 1.4) * 0.22 + noise3(v.x * 4, v.y * 4, v.z * 4) * 0.06;
      v.multiplyScalar(1 + n);
      v.y *= 0.72;
      p.setXYZ(i, v.x, v.y, v.z);
    }
  } else if (shape === "vase") {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 40; i += 1) {
      const t = i / 40;
      const r = 0.35 + Math.sin(t * Math.PI * 1.1) * 0.55 - t * 0.15 + (t > 0.85 ? (t - 0.85) * 2.2 : 0);
      pts.push(new THREE.Vector2(Math.max(0.05, r), t * 2.2 - 1.1));
    }
    g = new THREE.LatheGeometry(pts, 96);
  } else if (shape === "mushroom") {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 50; i += 1) {
      const t = i / 50;
      let r: number;
      let y: number;
      if (t < 0.45) {
        r = 0.22 + 0.06 * Math.sin(t * 9);
        y = -1 + t * 2.4;
      } else {
        const a = ((t - 0.45) / 0.55) * Math.PI * 0.5;
        r = Math.cos(a) * 1.05 + 0.02;
        y = 0.08 + Math.sin(a) * 0.75;
      }
      pts.push(new THREE.Vector2(r, y));
    }
    g = new THREE.LatheGeometry(pts, 96);
  } else {
    g = new THREE.TorusKnotGeometry(0.62, 0.22, 220, 32);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Four cameras around the model, a little above it. */
function viewCameras(): THREE.PerspectiveCamera[] {
  return [0, 1, 2, 3].map((i) => {
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    const a = (i * Math.PI) / 2;
    cam.position.set(Math.sin(a) * 4.6, 1.3, Math.cos(a) * 4.6);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    return cam;
  });
}

const PROJ_VERT = `
varying vec3 vWorld; varying vec3 vNormal;
void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; vNormal = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;

const PROJ_FRAG = `
uniform sampler2D uSheet; uniform mat4 uVP[4]; uniform vec3 uEye[4];
varying vec3 vWorld; varying vec3 vNormal;
void main(){
  vec3 n = normalize(vNormal);
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 c = uVP[i] * vec4(vWorld, 1.0);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    float facing = dot(n, normalize(uEye[i] - vWorld));
    if (facing <= 0.0) continue;
    float w = pow(facing, 4.0);
    // The sheet is 2x2: view 0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right.
    vec2 cell = vec2(mod(float(i), 2.0), 1.0 - floor(float(i) / 2.0));
    vec2 suv = (cell + uv * 0.98 + 0.01) * 0.5;
    acc += texture2D(uSheet, suv).rgb * w; wsum += w;
  }
  vec3 col = wsum > 0.0 ? acc / wsum : vec3(0.5);
  vec3 L = normalize(vec3(0.4, 0.8, 0.6));
  float lit = 0.78 + 0.32 * max(dot(n, L), 0.0);
  gl_FragColor = vec4(col * lit, 1.0);
}`;

export function Paint3D({ onClose, onSpent }: { onClose: () => void; onSpent?: (usd: number) => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState<Shape>("rock");
  const [prompt, setPrompt] = useState(IDEAS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const world = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    mesh: THREE.Mesh;
    clay: THREE.Material;
  } | null>(null);

  useEffect(() => {
    const el = mount.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setClearColor(0xf4f4f2);
    el.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = "none";
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a84, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
    camera.position.set(3.2, 1.6, 3.6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.2;
    controls.enablePan = false;
    const clay = new THREE.MeshStandardMaterial({ color: 0xa8a8a2, roughness: 0.85 });
    const mesh = new THREE.Mesh(makeGeometry("rock"), clay);
    scene.add(mesh);
    world.current = { renderer, scene, camera, mesh, clay };
    let raf = 0;
    const size = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      world.current = null;
    };
  }, []);

  useEffect(() => {
    const w = world.current;
    if (!w) return;
    w.mesh.geometry.dispose();
    w.mesh.geometry = makeGeometry(shape);
    w.mesh.material = w.clay;
    // A new shape starts unpainted.
     
    setSheet(null);
  }, [shape]);

  /** The clay model from four sides, as one 1024 px 2x2 sheet on mid-grey. */
  const renderSheet = (): string => {
    const w = world.current!;
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setSize(512, 512, false);
    r.setPixelRatio(1);
    r.setClearColor(0x808080);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6a6a66, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    const m = new THREE.Mesh(w.mesh.geometry, w.clay);
    scene.add(m);
    const out = document.createElement("canvas");
    out.width = 1024;
    out.height = 1024;
    const ctx = out.getContext("2d")!;
    viewCameras().forEach((cam, i) => {
      r.render(scene, cam);
      ctx.drawImage(r.domElement, (i % 2) * 512, Math.floor(i / 2) * 512);
    });
    r.dispose();
    return out.toDataURL("image/jpeg", 0.92);
  };

  const paint = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const src = renderSheet();
      const result = await runApi({ model: "nano", tool: "paint3d", prompt, src });
      const url = result.outputs[0]?.url;
      if (!url) throw new Error("No painted views came back.");
      setSheet(url);
      setCost(result.usd);
      onSpent?.(result.usd);
      const img = await loadImage(url);
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      const cams = viewCameras();
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uSheet: { value: tex },
          uVP: { value: cams.map((c) => new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)) },
          uEye: { value: cams.map((c) => c.position.clone()) },
        },
        vertexShader: PROJ_VERT,
        fragmentShader: PROJ_FRAG,
      });
      world.current!.mesh.material = mat;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-stage pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <div>
          <p className="font-display text-xl leading-none tracking-wide">PAINT 3D</p>
          <p className="mt-0.5 text-[11px] text-mute">After @junglesilicon · Nano Banana 3 paints four views at once</p>
        </div>
        <button type="button" onClick={onClose} className="glass h-11 rounded-full px-4 text-sm font-medium">
          Done
        </button>
      </div>
      <div ref={mount} className="relative min-h-0 flex-1">
        {sheet && (
          <a href={sheet} target="_blank" rel="noreferrer" className="absolute top-2 right-3 z-10 block w-20 overflow-hidden rounded-lg border border-line shadow" title="The four painted views">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={sheet} alt="The four painted views" className="block w-full" />
          </a>
        )}
        {busy && <p className="glass absolute top-3 left-1/2 -translate-x-1/2 rounded-full px-4 py-2 text-[13px]">Painting all four sides…</p>}
      </div>
      <div className="glass-panel mx-3 mb-3 shrink-0 rounded-3xl p-3">
        <div className="[scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2">
          {SHAPES.map((s) => (
            <button key={s.key} type="button" onClick={() => setShape(s.key)} className={`h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium ${shape === s.key ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-line"}`}>
              {s.name}
            </button>
          ))}
        </div>
        <div className="[scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2">
          {IDEAS.map((i) => (
            <button key={i} type="button" onClick={() => setPrompt(i)} className="h-8 shrink-0 rounded-full bg-white px-3 text-[12px] text-mute ring-1 ring-line">
              {i}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={1} aria-label="How to paint it" className="min-h-11 flex-1 resize-none rounded-2xl bg-white px-3.5 py-3 text-[15px] ring-1 ring-line outline-none focus:ring-ink" />
          <button type="button" onClick={paint} disabled={busy || !prompt.trim()} className="glass-cta h-11 shrink-0 rounded-full px-5 text-sm font-medium disabled:opacity-40">
            {busy ? "…" : "Paint"}
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-mute">
          {error ? <span className="text-accent">{error}</span> : cost !== null ? `Painted for ${money(cost)}. Drag to turn it.` : "About 4¢ a paint. Drag to turn it."}
        </p>
      </div>
    </div>
  );
}
