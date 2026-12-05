// Oggetti 3D a strati del sito (Versione 2).
// Sotto il piano di stampa: forma piena, grigia, rigata dagli strati. Sopra: nuvola di punti.
// Sul piano: la riga blu oltremare. Tutto servito dal dominio: three.js, Draco e modelli sono in locale.
import * as T from './three.min.js';

const fermo = matchMedia('(prefers-reduced-motion: reduce)').matches;
// solo per le schermate di controllo: ?piano=1 mostra gli oggetti interi e fermi
const pianoFisso = parseFloat(new URLSearchParams(location.search).get('piano'));
// oggetti vuoti: si costruisce solo l'involucro (scelta di Paolo, 05/12). ?pieno=1 mostra la sezione piena
const PIENO = new URLSearchParams(location.search).get('pieno') === '1';
window.strati3D = { galleria: null, pronto: false };

// ---------- materiali ----------
const VS = `
varying vec3 vW; varying vec3 vN;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = `
uniform vec3 uCol; uniform float uSpec; uniform float uP; uniform float uD; uniform float uB; uniform float uH; uniform float uPieno;
varying vec3 vW; varying vec3 vN;
void main(){
  if (vW.y > uP) discard;
  if (!gl_FrontFacing && uPieno > 0.5) {
    // oggetto pieno: dove il piano lo taglia si vede la sezione, come lo strato appena stampato
    float tr = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 7.0));
    vec3 cap = vec3(0.36) * (1.0 - 0.07 * tr);   // stesso tono per tutta la sezione, anche dove ci sono i vetri
    gl_FragColor = vec4(pow(cap, vec3(1.0 / 2.2)), 1.0);
    return;
  }
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vW);
  vec3 L1 = normalize(vec3(-0.55, 0.85, 0.65));   // luce principale, morbida
  vec3 L2 = normalize(vec3(0.85, 0.25, -0.35));   // riempimento
  float d1 = max(dot(n, L1), 0.0); d1 = d1 * 0.8 + 0.2 * d1 * d1;
  float d2 = max(dot(n, L2), 0.0);
  float hemi = 0.55 + 0.45 * n.y;
  float spec = pow(max(dot(n, normalize(L1 + v)), 0.0), 36.0) * uSpec;
  float ao = mix(0.62, 1.0, smoothstep(0.0, 0.22 * uH, vW.y));
  vec3 c = uCol * (0.6 * hemi + 0.62 * d1 + 0.26 * d2) * ao + vec3(spec * 0.3);
  c *= 1.0 - 0.2 * pow(1.0 - abs(dot(n, v)), 3.0);
  if (!gl_FrontFacing) c *= 0.62;
  // strati di stampa: righe sottili, sfumate quando diventano più fitte dei pixel
  float t = vW.y * uD; float f = fract(t); float aa = fwidth(t);
  float riga = 1.0 - smoothstep(0.0, aa * 1.2 + 1e-4, min(f, 1.0 - f) - 0.06);
  riga *= 1.0 - smoothstep(0.35, 0.7, aa);
  riga *= mix(1.0, 0.35, smoothstep(0.75, 0.97, abs(n.y)));
  c *= 1.0 - 0.2 * riga;
  // riga blu sul piano di stampa, solo sulle pareti (non sulle facce piatte che il piano attraversa per un istante)
  // riga blu: un filo di spessore costante (circa 2 pixel) sul bordo dove il piano taglia il guscio
  float dy = uP - vW.y, fy = max(fwidth(vW.y), 1e-6);
  if (dy < 1.8 * fy) c = vec3(0.0185, 0.0284, 0.578);  // #2636C8 in lineare
  gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;
