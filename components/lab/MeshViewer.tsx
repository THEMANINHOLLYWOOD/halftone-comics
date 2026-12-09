"use client";

// One photo becomes a real 3D object: Nano Banana 3's depth map is projected
// back through a camera into a point cloud, joined into a triangle mesh
// (torn wherever depth jumps, so edges stay clean), lit with its normal map,
// and shown live. Turn it around with a finger, view it as points or wires,
// and save it as a GLB that opens in any 3D app.

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { loadImage } from "@/lib/lab/client";

type View = "mesh" | "points" | "wire";

const FOV = 50;
const NEAR = 1;
const RANGE = 1.6;
/** A depth jump bigger than this between neighbours tears the mesh there. */
const TEAR = 0.07;

function gray(img: HTMLImageElement, w: number, h: number): Float32Array {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) out[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255;
  // A light blur so single noisy pixels don't become spikes.
  const s = new Float32Array(out.length);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy += 1)
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) {
            sum += out[yy * w + xx];
            n += 1;
          }
        }
      s[y * w + x] = sum / n;
    }
  return s;
}

function texture(img: HTMLImageElement, srgb: boolean) {
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

export function MeshViewer({ color, depth, normal }: { color: string; depth: string; normal: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("mesh");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const api = useRef<{ setView: (v: View) => void; save: () => void } | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let stop = false;
    let raf = 0;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: window.devicePixelRatio < 2, alpha: true, powerPreference: "high-performance" });
    } catch {
      queueMicrotask(() => setError("This browser has 3D turned off. Turn on hardware acceleration, or open it on your phone."));
      return;
    }
    renderer.domElement.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
      setError("The 3D view stopped. Try Tilt instead.");
    });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = "none";
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 20);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 0.6;
    controls.maxDistance = 4;
    controls.minAzimuthAngle = -1.1;
    controls.maxAzimuthAngle = 1.1;
    controls.minPolarAngle = Math.PI / 2 - 0.9;
    controls.maxPolarAngle = Math.PI / 2 + 0.9;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    scene.add(sun);
    let touched = 0;
    controls.addEventListener("start", () => (touched = performance.now()));

    const fit = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();

    (async () => {
      try {
        const [ci, di, ni] = await Promise.all([loadImage(color), loadImage(depth), loadImage(normal)]);
        if (stop) return;
        const aspect = ci.naturalWidth / ci.naturalHeight;
        const cols = aspect >= 1 ? 200 : Math.round(200 * aspect);
        const rows = Math.max(2, Math.round(cols / aspect));
        const d = gray(di, cols, rows);
        const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
        const pos = new Float32Array(cols * rows * 3);
        const uv = new Float32Array(cols * rows * 2);
        for (let y = 0; y < rows; y += 1)
          for (let x = 0; x < cols; x += 1) {
            const i = y * cols + x;
            const u = x / (cols - 1);
            const v = y / (rows - 1);
            const z = NEAR + (1 - d[i]) * RANGE; // white is near
            pos[i * 3] = (u * 2 - 1) * tan * z * aspect;
            pos[i * 3 + 1] = (1 - v * 2) * tan * z;
            pos[i * 3 + 2] = -z;
            uv[i * 2] = u;
            uv[i * 2 + 1] = 1 - v;
          }
        const index: number[] = [];
        const ok = (a: number, b: number, c: number) => Math.max(d[a], d[b], d[c]) - Math.min(d[a], d[b], d[c]) < TEAR;
        for (let y = 0; y < rows - 1; y += 1)
          for (let x = 0; x < cols - 1; x += 1) {
            const a = y * cols + x;
            const b = a + 1;
            const c = a + cols;
            const e = c + 1;
            if (ok(a, c, b)) index.push(a, c, b);
            if (ok(b, c, e)) index.push(b, c, e);
          }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
        geo.setIndex(index);
        geo.computeVertexNormals();
        const map = texture(ci, true);
        const material = new THREE.MeshStandardMaterial({ map, normalMap: texture(ni, false), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.85, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geo, material);
        const wire = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x141414, wireframe: true, transparent: true, opacity: 0.35 }));
        // Each point takes the photo's colour at its own place.
        const sample = document.createElement("canvas");
        sample.width = cols;
        sample.height = rows;
        const sg = sample.getContext("2d", { willReadFrequently: true })!;
        sg.drawImage(ci, 0, 0, cols, rows);
        const px = sg.getImageData(0, 0, cols, rows).data;
        const colors = new Float32Array(cols * rows * 3);
        const tmp = new THREE.Color();
        for (let i = 0; i < cols * rows; i += 1) {
          tmp.setRGB(px[i * 4] / 255, px[i * 4 + 1] / 255, px[i * 4 + 2] / 255, THREE.SRGBColorSpace);
          colors[i * 3] = tmp.r;
          colors[i * 3 + 1] = tmp.g;
          colors[i * 3 + 2] = tmp.b;
        }
        const cloud = new THREE.BufferGeometry();
        cloud.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        cloud.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        const points = new THREE.Points(cloud, new THREE.PointsMaterial({ vertexColors: true, size: 0.011, sizeAttenuation: true }));
        const group = new THREE.Group();
        group.add(mesh, wire, points);
        scene.add(group);

        const show = (v: View) => {
          mesh.visible = v !== "points";
          wire.visible = v === "wire";
          points.visible = v === "points";
          material.map = v === "wire" ? null : map;
          material.color.set(v === "wire" ? 0xf4f4f2 : 0xffffff);
          material.needsUpdate = true;
        };
        show("mesh");
        const centre = new THREE.Vector3(0, 0, -(NEAR + RANGE * 0.45));
        controls.target.copy(centre);
        camera.position.set(0, 0, 0.15);
        controls.update();
        api.current = {
          setView: show,
          save: () => {
            const only = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide }));
            new GLTFExporter().parse(
              only,
              (out) => {
                const blob = new Blob([out as ArrayBuffer], { type: "model/gltf-binary" });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = "playground-3d.glb";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 4000);
              },
              () => setError("Couldn't save the 3D file."),
              { binary: true },
            );
          },
        };
        setReady(true);
        const t0 = performance.now();
        const loop = (t: number) => {
          raf = requestAnimationFrame(loop);
          // A slow turn until someone touches it, so it reads as 3D at once.
          if (t - touched > 4000) {
            const k = (t - t0) / 1000;
            const offset = new THREE.Vector3(Math.sin(k * 0.6) * 0.35, Math.sin(k * 0.4) * 0.12, 0);
            camera.position.lerp(new THREE.Vector3(centre.x + offset.x, centre.y + offset.y, 0.15), 0.03);
          }
          sun.position.set(camera.position.x + 1, camera.position.y + 2, camera.position.z + 1);
          controls.update();
          renderer.render(scene, camera);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : "Couldn't build the 3D view.");
      }
    })();

    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
  }, [color, depth, normal]);

  return (
    <div className="relative h-full w-full">
      <div ref={host} className="absolute inset-0 overflow-hidden rounded-2xl" />
      {error && <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-mute">{error}</p>}
      {!ready && !error && <div className="dither-wave absolute inset-0 rounded-2xl" />}
      {ready && (
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1 rounded-full p-1 glass">
          {(["mesh", "points", "wire"] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => {
                setView(v);
                api.current?.setView(v);
              }}
              className={`h-8 rounded-full px-3 text-[12px] font-medium ${view === v ? "bg-ink text-white" : ""}`}
            >
              {v === "mesh" ? "Mesh" : v === "points" ? "Points" : "Wire"}
            </button>
          ))}
          <button type="button" onClick={() => api.current?.save()} className="h-8 rounded-full px-3 text-[12px] font-medium" aria-label="Save as a 3D file">
            GLB ↓
          </button>
        </div>
      )}
    </div>
  );
}
