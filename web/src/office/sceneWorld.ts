// Office 3D's stage: the renderer (transparent, so the page's own background shows around the floor), a low-angle
// camera with a narrow lens (an isometric feel that still has depth when it turns), orbit controls (drag to orbit, wheel
// or pinch to zoom, two fingers to pan), the light, a grid floor that fades into the page, and a shadow catcher.
// Built once per mount; runOffice.ts drives it. Colours come from the look (palette.ts) and change with the theme.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { OfficePalette } from "./palette";

export type Stage = ReturnType<typeof buildStage>;

const FLOOR_VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FLOOR_FRAG = /* glsl */ `
  uniform vec3 uFloor, uGrid;
  uniform vec2 uCenter;
  uniform float uRadius;
  varying vec3 vWorld;
  float grid(vec2 p, float step, float width) {
    vec2 q = p / step;
    vec2 d = abs(fract(q - 0.5) - 0.5) / fwidth(q);
    return 1.0 - clamp(min(d.x, d.y) - width, 0.0, 1.0);
  }
  void main() {
    vec2 p = vWorld.xz;
    float g = grid(p, 1.2, 0.0) * 0.45 + grid(p, 6.0, 0.4) * 0.55;
    float dist = length(p - uCenter);
    float fade = 1.0 - smoothstep(uRadius * 0.95, uRadius * 1.75, dist);
    vec3 col = mix(uFloor, uGrid, g * (1.0 - smoothstep(uRadius * 0.6, uRadius * 1.5, dist)));
    // to the output colours first, then premultiplied: the fade blends into the page behind the canvas without a band
    gl_FragColor = vec4(linearToOutputTexel(vec4(col, 1.0)).rgb * fade, fade);
  }`;

export function buildStage(host: HTMLElement, opts: { phone: boolean; reduced: boolean }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft in r187 (PCFSoftShadowMap was folded into it)
  renderer.shadowMap.autoUpdate = false; // drawn again only when something moves (runOffice asks)
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none;-webkit-tap-highlight-color:transparent";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);

  // room names and cat tags: HTML over the canvas, in the look's own fonts and tokens
  const labels = new CSS2DRenderer();
  labels.domElement.style.cssText = "position:absolute;inset:0;z-index:0;isolation:isolate;pointer-events:none;overflow:hidden"; // its own stack: the labels' z-order never climbs over the HUD
  host.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 900);
  camera.position.set(30, 32, 30);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !opts.reduced;
  controls.dampingFactor = 0.09;
  controls.rotateSpeed = opts.phone ? 0.7 : 0.55;
  controls.zoomSpeed = 0.9;
  controls.minPolarAngle = 0.28; // never straight down
  controls.maxPolarAngle = 1.22; // never under the floor
  controls.screenSpacePanning = false; // panning slides along the floor
  controls.autoRotateSpeed = 0.45; // a full turn in a little over two minutes
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.zoomToCursor = !opts.phone;

  const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0.6);
  const sun = new THREE.DirectionalLight(0xffffff, 0.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.phone ? 1024 : 2048, opts.phone ? 1024 : 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  scene.add(hemi, sun, sun.target);

  const floorMat = new THREE.ShaderMaterial({
    uniforms: { uFloor: { value: new THREE.Color() }, uGrid: { value: new THREE.Color() }, uCenter: { value: new THREE.Vector2() }, uRadius: { value: 20 } },
    vertexShader: FLOOR_VERT,
    fragmentShader: FLOOR_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const floorGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.renderOrder = -10; // first of the see-through things: everything else draws over it
  scene.add(floor);
  // shadows that fall between the rooms, on the plain floor
  const catcherMat = new THREE.ShadowMaterial({ opacity: 0.15, depthWrite: false });
  const catcher = new THREE.Mesh(floorGeo, catcherMat);
  catcher.position.y = 0.004;
  catcher.receiveShadow = true;
  catcher.renderOrder = -9;
  scene.add(catcher);

  // the floor, the light and its shadow box follow the office's size
  const frame = (center: { x: number; z: number }, radius: number) => {
    const size = radius * 5 + 40;
    floor.scale.set(size, 1, size);
    floor.position.set(center.x, 0, center.z);
    catcher.scale.set(radius * 3 + 10, 1, radius * 3 + 10);
    catcher.position.set(center.x, 0.004, center.z);
    floorMat.uniforms.uCenter.value.set(center.x, center.z);
    floorMat.uniforms.uRadius.value = radius;
    sun.target.position.set(center.x, 0, center.z);
    sun.position.set(center.x - radius * 0.9 - 8, radius * 1.6 + 18, center.z + radius * 0.7 + 6);
    const c = sun.shadow.camera;
    const r = radius + 3;
    c.left = -r;
    c.right = r;
    c.top = r;
    c.bottom = -r;
    c.near = 1;
    c.far = radius * 4 + 60;
    c.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
  };

  const paint = (p: OfficePalette) => {
    floorMat.uniforms.uFloor.value.set(p.floor);
    floorMat.uniforms.uGrid.value.set(p.grid);
    // three's lights are physical (a lit white face shows 1/pi of the light): a room's floor shows its colour at about
    // 0.93 of full in a light theme, a little lower in a dark one, and the sides shade off from there
    hemi.color.set(p.dark ? "#d9def0" : "#ffffff");
    hemi.groundColor.set(p.floor);
    hemi.intensity = p.dark ? 1.3 : 1.45;
    sun.color.set(p.dark ? "#f3ead8" : "#fff6e8");
    sun.intensity = p.dark ? 1.45 : 1.75;
    catcherMat.opacity = p.dark ? 0.38 : 0.13;
    renderer.shadowMap.needsUpdate = true;
  };

  const dispose = () => {
    controls.dispose();
    floorGeo.dispose();
    floorMat.dispose();
    catcherMat.dispose();
    sun.shadow.map?.dispose();
    renderer.dispose();
    renderer.forceContextLoss(); // give the GPU context back now: iOS keeps only a few
    canvas.remove();
    labels.domElement.remove();
  };

  return { renderer, canvas, labels, scene, camera, controls, hemi, sun, floor, frame, paint, dispose };
}