const PVS = `
uniform float uS; varying float vY;
void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_PointSize = uS; gl_Position = projectionMatrix * viewMatrix * w; }`;
const PFS = `
uniform float uP; uniform float uB; varying float vY;
void main(){ if (vY < uP + uB) discard; vec2 q = gl_PointCoord - 0.5; if (dot(q, q) > 0.25) discard; gl_FragColor = vec4(0.094, 0.125, 0.122, 0.55); }`;
// ombra a terra: altezza sopra il suolo -> opacità, poi sfocata
const OVS = `varying float vY; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`;
const OFS = `uniform float uP; uniform float uF; varying float vY;
void main(){ if (vY > uP) discard; float a = 1.0 - clamp(vY / uF, 0.0, 1.0); gl_FragColor = vec4(0.0, 0.0, 0.0, a * a); }`;
const BVS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BFS = `uniform sampler2D tD; uniform vec2 uDir; varying vec2 vUv;
void main(){
  vec4 s = vec4(0.0);
  s += texture2D(tD, vUv - 4.0 * uDir) * 0.051; s += texture2D(tD, vUv - 3.0 * uDir) * 0.0918;
  s += texture2D(tD, vUv - 2.0 * uDir) * 0.12245; s += texture2D(tD, vUv - uDir) * 0.1531;
  s += texture2D(tD, vUv) * 0.1633;
  s += texture2D(tD, vUv + uDir) * 0.1531; s += texture2D(tD, vUv + 2.0 * uDir) * 0.12245;
  s += texture2D(tD, vUv + 3.0 * uDir) * 0.0918; s += texture2D(tD, vUv + 4.0 * uDir) * 0.051;
  gl_FragColor = s;
}`;

// toni di grigio (lineari) e lucentezza per materiale
const TONI = {
  base: [0.33, 0.35], carrozzeria: [0.34, 0.55], vetro: [0.045, 1.0], gomma: [0.03, 0.08],
  cerchio: [0.42, 0.7], scuro: [0.05, 0.3], nucleo: [0.12, 0.3],
  tomaia: [0.34, 0.25], intersuola: [0.62, 0.25], battistrada: [0.06, 0.1], dettaglio: [0.2, 0.3], lacci: [0.1, 0.2],
};

// ---------- forme fatte con le formule (dall'anteprima di Desktop) ----------
function loft(nu, nv, fn) {
  const p = new Float32Array(nu * nv * 3), idx = [];
  let k = 0;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const q = fn(i / (nu - 1), j / nv * Math.PI * 2); p[k++] = q[0]; p[k++] = q[1]; p[k++] = q[2]; }
  for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv; j++) { const a = i * nv + j, b = i * nv + (j + 1) % nv, c = a + nv, d = b + nv; idx.push(a, b, c, b, d, c); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function fondo(nv, raggio) {
  // fondo pieno del vaso, alla quota 0
  const p = [0, 0.002, 0], idx = [];
  for (let j = 0; j < nv; j++) { const a = j / nv * Math.PI * 2, r = raggio(a) * (1 + 0.17 * Math.cos(3 * a)); p.push(r * Math.cos(a), 0.002, -r * Math.sin(a)); }
  for (let j = 0; j < nv; j++) idx.push(0, 1 + (j + 1) % nv, 1 + j);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const FORMULE = {
  vaso: () => [{ g: loft(160, 128, (u, a) => {
    const R = 0.40 + 0.21 * Math.sin(u * 3.3 + 0.3) + 0.09 * Math.sin(u * 7.5), r = R * (1 + 0.17 * Math.cos(3 * a + u * 2.4));
    return [r * Math.cos(a), u * 1.55, -r * Math.sin(a)];
  }), m: 'base' }, { g: fondo(128, a => 0.40 + 0.21 * Math.sin(0.3)) , m: 'base' }],
  arte: () => [{ g: new T.TorusKnotGeometry(0.6, 0.2, 300, 36, 2, 3), m: 'base' }],
  pezzo: () => {
    const N = 16, ro = 0.95, ri = 0.78, s = new T.Shape(), p = Math.PI * 2 / N;
    for (let i = 0; i < N; i++) {
      const a = i * p;
      [[ri, 0], [ro, 0.18], [ro, 0.42], [ri, 0.6]].forEach((q, k) => {
        const x = q[0] * Math.cos(a + q[1] * p), y = q[0] * Math.sin(a + q[1] * p);
        (i || k) ? s.lineTo(x, y) : s.moveTo(x, y);
      });
    }
    s.closePath();
    const foro = (sh, x, y, r) => { const h = new T.Path(); h.absarc(x, y, r, 0, Math.PI * 2, true); sh.holes.push(h); };
    foro(s, 0, 0, 0.2);
    for (let i = 0; i < 6; i++) foro(s, 0.52 * Math.cos(i * Math.PI / 3), 0.52 * Math.sin(i * Math.PI / 3), 0.13);
    const ruota = new T.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 28 });
    const m = new T.Shape(); m.absarc(0, 0, 0.33, 0, Math.PI * 2, false); foro(m, 0, 0, 0.2);
    const mozzo = new T.ExtrudeGeometry(m, { depth: 0.52, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 36 });
    ruota.rotateX(-Math.PI / 2); mozzo.rotateX(-Math.PI / 2);
    return [{ g: ruota, m: 'base' }, { g: mozzo, m: 'base' }];
  },
};

