"use client";

import { useEffect, useRef } from "react";

/**
 * Real-time New Year night scene (three.js, loaded on demand, home page only).
 *
 * City in three hazy layers, soft reflecting water with mist, searchlights rising from the roofs and a
 * CPU particle engine for the fireworks. Every burst registers a coloured "flash" that the sky, building
 * and water shaders all read, so it lights the whole scene in its own colour.
 *
 * The canvas never receives pointer events. The hero forwards them through the api passed to onReady:
 *   pointer(x, y, type)  parallax, windows near the mouse, water ripples
 *   launch(x, y)         rocket that bursts at that point of the sky
 *   behindCity()         small gold firework behind the skyline
 */

const NF = 4; // simultaneous flashes the shaders read
const NR = 6; // simultaneous water ripples
const SKY_Z = -18; // depth of the plane fireworks explode on

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOISE = `
  float hh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float nn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }`;

async function boot(el, isDead) {
  const [THREE, { EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, { Reflector }] = await Promise.all([
    import("three"),
    import("three/examples/jsm/postprocessing/EffectComposer.js"),
    import("three/examples/jsm/postprocessing/RenderPass.js"),
    import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
    import("three/examples/jsm/postprocessing/OutputPass.js"),
    import("three/examples/jsm/objects/Reflector.js"),
  ]);
  if (isDead()) return null;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = window.innerWidth < 768;
  const rand = mulberry(2027);
  const V3 = THREE.Vector3;

  /* ---------- renderer / composer ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.25 : 1.5));
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; // the city does not move: draw shadows once
  const cv = renderer.domElement;
  cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  el.appendChild(cv);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 400);
  const look = new V3();
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 0 : 2 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), small ? 0.45 : 0.55, 0.5, 0.95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---------- uniforms shared by all shaders ---------- */
  const uTime = { value: 0 };
  const uPR = { value: renderer.getPixelRatio() };
  const flashPos = Array.from({ length: NF }, () => new THREE.Vector4(0, 0, 0, 0)); // xyz + intensity
  const flashCol = Array.from({ length: NF }, () => new V3(1, 1, 1));
  const ripples = Array.from({ length: NR }, () => new V3(0, 0, -99)); // x, z, start time
  const uF = { value: flashPos }, uFC = { value: flashCol }, uRip = { value: ripples };
  const uMouse = { value: new V3(-999, -999, 0) };
  const uCalm = { value: new THREE.Vector2(-6, 3) }; // world x over which the windows fade in (keeps the text side dark)

  const add = (o) => { scene.add(o); return o; };
  const glowMat = (color, size) => new THREE.PointsMaterial({ map: glowTex, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color });
  const glowCv = document.createElement("canvas");
  glowCv.width = glowCv.height = 64;
  const gx = glowCv.getContext("2d");
  const gr = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,.5)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  gx.fillStyle = gr; gx.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(glowCv);
  const pointsFrom = (pts, mat) => { const p = new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts), mat); p.frustumCulled = false; return add(p); };

  /* ---------- sky: gradient, horizon glow, light from every firework ---------- */
  add(new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uF, uFC },
      vertexShader: "varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform vec4 uF[${NF}]; uniform vec3 uFC[${NF}]; varying vec3 vP;
        void main(){
          vec3 n=normalize(vP); float h=clamp(n.y,0.,1.);
          vec3 c=mix(vec3(.010,.085,.48),vec3(.004,.032,.22),smoothstep(0.,.28,h));
          c=mix(c,vec3(.0015,.008,.06),smoothstep(.16,.8,h));
          c+=vec3(.9,.5,.12)*exp(-pow(h*8.,2.))*(.2+.8*smoothstep(-.3,.6,n.x))*.12;
          vec3 v=normalize(vP-cameraPosition);
          for(int i=0;i<${NF};i++){ vec4 f=uF[i]; if(f.w>.002){
            float a=acos(clamp(dot(v,normalize(f.xyz-cameraPosition)),-1.,1.));
            c+=uFC[i]*f.w*(exp(-a*a*26.)*.085+exp(-a*a*4.5)*.026); } }
          gl_FragColor=vec4(c,1.); }`,
    })
  ));

  // stars (twinkle) and a little rising glitter
  function dots(count, place, o) {
    const pos = new Float32Array(count * 3), rnd = new Float32Array(count);
    for (let i = 0; i < count; i++) { pos.set(place(), i * 3); rnd[i] = rand(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aRand", new THREE.BufferAttribute(rnd, 1));
    const p = add(new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uPR, uSize: { value: o.size }, uRise: { value: o.rise || 0 }, uH: { value: o.h || 1 }, uColor: { value: new V3(...o.color) } },
      vertexShader: `attribute float aRand; uniform float uTime,uPR,uSize,uRise,uH; varying float vA;
        void main(){ vec3 p=position;
          if(uRise>0.){ p.y=mod(p.y+uTime*uRise*(.6+aRand*.8),uH); p.x+=sin(uTime*.5+aRand*30.)*.4; }
          vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
          gl_PointSize=uSize*uPR*(.5+aRand*aRand*1.3)*(30./-mv.z);
          float s=.5+.5*sin(uTime*(.6+aRand*2.4)+aRand*40.); vA=.25+.75*s*s; }`,
      fragmentShader: "uniform vec3 uColor; varying float vA; void main(){ float a=smoothstep(.5,0.,length(gl_PointCoord-.5)); gl_FragColor=vec4(uColor,a*a*vA); }",
    })));
    p.frustumCulled = false;
  }
  dots(small ? 150 : 340, () => [(rand() - 0.5) * 170, 9 + Math.pow(rand(), 0.8) * 50, -100], { size: 9, color: [0.9, 1.1, 1.6] });
  dots(small ? 14 : 36, () => [2 + rand() * 20, rand() * 15, -6 + rand() * 12], { size: 2.6, rise: 0.3, h: 15, color: [1.6, 1.1, 0.4] });

  /* ---------- distant hills (vertex displacement) and quay ---------- */
  const hills = add(new THREE.Mesh(
    new THREE.PlaneGeometry(260, 12, 220, 4),
    new THREE.ShaderMaterial({
      vertexShader: `varying float vY; void main(){ vec3 p=position; float x=p.x;
        p.y+=uv.y*(sin(x*.045)*1.9+sin(x*.11+1.7)*.9+sin(x*.27)*.35+3.); vY=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
      fragmentShader: "varying float vY; void main(){ gl_FragColor=vec4(mix(vec3(.010,.075,.40),vec3(.005,.040,.24),vY),1.); }",
    })
  ));
  hills.position.set(0, 0, -62);

  const land = add(new THREE.Mesh(new THREE.PlaneGeometry(260, 60), new THREE.MeshStandardMaterial({ color: 0x040c36, roughness: 0.95 })));
  land.rotation.x = -Math.PI / 2; land.position.set(0, 0.02, -32); land.receiveShadow = true;

  const quay = add(new THREE.Mesh(new THREE.BoxGeometry(260, 0.35, 0.5), new THREE.MeshBasicMaterial({ color: 0x020726 })));
  quay.position.set(0, 0.1, -1.95);

  add(new THREE.HemisphereLight(0x4a6cd8, 0x050c34, 0.7));
  const moon = add(new THREE.DirectionalLight(0x7a9cf0, 0.9));
  moon.position.set(10, 24, -34); moon.target.position.set(0, 0, -8); add(moon.target);
  moon.castShadow = !small; moon.shadow.mapSize.set(1024, 1024);
  Object.assign(moon.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 110 });
  moon.shadow.radius = 5; moon.shadow.bias = -0.0005;

  /* ---------- city: three layers with haze, roofs, antennas, edge light, live windows ---------- */
  function patch(mat, windows, edge) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime, uF, uFC, uMouse, uCalm });
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aSeed; attribute float aHaze; varying float vHaze,vWY; varying vec3 vWpos,vWN; varying vec2 vFace;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vWpos=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz; vWN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
          vHaze=aHaze; vFace=uv; vWY=position.y*length(instanceMatrix[1].xyz);`);
      if (windows) sh.vertexShader = sh.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>
          vec2 sc=vec2(max(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz)),length(instanceMatrix[1].xyz))*.3;
          vec2 off=vec2(floor(aSeed*8.)/8.,floor(fract(aSeed*17.)*8.)/8.)+floor(aSeed*91.);
          vMapUv=vMapUv*sc+off; vEmissiveMapUv=vEmissiveMapUv*sc+off;`);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>
          uniform float uTime; uniform vec4 uF[${NF}]; uniform vec3 uFC[${NF}]; uniform vec3 uMouse; uniform vec2 uCalm;
          varying float vHaze,vWY; varying vec3 vWpos,vWN; varying vec2 vFace;
          float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          ${windows ? `
          vec2 cell=floor(vEmissiveMapUv*8.); float w1=h21(cell), w2=h21(cell+7.7);
          float wave=.5+.5*sin(uTime*(.12+w1*.3)+w1*53.);
          float on=smoothstep(.70,.80,wave)*step(.3,w2);                                   // windows switch slowly
          on=max(on,smoothstep(5.,0.,length(vWpos.xy-uMouse.xy))*step(.25,w2));             // and wake up near the mouse
          on*=smoothstep(uCalm.x,uCalm.y,vWpos.x)*step(abs(vWN.y),.5);
          float ao=mix(.35,1.,smoothstep(0.,3.,vWY));                                        // occlusion at street level
          totalEmissiveRadiance*=on*ao*(.55+.45*w1); diffuseColor.rgb*=mix(.55,1.,ao);` : "totalEmissiveRadiance=vec3(0.);"}
          vec3 wash=vec3(0.);
          for(int i=0;i<${NF};i++){ vec4 f=uF[i]; if(f.w>.002){ vec3 L=f.xyz-vWpos; float d=length(L); L/=d;
            float lam=clamp(dot(vWN,L)*.5+.5,0.,1.); wash+=uFC[i]*f.w*lam*lam/(1.+d*d*.012); } }
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.03,.16,.60),vHaze*.8);
          totalEmissiveRadiance*=1.-vHaze*.65;
          totalEmissiveRadiance+=vec3(.006,.045,.24)*vHaze*.75+wash*.26;                   // blue air between the layers
          ${edge ? `float eg=smoothstep(.90,1.,abs(vFace.x*2.-1.))+smoothstep(.94,1.,vFace.y)*step(abs(vWN.y),.5);
          totalEmissiveRadiance+=eg*(vec3(.05,.15,.55)*.28*smoothstep(0.,4.,vWY)+wash*.55);` : ""}`);
    };
    mat.customProgramCacheKey = () => `ny-${windows}-${edge}`;
    return mat;
  }

  const facade = (lit) => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const x = c.getContext("2d"), r = mulberry(5);
    x.fillStyle = lit ? "#000" : "#0a1a5c"; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const w = r();
      x.fillStyle = !lit ? "#0d2270" : w < 0.72 ? "#ffcf7a" : w < 0.9 ? "#fff0d0" : "#bcd4ff";
      x.fillRect(i * 16 + 5, j * 16 + 4, 6, 8);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };

  const box = () => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; };
  function instanced(geo, mat, list) {
    const m = new THREE.InstancedMesh(geo, mat, list.length), d = new THREE.Object3D();
    const seed = new Float32Array(list.length), haze = new Float32Array(list.length);
    list.forEach((o, i) => { d.position.set(o.x, o.y || 0, o.z); d.scale.set(o.w, o.h, o.d); d.updateMatrix(); m.setMatrixAt(i, d.matrix); seed[i] = o.seed ?? rand(); haze[i] = o.haze; });
    geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 1));
    geo.setAttribute("aHaze", new THREE.InstancedBufferAttribute(haze, 1));
    m.frustumCulled = false;
    return add(m);
  }

  const blds = [], roofs = [], poles = [], beacons = [];
  const LAYERS = [
    { n: small ? 26 : 44, x0: -44, x1: 56, z0: -36, z1: -28, w: [3, 6], h: [3, 4], tall: 6.5, haze: 0.85 }, // far
    { n: small ? 26 : 42, x0: -34, x1: 44, z0: -18, z1: -12, w: [2.2, 4.2], h: [1.6, 2], tall: 4.6, haze: 0.38 }, // middle
    { n: small ? 16 : 26, x0: -28, x1: 34, z0: -8.5, z1: -6, w: [2, 3.6], h: [1, 1.4], tall: 1.6, haze: 0 }, // near
  ];
  LAYERS.forEach((L, li) => {
    for (let i = 0; i < L.n; i++) {
      const x = L.x0 + ((i + rand() * 0.8) / L.n) * (L.x1 - L.x0), z = L.z0 + rand() * (L.z1 - L.z0);
      const right = THREE.MathUtils.smoothstep(x, -4, 14); // the skyline grows towards the right, away from the text
      const w = L.w[0] + rand() * (L.w[1] - L.w[0]), d = 2 + rand() * 2, r = rand();
      const h = L.h[0] + rand() * L.h[1] + right * r * r * L.tall;
      blds.push({ x, z, w, h, d, haze: L.haze, seed: rand() });
      const kind = rand();
      if (kind < 0.35) roofs.push({ x: x + (rand() - 0.5) * w * 0.3, y: h, z, w: w * 0.45, h: 0.3 + rand() * 0.5, d: d * 0.5, haze: L.haze });
      else if (kind < 0.6) { // stepped top
        roofs.push({ x, y: h, z, w: w * 0.72, h: 0.7 + rand() * 0.6, d: d * 0.72, haze: L.haze });
        roofs.push({ x, y: h + 0.7, z, w: w * 0.4, h: 0.9 + rand() * 0.8, d: d * 0.4, haze: L.haze });
      }
      if (h > (li ? 4.5 : 9) && rand() < 0.6) {
        const ph = 1.2 + rand() * 1.8;
        poles.push({ x, y: h + (kind < 0.6 ? 1.2 : 0), z, w: 0.05 + li * 0.005, h: ph, d: 0.05, haze: L.haze });
        beacons.push(new V3(x, h + (kind < 0.6 ? 1.2 : 0) + ph, z));
      }
    }
  });
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.35, ...o });
  const skyline = [];
  const city = instanced(box(), patch(std({ map: facade(false), emissive: 0xffffff, emissiveMap: facade(true), emissiveIntensity: 1.15 }), true, true), blds);
  city.castShadow = !small; city.receiveShadow = !small;
  skyline.push(city, instanced(box(), patch(std({ color: 0x0a1a5c }), false, true), roofs));
  if (poles.length) skyline.push(instanced(box(), patch(std({ color: 0x0c1c60 }), false, false), poles));
  const beaconMat = glowMat(new THREE.Color(1.5, 0.5, 0.35), 0.7);
  if (beacons.length) skyline.push(pointsFrom(beacons, beaconMat));

  // lamps along the quay, only on the calm-free side
  const lamps = [];
  for (let x = 0; x <= 40; x += 1.6) lamps.push(new V3(x, 0.45, -2.4));
  pointsFrom(lamps, glowMat(new THREE.Color(1.15, 0.78, 0.36), 0.5));

  /* ---------- fractal trees with fairy lights on the quay ---------- */
  const treeMat = glowMat(new THREE.Color(1.25, 0.85, 0.4), 0.26);
  const barkMat = new THREE.MeshBasicMaterial({ color: 0x030824 });
  const q = new THREE.Quaternion(), up = new V3(0, 1, 0), mtx = new THREE.Matrix4();
  function fractalTree(seed, x, scale) {
    const segs = [], tips = [], tr = mulberry(seed);
    const grow = (a, dir, len, rad, depth) => {
      const b = a.clone().addScaledVector(dir, len);
      segs.push([a, b, rad]);
      if (depth <= 4) tips.push(b, a.clone().lerp(b, 0.5));
      if (depth === 0) return;
      for (let i = 0, n = depth > 4 ? 3 : 2; i < n; i++) {
        const axis = new V3(tr() - 0.5, tr() - 0.5, tr() - 0.5).cross(dir).normalize();
        const nd = dir.clone().applyAxisAngle(axis, 0.35 + tr() * 0.5); nd.y += 0.05; nd.normalize();
        grow(b, nd, len * (0.7 + tr() * 0.12), rad * 0.62, depth - 1);
      }
    };
    grow(new V3(0, 0, 0), new V3(0, 1, 0), 0.95, 0.09, 6);
    const tg = new THREE.CylinderGeometry(0.7, 1, 1, 5); tg.translate(0, 0.5, 0);
    const wood = new THREE.InstancedMesh(tg, barkMat, segs.length);
    segs.forEach(([a, b, r], i) => { const dv = b.clone().sub(a), l = dv.length(); mtx.compose(a, q.setFromUnitVectors(up, dv.normalize()), new V3(r, l, r)); wood.setMatrixAt(i, mtx); });
    const g = add(new THREE.Group());
    g.add(wood, new THREE.Points(new THREE.BufferGeometry().setFromPoints(tips.filter(() => tr() < 0.6)), treeMat));
    g.position.set(x, 0.03, -3.4); g.scale.setScalar(scale);
  }
  fractalTree(23, 10.5, 0.8); fractalTree(8, 16.8, 0.62);

  /* ---------- searchlights: rise from the city, sweep slowly ---------- */
  const beams = [[6.5, -11, 0.2, 0], [18, -20, -0.24, 2.4]].map(([x, z, lean, ph]) => {
    const H = 46, g = new THREE.CylinderGeometry(4.2, 0.12, H, 40, 1, true); g.translate(0, H / 2, 0); // narrow at the lamp, wide in the sky
    const m = add(new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime },
      vertexShader: `varying vec3 vN,vW; varying float vT; void main(){ vN=mat3(modelMatrix)*normal; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vT=position.y/${H}.; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform float uTime; varying vec3 vN,vW; varying float vT; ${NOISE}
        void main(){ float f=pow(abs(dot(normalize(vN),normalize(cameraPosition-vW))),2.2);
          float haze=.7+.6*nn(vW.xy*.35+vec2(uTime*.15,-uTime*.1));
          gl_FragColor=vec4(vec3(.45,.65,1.), f*pow(1.-vT,1.7)*.20*haze); }`,
    })));
    m.position.set(x, 1.5, z);
    return { m, lean, ph };
  });

  /* ---------- water: soft planar reflection, flow map, ripples, firework light ---------- */
  const water = new Reflector(new THREE.PlaneGeometry(260, 60), {
    clipBias: 0.003, textureWidth: small ? 384 : 768, textureHeight: small ? 384 : 768,
    shader: {
      name: "NYWater",
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 }, uF: { value: flashPos }, uFC: { value: flashCol }, uRip: { value: ripples } },
      vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
        void main(){ vUv=textureMatrix*vec4(position,1.); vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform vec3 color; uniform sampler2D tDiffuse; uniform float uTime; uniform vec4 uF[${NF}]; uniform vec3 uFC[${NF}]; uniform vec3 uRip[${NR}];
        varying vec4 vUv; varying vec3 vW; ${NOISE}
        vec2 grad(vec2 p){ float e=.2; float c=nn(p); return vec2(nn(p+vec2(e,0.))-c,nn(p+vec2(0.,e))-c)/e; }
        void main(){
          vec2 p=vW.xz; float near=smoothstep(-2.,14.,p.y);
          float a=nn(p*.1)*6.2831; vec2 fl=vec2(cos(a),sin(a))*.8;              // flow direction
          float t=uTime*.16, p0=fract(t), p1=fract(t+.5), w0=1.-abs(2.*p0-1.);  // two blended phases, no jumps
          vec2 b=p*vec2(.55,1.7)+vec2(0.,uTime*.12);
          vec2 d=mix(grad(b+fl*p1+7.3),grad(b+fl*p0),w0);
          float ring=0.;
          for(int i=0;i<${NR};i++){ vec3 r=uRip[i]; float age=uTime-r.z; if(age<2.6){
            vec2 q=p-r.xy; float l=length(q)+.001; float x=l-age*2.2;
            float k=sin(x*7.)*exp(-x*x*2.2)*exp(-age*1.5); ring+=k; d+=q/l*k*1.6; } }
          vec2 uv=vUv.xy/vUv.w+d*vec2(.0035,.007)*(.35+near);
          vec2 s=vec2(.0022,.011)*(.4+near);                                   // blur grows towards the viewer
          vec3 refl=texture2D(tDiffuse,uv).rgb*.24;
          refl+=(texture2D(tDiffuse,uv+s*vec2(0.,1.)).rgb+texture2D(tDiffuse,uv-s*vec2(0.,1.)).rgb)*.17;
          refl+=(texture2D(tDiffuse,uv+s*vec2(1.,2.)).rgb+texture2D(tDiffuse,uv+s*vec2(-1.,-2.)).rgb)*.12;
          refl+=(texture2D(tDiffuse,uv+s*vec2(-1.,3.2)).rgb+texture2D(tDiffuse,uv+s*vec2(1.,-3.2)).rgb)*.09;
          vec3 V=normalize(cameraPosition-vW);
          float fres=pow(1.-clamp(V.y,0.,1.),3.)*.55+.25;
          vec3 col=mix(vec3(.0015,.010,.065),min(refl,vec3(1.2)),fres);
          float shim=.55+.9*nn(p*vec2(1.2,4.)+vec2(0.,uTime*.5));
          for(int i=0;i<${NF};i++){ vec4 f=uF[i]; if(f.w>.002){ float dx=p.x-mix(f.x,cameraPosition.x,clamp((p.y+18.)/40.,0.,1.)*.75);
            col+=uFC[i]*f.w*(exp(-dx*dx*.045)*.055*shim+.006); } }             // path of light under each burst
          col+=vec3(.25,.45,1.)*max(ring,0.)*.10;
          col*=mix(.35,1.,smoothstep(-2.,2.5,p.y));                             // shadow under the quay
          gl_FragColor=vec4(col,1.); }`,
    },
  });
  water.rotation.x = -Math.PI / 2; water.position.set(0, 0, 28);
  add(water);
  const mirror = water.onBeforeRender; let flip = 0;
  water.onBeforeRender = (...a) => { if (flip++ % 2 === 0) mirror.apply(water, a); }; // refresh the reflection every other frame
  const wu = water.material.uniforms; // Reflector clones uniforms: point the arrays back at the live ones
  wu.uF.value = flashPos; wu.uFC.value = flashCol; wu.uRip.value = ripples;

  /* ---------- light mist drifting over the water ---------- */
  [[-1.6, 1.5, 0.16], [3.5, 1.0, 0.1]].forEach(([z, y, k], i) => {
    const m = add(new THREE.Mesh(new THREE.PlaneGeometry(120, 3.2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime, uF, uFC },
      vertexShader: "varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }",
      fragmentShader: `uniform float uTime; uniform vec4 uF[${NF}]; uniform vec3 uFC[${NF}]; varying vec2 vUv; varying vec3 vW; ${NOISE}
        void main(){ vec2 p=vec2(vW.x*.16+uTime*${i ? "-.05" : ".07"},vW.y*.7+${i}.3);
          float n=nn(p)*.6+nn(p*2.3+uTime*.04)*.4; float a=smoothstep(.3,.85,n)*sin(vUv.y*3.1416)*${k};
          vec3 c=vec3(.16,.32,.85); for(int i=0;i<${NF};i++){ c+=uFC[i]*uF[i].w*.10; }
          gl_FragColor=vec4(c,a); }`,
    })));
    m.position.set(0, y, z);
  });

  /* ---------- particle engine: every spark is simulated (gravity, drag, fade, twinkle) ---------- */
  const N = small ? 1500 : 4200;
  const F = () => new Float32Array(N);
  const P = { vx: F(), vy: F(), vz: F(), age: F(), life: F(), drag: F(), grav: F(), r: F(), g: F(), b: F(), hot: F(), size: F(), tw: F(), ph: F(), seek: F(), tx: F(), ty: F(), tz: F(), rel: F() };
  const aPos = new Float32Array(N * 3), aCol = new Float32Array(N * 3), aSA = F(), aAl = F();
  const pg = new THREE.BufferGeometry();
  const attr = (n, arr, k) => { const a = new THREE.BufferAttribute(arr, k); a.setUsage(THREE.DynamicDrawUsage); pg.setAttribute(n, a); return a; };
  const dyn = [attr("position", aPos, 3), attr("aColor", aCol, 3), attr("aSize", aSA, 1), attr("aAlpha", aAl, 1)];
  const sparks = add(new THREE.Points(pg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPR },
    vertexShader: `attribute vec3 aColor; attribute float aSize,aAlpha; uniform float uPR; varying vec3 vC; varying float vA;
      void main(){ vC=aColor; vA=aAlpha; vec4 mv=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=aSize*uPR*(30./max(-mv.z,1.)); }`,
    fragmentShader: "varying vec3 vC; varying float vA; void main(){ float a=smoothstep(.5,0.,length(gl_PointCoord-.5)); gl_FragColor=vec4(vC,a*a*vA); }",
  })));
  sparks.frustumCulled = false;

  // a glowing streak behind every flying spark (head bright, tail fading to nothing)
  const lPos = new Float32Array(N * 6), lCol = new Float32Array(N * 6);
  const lg = new THREE.BufferGeometry();
  [["position", lPos], ["color", lCol]].forEach(([n, arr]) => { const a = new THREE.BufferAttribute(arr, 3); a.setUsage(THREE.DynamicDrawUsage); lg.setAttribute(n, a); dyn.push(a); });
  add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))).frustumCulled = false;

  let head = 0, now = 0;
  function spawn(x, y, z, vx, vy, vz, o) {
    const i = head; head = (head + 1) % N;
    aPos[i * 3] = x; aPos[i * 3 + 1] = y; aPos[i * 3 + 2] = z;
    P.vx[i] = vx; P.vy[i] = vy; P.vz[i] = vz; P.age[i] = 0; P.life[i] = o.life; P.drag[i] = o.drag; P.grav[i] = o.grav;
    P.r[i] = o.c[0]; P.g[i] = o.c[1]; P.b[i] = o.c[2]; P.hot[i] = o.hot || 0; P.size[i] = o.size; P.tw[i] = o.tw || 0; P.ph[i] = rand() * 6.28;
    P.seek[i] = 0;
    return i;
  }

  const GOLD = [1.7, 1.08, 0.3], BLUE = [0.35, 0.8, 2.1], WHITE = [1.4, 1.5, 1.75], ROSE = [1.8, 0.62, 0.5];
  const COLORS = [GOLD, BLUE, WHITE, GOLD, ROSE, BLUE];
  const flashes = Array.from({ length: NF }, () => ({ t: -99, peak: 0, decay: 2 }));
  let fi = 0;
  function flash(x, y, z, c, peak, decay = 1.7) {
    const m = Math.max(...c);
    flashPos[fi].set(x, y, z, 0); flashCol[fi].set(...c.map((v) => Math.pow(v / m, 1.5))); // purer than the spark, so blue air does not turn it grey
    flashes[fi] = { t: now, peak, decay }; fi = (fi + 1) % NF;
  }

  function explode(x, y, z, c, kind, k = 1) {
    const q = small ? 0.5 : 1;
    if (kind === "ring") {
      const tilt = rand() * 0.9 + 0.3, n = Math.round(80 * q);
      for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, s = 8.5 * k; spawn(x, y, z, Math.cos(a) * s, Math.sin(a) * s * Math.cos(tilt), Math.sin(a) * s * Math.sin(tilt), { life: 1.7 + rand() * 0.4, drag: 1.5, grav: 1.3, c, hot: 1, size: 10 * k, tw: 10 }); }
    }
    const willow = kind === "willow", n = Math.round((kind === "ring" ? 60 : willow ? 150 : 190) * q * (k < 0.8 ? 0.5 : 1));
    for (let i = 0; i < n; i++) {
      const u = rand() * 2 - 1, a = rand() * 6.283, r = Math.sqrt(1 - u * u);
      const s = (willow ? 6.5 : 10) * k * (0.35 + 0.65 * Math.cbrt(rand())) * (kind === "ring" ? 0.5 : 1);
      const glitter = rand() < 0.35;
      spawn(x, y, z, Math.cos(a) * r * s, u * s + 0.8, Math.sin(a) * r * s, {
        life: (willow ? 2.8 : 1.7) + rand() * 1.1, drag: willow ? 1.1 : 1.65, grav: willow ? 1.9 : 1.9,
        c: glitter ? WHITE : c, hot: 1, size: (glitter ? 7 : 11) * (0.7 + rand() * 0.6) * Math.max(k, 0.7), tw: glitter ? 28 : 9,
      });
    }
    flash(x, y, z, c, 5.5 * Math.min(k, 1.2), willow ? 1.2 : 1.8);
  }

  const rockets = [];
  function rocket(x, y, z, c, onTop) {
    rockets.push({ x: x + (rand() - 0.5) * 2.5, y: 1, z, tx: x, ty: y, x0: 0, t: 0, dur: 0.55 + Math.max(y, 3) * 0.045, c, onTop, sx: 0 });
    rockets[rockets.length - 1].x0 = rockets[rockets.length - 1].x;
  }
  const KINDS = ["peony", "peony", "willow", "ring"];
  let ci = 0;
  const launchAt = (x, y, z, o = {}) => {
    const c = o.c || COLORS[ci++ % COLORS.length], kind = o.kind || KINDS[Math.floor(rand() * KINDS.length)];
    rocket(x, y, z, c, (rx, ry) => explode(rx, ry, z, kind === "willow" && !o.c ? GOLD : c, kind, o.k || 1));
  };

  /* ---------- the big moment: sparks form "2027", hold, then fall as glitter ---------- */
  const glyph = (() => {
    const c = document.createElement("canvas"); c.width = 320; c.height = 110;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.fillStyle = "#fff"; x.font = "900 118px Arial, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("2027", 160, 60);
    const d = x.getImageData(0, 0, 320, 110).data, pts = [], st = small ? 5 : 3;
    for (let j = 0; j < 110; j += st) for (let i = 0; i < 320; i += st) if (d[(j * 320 + i) * 4 + 3] > 128) pts.push([(i - 160 + (rand() - 0.5) * 2) / 320, (55 - j + (rand() - 0.5) * 2) / 320]);
    return pts;
  })();
  function bigMoment() {
    const portrait = camera.aspect < 0.9, H = -5; // in front of the skyline, so no tower ever hides a digit
    const c = ray(portrait ? 0 : 0.5, portrait ? -0.41 : 0.45, H), e = ray(portrait ? 0 : 0.5, portrait ? 0.2 : 0.95, H);
    const W = portrait ? (ray(0.64, 0, H).x - ray(0, 0, H).x) * 2 : (e.y - c.y) * 3.1;
    rocket(c.x, c.y, H, GOLD, (x, y) => {
      flash(x, y, H, GOLD, 4.5, 0.6);
      glyph.forEach(([gx2, gy2]) => {
        const a = rand() * 6.283, s = 4 + rand() * 9;
        const i = spawn(x, y, H, Math.cos(a) * s, Math.sin(a) * s, 0, { life: 99, drag: 0, grav: 0, c: rand() < 0.25 ? WHITE : GOLD, hot: 1, size: (small ? 3 : 4.6) * (0.8 + rand() * 0.5), tw: 7 });
        P.seek[i] = 1; P.tx[i] = c.x + gx2 * W; P.ty[i] = c.y + gy2 * W; P.tz[i] = H; P.rel[i] = now + 3.2 + rand() * 0.35;
      });
    });
  }

  /* ---------- schedule ---------- */
  let nextAuto = 0.8, nextBig = 3, quietUntil = 0;
  function schedule() {
    if (now >= nextBig) { bigMoment(); nextBig = now + 60 + rand() * 25; quietUntil = now + 4.6; }
    if (now >= nextAuto) {
      if (now >= quietUntil) {
        const p = ray((camera.aspect < 0.9 ? -0.7 : 0.05) + rand() * (camera.aspect < 0.9 ? 1.4 : 0.85), (camera.aspect < 0.9 ? -0.35 : 0.35) + rand() * 0.4, SKY_Z);
        launchAt(p.x, p.y, SKY_Z, { k: 0.8 + rand() * 0.35 });
      }
      nextAuto = now + 1.7 + rand() * 1.9;
    }
  }

  /* ---------- simulation step ---------- */
  function simulate(dt) {
    for (let j = rockets.length - 1; j >= 0; j--) {
      const r = rockets[j]; r.t += dt;
      const k = Math.min(r.t / r.dur, 1), e = 1 - (1 - k) * (1 - k);
      r.x = r.x0 + (r.tx - r.x0) * e; r.y = 1 + (r.ty - 1) * e;
      for (let i = 0; i < 3; i++) spawn(r.x, r.y - rand() * 0.3, r.z, (rand() - 0.5) * 0.7, -1 - rand() * 1.6, 0, { life: 0.35 + rand() * 0.5, drag: 1.5, grav: 1.5, c: GOLD, hot: 0.8, size: 6 + rand() * 4, tw: 30 });
      if (k >= 1) { rockets.splice(j, 1); r.onTop(r.tx, r.ty); }
    }
    for (let i = 0; i < N; i++) {
      if (P.life[i] <= 0) continue;
      const j = i * 3; let al;
      P.age[i] += dt;
      if (P.seek[i]) {
        const w = 5.2;
        P.vx[i] += ((P.tx[i] - aPos[j]) * w * w - 2 * w * P.vx[i]) * dt;
        P.vy[i] += ((P.ty[i] - aPos[j + 1]) * w * w - 2 * w * P.vy[i]) * dt;
        al = 1;
        if (now >= P.rel[i]) { P.seek[i] = 0; P.age[i] = 0; P.life[i] = 1.6 + rand() * 1.8; P.vx[i] = (rand() - 0.5) * 1.6; P.vy[i] = rand() * 0.8; P.grav[i] = 2.6; P.drag[i] = 0.7; P.tw[i] = 22; }
      } else {
        const d = Math.exp(-P.drag[i] * dt);
        P.vx[i] *= d; P.vy[i] = P.vy[i] * d - P.grav[i] * dt; P.vz[i] *= d;
        const k = P.age[i] / P.life[i];
        if (k >= 1) { P.life[i] = 0; aSA[i] = 0; aAl[i] = 0; lCol.fill(0, i * 6, i * 6 + 3); continue; }
        al = 1 - k * k;
      }
      aPos[j] += P.vx[i] * dt; aPos[j + 1] += P.vy[i] * dt; aPos[j + 2] += P.vz[i] * dt;
      if (P.tw[i]) al *= 0.55 + 0.45 * Math.sin(now * P.tw[i] + P.ph[i]);
      const h = P.hot[i] * Math.max(0, 1 - P.age[i] * 2.4); // white-hot at birth, cooling to its colour
      aCol[j] = P.r[i] + (2 - P.r[i]) * h; aCol[j + 1] = P.g[i] + (1.9 - P.g[i]) * h; aCol[j + 2] = P.b[i] + (1.7 - P.b[i]) * h;
      aAl[i] = al; aSA[i] = P.size[i];
      const v = P.seek[i] ? 0 : al * 0.85, l = i * 6, s = 0.13;
      for (let c = 0; c < 3; c++) { lPos[l + c] = aPos[j + c]; lCol[l + c] = aCol[j + c] * v; }
      lPos[l + 3] = aPos[j] - P.vx[i] * s; lPos[l + 4] = aPos[j + 1] - P.vy[i] * s; lPos[l + 5] = aPos[j + 2] - P.vz[i] * s;
    }
    for (let i = 0; i < NF; i++) { const f = flashes[i], a = now - f.t; flashPos[i].w = a > 6 ? 0 : f.peak * Math.min(a * 18, 1) * Math.exp(-a * f.decay); }
  }

  /* ---------- camera, pointer ---------- */
  const tmp = new V3();
  let nx = 0, ny = 0, lx = 0, ly = 0, mouseOn = false, ri = 0, lastRip = 0, lastHover = -9;
  const dirTo = (x, y) => tmp.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
  function ray(x, y, z) { const d = dirTo(x, y), k = (z - camera.position.z) / d.z; return { x: camera.position.x + d.x * k, y: camera.position.y + d.y * k }; }
  function onWater(x, y) {
    const d = dirTo(x, y); if (d.y >= -0.001) return null;
    const k = -camera.position.y / d.y, z = camera.position.z + d.z * k;
    return z > -1.8 ? { x: camera.position.x + d.x * k, z } : null;
  }
  const ndc = (cx, cy) => { const r = el.getBoundingClientRect(); return [((cx - r.left) / r.width) * 2 - 1, 1 - ((cy - r.top) / r.height) * 2]; };
  const ripple = (w) => { ripples[ri].set(w.x, w.z, now); ri = (ri + 1) % NR; lastRip = now; };

  let quality = 1; // drops automatically on slow machines
  function layout() {
    const w = el.clientWidth || 1, h = el.clientHeight || 1, a = w / h;
    const pr = Math.min(window.devicePixelRatio || 1, small ? 1.25 : 1.5) * quality;
    renderer.setPixelRatio(pr); composer.setPixelRatio(pr); uPR.value = pr;
    renderer.setSize(w, h, false); composer.setSize(w, h);
    bloom.setSize(w * pr * 0.5, h * pr * 0.5); // bloom is blurry anyway: half resolution
    camera.aspect = a;
    if (a < 0.9) { look.set(9, 14.5, -10); camera.fov = 60; uCalm.value.set(-99, -98); }
    else if (a < 1.4) { look.set(4, 6, -10); camera.fov = 42; uCalm.value.set(-3, 5); }
    else { look.set(2.5, 5.6, -10); camera.fov = 40; uCalm.value.set(-2, 6); }
    skyline.forEach((m) => { m.scale.y = a < 0.9 ? 0.7 : 1; }); // phones: lower roofs, more sky under the buttons
    camera.updateProjectionMatrix(); aim();
  }
  function aim() {
    camera.position.set(lx * 1.5, 2.6 + ly * 0.5, 22);
    camera.lookAt(look); camera.updateMatrixWorld();
  }

  function step(dt) {
    now += dt; uTime.value = now; wu.uTime.value = now;
    lx += (nx - lx) * 0.05; ly += (ny - ly) * 0.05;
    aim();
    if (mouseOn) { const m = ray(nx, ny, -10); uMouse.value.x += (m.x - uMouse.value.x) * 0.12; uMouse.value.y += (m.y - uMouse.value.y) * 0.12; }
    schedule(); simulate(dt);
    beams.forEach(({ m, lean, ph }) => { m.rotation.z = lean + Math.sin(now * 0.2 + ph) * 0.3; m.rotation.x = Math.sin(now * 0.13 + ph) * 0.1; });
    beaconMat.opacity = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(now * 1.6), 3);
    treeMat.opacity = 0.75 + 0.25 * Math.sin(now * 1.3);
  }
  const render = () => { dyn.forEach((a) => { a.needsUpdate = true; }); composer.render(); };
  layout();

  /* ---------- loop / lifecycle ---------- */
  let raf = 0, visible = true, running = false, last = 0, fn = 0, ft = 0;
  const frame = (ms) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((ms - last) / 1000, 0.05); last = ms;
    if (dt > 0) step(dt);
    render();
    // adaptive quality: average the frame time and lower the resolution a notch when it is too slow
    if (++fn > 20) ft += dt;
    if (fn === 80) {
      if (ft / 60 > 1 / 48 && quality > 0.6) { quality -= 0.15; layout(); }
      fn = 0; ft = 0;
    }
  };
  const start = () => { if (!running && visible && !reduced && !document.hidden) { running = true; last = performance.now(); fn = 0; ft = 0; raf = requestAnimationFrame(frame); } };
  const stop = () => { running = false; cancelAnimationFrame(raf); };
  if (reduced) { // a finished still: "2027" held in the sky with a burst beside it
    nextBig = 0; nextAuto = 99;
    for (let i = 0; i < 96; i++) {
      if (i === 60) { const p = ray(0.12, 0.42, SKY_Z); launchAt(p.x, p.y, SKY_Z, { c: BLUE, kind: "peony", k: 0.9 }); }
      step(1 / 30);
    }
    render();
  } else start();

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else stop(); });
  io.observe(el);
  const ro = new ResizeObserver(() => { layout(); if (!running) render(); });
  ro.observe(el);
  const onVis = () => (document.hidden ? stop() : start());
  document.addEventListener("visibilitychange", onVis);

  return {
    pointer(cx, cy, type) {
      if (reduced || type === "touch") return;
      [nx, ny] = ndc(cx, cy);
      if (!mouseOn) { const m = ray(nx, ny, -10); uMouse.value.set(m.x, m.y, 0); mouseOn = true; }
      const w = onWater(nx, ny);
      if (w && now - lastRip > 0.16) ripple(w);
    },
    leave() { nx = 0; ny = 0; mouseOn = false; uMouse.value.set(-999, -999, 0); },
    launch(cx, cy) {
      if (reduced) return;
      const [x, y] = ndc(cx, cy), w = onWater(x, y);
      if (w) { ripple(w); return; }
      const p = ray(x, y, SKY_Z); launchAt(p.x, Math.max(p.y, 3), SKY_Z);
    },
    behindCity() {
      if (reduced || now - lastHover < 1.6) return;
      lastHover = now;
      const p = ray(camera.aspect < 0.9 ? 0.2 : 0.1 + rand() * 0.3, camera.aspect < 0.9 ? -0.25 : 0.2, -24);
      launchAt(p.x, p.y, -24, { c: GOLD, kind: "peony", k: 0.6 });
    },
    dispose() {
      stop(); io.disconnect(); ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      scene.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) { Object.values(o.material).forEach((v) => v?.isTexture && v.dispose()); o.material.dispose(); }
        if (o.isInstancedMesh) o.dispose();
      });
      water.dispose(); composer.passes.forEach((p) => p.dispose?.()); composer.dispose(); target.dispose();
      renderer.dispose(); renderer.forceContextLoss(); cv.remove();
    },
  };
}

export default function NewYearScene({ onReady, onFail }) {
  const host = useRef(null);
  useEffect(() => {
    let dead = false, api = null;
    boot(host.current, () => dead)
      .then((a) => { if (dead) { a?.dispose(); return; } if (a) { api = a; onReady?.(a); } })
      .catch((e) => { console.warn("3D scene unavailable, showing the static background", e); onFail?.(); });
    return () => { dead = true; api?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={host} className="absolute inset-0" aria-hidden="true" />;
}