// ---------- modelli da file (Blender, compressi con Draco) ----------
let caricatore = null;
async function modello(file) {
  if (!caricatore) {
    const draco = new T.DRACOLoader();
    draco.setDecoderPath(new URL('draco/', import.meta.url).href);
    draco.setDecoderConfig({ type: 'wasm' });
    caricatore = new T.GLTFLoader().setDRACOLoader(draco);
  }
  const gltf = await caricatore.loadAsync(new URL('../modelli/' + file, import.meta.url).href);
  gltf.scene.updateMatrixWorld(true);
  const perMat = {};
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const nome = (o.material && o.material.name || 'base').replace(/\.\d+$/, '');
    (perMat[nome] = perMat[nome] || []).push(g.index ? g : g);
  });
  return Object.entries(perMat).map(([m, gs]) => ({ g: gs.length > 1 ? T.mergeGeometries(gs, false) : gs[0], m }));
}

// ---------- nuvola di punti campionata sulla superficie ----------
function casuale(seme) { return () => { seme |= 0; seme = seme + 0x6D2B79F5 | 0; let t = Math.imul(seme ^ seme >>> 15, 1 | seme); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function nuvola(parti, n) {
  const rnd = casuale(7), cum = [], ref = []; let tot = 0;
  for (const { g: g0 } of parti) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx, ar = Math.hypot(cx, cy, cz) / 2;
      if (ar > 0) { tot += ar; cum.push(tot); ref.push(p, i); }
    }
  }
  const out = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const r = rnd() * tot; let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const md = lo + hi >> 1; if (cum[md] < r) lo = md + 1; else hi = md; }
    const p = ref[lo * 2], i = ref[lo * 2 + 1]; let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    for (let c = 0; c < 3; c++) out[k * 3 + c] = p[i + c] + (p[i + 3 + c] - p[i + c]) * u + (p[i + 6 + c] - p[i + c]) * v;
  }
  return out;
}

// ---------- una scena per ogni riquadro ----------
const scene = [];
function normalizza(parti) {
  const box = new T.Box3();
  parti.forEach(({ g }) => { g.computeBoundingBox(); box.union(g.boundingBox); });
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  const sx = box.max.x - box.min.x, sy = box.max.y - box.min.y, sz = box.max.z - box.min.z;
  const k = 2 / Math.max(sx, sy, sz);
  parti.forEach(({ g }) => { g.translate(-cx, -box.min.y, -cz); g.scale(k, k, k); });
  let ro = 0;
  parti.forEach(({ g }) => { const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) ro = Math.max(ro, Math.hypot(p[i], p[i + 2])); });
  return { h: sy * k, ro };
}

function crea(ospite, parti, o) {
  const { h, ro } = normalizza(parti);
  const canvas = document.createElement('canvas');
  canvas.className = 'oggetto3d';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', o.etichetta || '');
  if (!o.etichetta) canvas.setAttribute('aria-hidden', 'true');
  const R = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  R.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  R.setClearColor(0x000000, 0);
  R.outputColorSpace = T.LinearSRGBColorSpace;
  const comuni = { uP: { value: h }, uD: { value: 60 }, uB: { value: 0.01 }, uH: { value: h } };
  const gruppo = new T.Group();
  for (const { g, m } of parti) {
    const [tono, lucido] = TONI[m] || TONI.base;
    gruppo.add(new T.Mesh(g, new T.ShaderMaterial({
      uniforms: { ...comuni, uCol: { value: new T.Color(tono, tono, tono) }, uSpec: { value: lucido }, uPieno: { value: PIENO ? 1 : 0 } },
      vertexShader: VS, fragmentShader: FS, side: T.DoubleSide,
    })));
  }
  const pg = new T.BufferGeometry();
  pg.setAttribute('position', new T.BufferAttribute(nuvola(parti, o.punti), 3));
  const uS = { value: o.taglia * R.getPixelRatio() };
  gruppo.add(new T.Points(pg, new T.ShaderMaterial({ uniforms: { uP: comuni.uP, uB: comuni.uB, uS }, vertexShader: PVS, fragmentShader: PFS, transparent: true, depthWrite: false })));
  const sc = new T.Scene(); sc.add(gruppo);
  const cam = new T.PerspectiveCamera(24, 1, 0.05, 60);

  // ombra a terra (contatto), rifatta a ogni fotogramma perché l'oggetto gira e cresce
  const L = ro * 2.6, RT = new T.WebGLRenderTarget(256, 256), RT2 = new T.WebGLRenderTarget(256, 256);
  RT.texture.generateMipmaps = RT2.texture.generateMipmaps = false;
  const pianoG = new T.PlaneGeometry(L, L).rotateX(Math.PI / 2);
  const suolo = new T.Mesh(pianoG, new T.MeshBasicMaterial({ map: RT.texture, transparent: true, opacity: o.ombra, depthWrite: false }));
  suolo.scale.y = -1; suolo.position.y = -0.002; suolo.renderOrder = -1;
  sc.add(suolo);
  const camO = new T.OrthographicCamera(-L / 2, L / 2, L / 2, -L / 2, 0, h * 1.2);
  camO.rotation.x = Math.PI / 2;
  const matO = new T.ShaderMaterial({ uniforms: { uP: comuni.uP, uF: { value: h * 0.35 } }, vertexShader: OVS, fragmentShader: OFS, transparent: true, depthTest: false, depthWrite: false });
  const sfoca = new T.ShaderMaterial({ uniforms: { tD: { value: null }, uDir: { value: new T.Vector3() } }, vertexShader: BVS, fragmentShader: BFS, depthTest: false, depthWrite: false });
  sfoca.uniforms.uDir.value = { x: 0, y: 0 };
  const lastra = new T.Mesh(pianoG, sfoca), scLastra = new T.Scene(); lastra.position.y = h * 0.02; scLastra.add(lastra);

  ospite.parentNode.insertBefore(canvas, ospite);
  const s = { R, sc, cam, gruppo, comuni, h, ro, o, canvas, ospite, vis: true, w: 0, ht: 0, uS,
    imbardata: o.giro, beccheggio: 0, vel: 0, tiro: false, ultimoTocco: -1e9, t0: performance.now(),
    ombra: { RT, RT2, camO, matO, sfoca, lastra, scLastra, suolo } };
  trascina(s);
  scene.push(s);
  return s;
}

function trascina(s) {
  const c = s.canvas; let x0 = 0, y0 = 0, id = null;
  c.style.touchAction = 'pan-y';
  c.addEventListener('pointerdown', e => { id = e.pointerId; s.tiro = true; x0 = e.clientX; y0 = e.clientY; s.vel = 0; c.setPointerCapture(id); c.classList.add('preso'); });
  c.addEventListener('pointermove', e => {
    if (!s.tiro || e.pointerId !== id) return;
    const dx = e.clientX - x0, dy = e.clientY - y0; x0 = e.clientX; y0 = e.clientY;
    s.imbardata += dx * 0.011; s.vel = dx * 0.011;
    s.beccheggio = Math.max(-0.35, Math.min(0.5, s.beccheggio + dy * 0.006));
    s.ultimoTocco = performance.now(); s.w = 0;
  });
  const fine = () => { s.tiro = false; s.ultimoTocco = performance.now(); c.classList.remove('preso'); };
  c.addEventListener('pointerup', fine); c.addEventListener('pointercancel', fine);
}

function misura(s) {
  const b = s.canvas.getBoundingClientRect();
  if (!b.width || (b.width === s.w && b.height === s.ht && s.e === s.beccheggio)) return;
  s.w = b.width; s.ht = b.height; s.e = s.beccheggio;
  s.R.setSize(b.width, b.height, false);
  const asp = b.width / b.height, fv = s.cam.fov * Math.PI / 360, fh = Math.atan(Math.tan(fv) * asp);
  const e = (s.o.elev * Math.PI / 180) + s.beccheggio;
  const rv = s.h / 2 * Math.cos(e) + s.ro * Math.sin(e);
  const d = 1.1 * Math.max(s.ro / Math.tan(fh), rv / Math.tan(fv)) / (s.o.zoom || 1) + s.ro;
  s.cam.aspect = asp;
  s.cam.position.set(0, s.h / 2 + d * Math.sin(e), d * Math.cos(e));
  s.cam.lookAt(0, s.h / 2 * 0.92, 0);
  s.cam.updateProjectionMatrix();
  // strati di circa 3 pixel, qualunque sia la grandezza del riquadro
  const pxPerUnita = b.height / (2 * d * Math.tan(fv));
  s.comuni.uD.value = Math.max(18, Math.min(160, pxPerUnita / s.o.passo));
  s.comuni.uB.value = 2.2 / pxPerUnita;
}

function ombra(s) {
  const { RT, RT2, camO, matO, sfoca, lastra, scLastra, suolo } = s.ombra, R = s.R;
  suolo.visible = false;
  const prima = s.sc.overrideMaterial, sfondo = s.sc.background;
  s.sc.overrideMaterial = matO;
  const pts = s.gruppo.children.filter(c => c.isPoints); pts.forEach(p => { p.visible = false; });
  R.setRenderTarget(RT); R.setClearColor(0x000000, 0); R.clear(); R.render(s.sc, camO);
  s.sc.overrideMaterial = prima; pts.forEach(p => { p.visible = true; });
  for (let k = 0; k < 2; k++) {
    sfoca.uniforms.tD.value = RT.texture; sfoca.uniforms.uDir.value = { x: 1.6 / 256, y: 0 };
    R.setRenderTarget(RT2); R.clear(); R.render(scLastra, camO);
    sfoca.uniforms.tD.value = RT2.texture; sfoca.uniforms.uDir.value = { x: 0, y: 1.6 / 256 };
    R.setRenderTarget(RT); R.clear(); R.render(scLastra, camO);
  }
  R.setRenderTarget(null);
  suolo.visible = true;
}

let tPrec = performance.now();
function disegna(s, t, dt) {
  // rotazione: lenta da ferma, col dito o il mouse quando si trascina, poi riprende piano
  if (!s.tiro) {
    s.vel *= Math.pow(0.0025, dt);
    s.imbardata += s.vel;
    const pausa = t - s.ultimoTocco > 1800;
    if (!fermo && !(pianoFisso >= 0) && pausa) s.imbardata += s.o.vel * dt * 1000;
  }
  s.gruppo.rotation.y = s.imbardata;
  misura(s);
  let p;
  if (pianoFisso >= 0) p = pianoFisso;
  else if (fermo) p = s.o.fermo;
  else if (s.o.galleria && window.strati3D.galleria !== null) p = window.strati3D.galleria;
  else p = Math.min(1, ((t - s.t0) * s.o.ritmo + s.o.fase) % 1.35);
  s.comuni.uP.value = s.h * (0.015 + p * 1.0);
  ombra(s);
  s.R.render(s.sc, s.cam);
}

function ciclo(t) {
  const dt = Math.min(0.05, (t - tPrec) / 1000); tPrec = t;
  for (const s of scene) if (s.vis) disegna(s, t, dt);
  requestAnimationFrame(ciclo);
}

// ---------- avvio ----------
const CONF = {
  vaso: { elev: 22, giro: 0.4, vel: 0.00028, punti: 7000, taglia: 1.6, passo: 3.2, fermo: 0.62, ritmo: 0.00007, fase: 0, ombra: 0.5 },
  arte: { elev: 14, giro: 0.5, vel: 0.00022, passo: 3.0 },
  // auto: «Generic Supercar» di Mona x Supercars (Sketchfab, CC BY 4.0), con ruote e fori chiusi (05/12); ?auto=guscio solo scocca, ?auto=completa con ruote e fori aperti, ?auto=mia quella modellata da Claude Code
  auto: { zoom: 1.3, elev: 16, giro: -2.35, vel: 0.00016, passo: 2.8, file: ({ mia: 'supercar.glb', completa: 'supercar-scaricata.glb', guscio: 'supercar-guscio.glb' })[new URLSearchParams(location.search).get('auto')] || 'supercar-chiusa.glb' },
  pezzo: { elev: 34, giro: 0.2, vel: 0.0002, passo: 3.0 },
  scarpa: { zoom: 1.12, elev: 14, giro: -2.35, vel: 0.00016, passo: 2.8, file: 'scarpa.glb' },
  // borsa: modello originale di Claude Code (05/12, borsa_mia.py, nessun modello esterno; la borsa MakerWorld non si può pubblicare), al posto della scarpa; ?pelle=scarpa mostra la scarpa
  borsa: { zoom: 1.12, elev: 14, giro: 0, vel: 0.00016, passo: 2.8, file: 'borsa-mia.glb' },
};
const DEF_SCHEDA = { punti: 2600, taglia: 1.3, fermo: 0.66, galleria: true, ritmo: 0.00007, ombra: 0.55 };

async function avvia(ospite, nome, extra) {
  const o = { ...DEF_SCHEDA, ...CONF[nome], ...extra };
  const parti = o.file ? await modello(o.file) : FORMULE[nome]();
  const s = crea(ospite, parti, o);
  misura(s); disegna(s, performance.now(), 0);
  ospite.style.display = 'none';
  return s;
}

function ripiego() {
  scene.forEach(s => { s.canvas.remove(); s.ospite.style.display = ''; });
  scene.length = 0;
  if (window.avviaStrati2D) window.avviaStrati2D();
}

try {
  const prova = document.createElement('canvas');
  if (!(prova.getContext('webgl2') || prova.getContext('webgl'))) throw new Error('niente WebGL');
  const hero = document.getElementById('strati');
  await avvia(hero, 'vaso', { galleria: false, etichetta: hero.getAttribute('aria-label') });
  window.strati3D.pronto = true;
  const nomi = ['arte', 'auto', 'pezzo', new URLSearchParams(location.search).get('pelle') === 'scarpa' ? 'scarpa' : 'borsa'];
  const figure = [...document.querySelectorAll('.settori svg[role="img"]')].slice(0, 4);
  const avviate = new Set();
  const vicino = new IntersectionObserver(voci => {
    voci.forEach(v => {
      if (!v.isIntersecting || avviate.has(v.target)) return;
      avviate.add(v.target);
      const i = figure.indexOf(v.target);
      avvia(v.target, nomi[i], { fase: 0.3 + i * 0.22 }).then(s => vista.observe(s.canvas)).catch(err => {
        console.warn('oggetto 3D non caricato, resta il disegno', nomi[i], err);
      });
    });
  }, { rootMargin: '400px 0px' });
  figure.forEach(f => vicino.observe(f));
  const vista = new IntersectionObserver(voci => voci.forEach(v => { const s = scene.find(x => x.canvas === v.target); if (s) s.vis = v.isIntersecting; }), { rootMargin: '120px' });
  vista.observe(scene[0].canvas);
  if (fermo) {
    // niente animazione: si ridisegna solo quando si trascina o cambia la finestra
    const una = () => { scene.forEach(s => { s.w = 0; disegna(s, performance.now(), 0); }); };
    addEventListener('resize', una);
    const giro = t => { const dt = Math.min(0.05, (t - tPrec) / 1000); tPrec = t; scene.forEach(s => { if (s.vis && (s.tiro || Math.abs(s.vel) > 1e-4)) disegna(s, t, dt); }); requestAnimationFrame(giro); };
    requestAnimationFrame(giro);
  } else requestAnimationFrame(ciclo);
} catch (err) {
  console.warn('3D non disponibile, restano i disegni', err);
  ripiego();
}
