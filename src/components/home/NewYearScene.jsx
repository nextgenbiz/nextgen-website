"use client";

import { useEffect, useRef } from "react";

/**
 * Real-time 3D New Year night scene (WebGL via three.js, loaded on demand).
 *
 * A calm lakeside city at night: fireworks burst over the skyline and reflect in the water.
 * Techniques used (all procedural, no image/model files):
 *  - Procedural modeling + texture:  the skyline, window textures, fractal trees and the sky are generated in code
 *  - Instancing:                     ~100 buildings, tree branches and lanterns are single draw calls
 *  - PBR materials:                  MeshStandardMaterial buildings with roughness/metalness
 *  - Shadow mapping + soft shadows:  moonlight casts building shadows onto the quay
 *  - Planar reflection + flow map:   the water mirrors the city; a two-phase procedural flow map bends the reflection
 *  - Water shadow:                   a dark falloff where the shore meets the water
 *  - Emissive lighting + bloom:      lit windows, lanterns and fireworks glow (UnrealBloom)
 *  - Particle systems:               GPU fireworks, rising glitter, twinkling stars
 *  - Displacement mapping:           distant hills displaced in the vertex shader
 *  - Alpha masking:                  soft round masks on every particle and light bulb
 *  - Ambient occlusion:              height-based occlusion on the buildings (cheap, no extra pass)
 *  - Volumetric lighting:            two stage-light beams as view-dependent additive cones
 */

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

  /* ---------- renderer / composer ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.25 : 1.75));
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const cv = renderer.domElement;
  cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  el.appendChild(cv);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 400);
  const look = new THREE.Vector3();

  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 0 : 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), small ? 0.35 : 0.45, 0.4, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---------- shared helpers ---------- */
  const glowCv = document.createElement("canvas");
  glowCv.width = glowCv.height = 64;
  const gx = glowCv.getContext("2d");
  const gr = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  gx.fillStyle = gr; gx.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(glowCv); // alpha mask for every light bulb

  const uTime = { value: 0 };

  /* ---------- sky + stars ---------- */
  scene.add(new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: "varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `varying vec3 vP; void main(){
        float h=clamp(vP.y,0.,1.);
        vec3 hor=vec3(.012,.10,.58), mid=vec3(.006,.045,.30), top=vec3(.002,.012,.09);
        vec3 c=mix(hor,mid,smoothstep(0.,.3,h)); c=mix(c,top,smoothstep(.2,.9,h));
        float g=exp(-pow(h*6.,2.))*(.4+.6*smoothstep(-.4,.7,vP.x));
        c+=vec3(.9,.55,.12)*g*.16;
        gl_FragColor=vec4(c,1.); }`,
    })
  ));

  function dots(count, place, o) {
    const pos = new Float32Array(count * 3), rnd = new Float32Array(count);
    for (let i = 0; i < count; i++) { const p = place(i); pos.set(p, i * 3); rnd[i] = rand(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aRand", new THREE.BufferAttribute(rnd, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uPR: { value: renderer.getPixelRatio() }, uSize: { value: o.size }, uRise: { value: o.rise || 0 }, uMinY: { value: o.minY || 0 }, uH: { value: o.h || 1 }, uColor: { value: new THREE.Color(...o.color) } },
      vertexShader: `attribute float aRand; uniform float uTime,uPR,uSize,uRise,uMinY,uH; varying float vA;
        void main(){ vec3 p=position;
          if(uRise>0.){ p.y=uMinY+mod(p.y-uMinY+uTime*uRise*(.6+aRand*.8),uH); p.x+=sin(uTime*.5+aRand*30.)*.4; }
          vec4 mv=viewMatrix*modelMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
          gl_PointSize=uSize*uPR*(.6+aRand*.8)*(30./-mv.z);
          vA=.3+.7*(.5+.5*sin(uTime*(1.2+aRand*2.5)+aRand*40.)); }`,
      fragmentShader: "uniform vec3 uColor; varying float vA; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,0.,d); a*=a; gl_FragColor=vec4(uColor,a*vA); }",
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    scene.add(pts);
    return pts;
  }
  dots(small ? 140 : 260, () => [(rand() - 0.5) * 140, 8 + rand() * 46, -100], { size: 5, color: [1.1, 1.3, 1.9] });
  dots(small ? 40 : 90, () => [-8 + rand() * 26, rand() * 16, -8 + rand() * 14], { size: 3.2, rise: 0.35, minY: 0, h: 16, color: [1.9, 1.3, 0.45] });

  /* ---------- distant hills: displacement mapping in the vertex shader ---------- */
  const hills = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 16, 220, 8),
    new THREE.ShaderMaterial({
      uniforms: {},
      vertexShader: `varying float vY;
        float h(float x){ return sin(x*.045)*1.9+sin(x*.11+1.7)*.9+sin(x*.27)*.35; }
        void main(){ vec3 p=position; float up=uv.y; p.y+=up*(h(p.x)+4.5); vY=up; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
      fragmentShader: "varying float vY; void main(){ vec3 c=mix(vec3(.004,.03,.20),vec3(.008,.075,.40),1.-vY*.6); gl_FragColor=vec4(c,1.); }",
    })
  );
  hills.position.set(0, 0, -62);
  scene.add(hills);

  /* ---------- ground (quay) + water ---------- */
  const land = new THREE.Mesh(new THREE.PlaneGeometry(200, 40), new THREE.MeshStandardMaterial({ color: 0x050f45, roughness: 0.95 }));
  land.rotation.x = -Math.PI / 2; land.position.set(0, 0.02, -22);
  land.receiveShadow = true;
  scene.add(land);

  const waterShader = {
    name: "NYWater",
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime },
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec2 vP; varying vec3 vW;
      void main(){ vUv=textureMatrix*vec4(position,1.); vP=position.xy; vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 color; uniform sampler2D tDiffuse; uniform float uTime; varying vec4 vUv; varying vec2 vP; varying vec3 vW;
      float hh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float nn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }
      vec2 flowDir(vec2 p){ float a=nn(p*.12)*6.2831; return vec2(cos(a),sin(a)); }
      vec2 ripple(vec2 p){ float e=.07; float c=nn(p); return vec2(nn(p+vec2(e,0.))-c,nn(p+vec2(0.,e))-c)/e; }
      void main(){
        float t=uTime*.3; float p0=fract(t), p1=fract(t+.5); float w0=1.-abs(2.*p0-1.);
        vec2 f=flowDir(vP)*1.2; vec2 base=vP*vec2(1.5,4.2);
        vec2 d=mix(ripple(base+f*p1*2.+7.3), ripple(base+f*p0*2.), w0);
        vec4 uv=vUv; uv.xy+=d*vec2(.0055,.004)*uv.w;
        vec3 refl=texture2DProj(tDiffuse,uv).rgb;
        vec3 V=normalize(cameraPosition-vW);
        float fres=pow(1.-clamp(V.y,0.,1.),2.5)*.55+.32;
        vec3 col=mix(vec3(.002,.012,.07),refl,fres);
        float dist=length(vW.xz-cameraPosition.xz);
        col*=1.-smoothstep(8.,50.,dist)*.3;
        float shore=smoothstep(0.,7.,vW.z+2.);              // water shadow: dark band under the quay
        col*=mix(.35,1.,shore);
        gl_FragColor=vec4(col,1.); }`,
  };
  const water = new Reflector(new THREE.PlaneGeometry(220, 60), {
    shader: waterShader, color: 0x1030a0, clipBias: 0.003,
    textureWidth: small ? 512 : 1024, textureHeight: small ? 512 : 1024,
  });
  water.rotation.x = -Math.PI / 2; water.position.set(0, 0, 28);
  scene.add(water);

  /* ---------- lights ---------- */
  scene.add(new THREE.HemisphereLight(0x4a6cd8, 0x050c34, 0.55));
  const moon = new THREE.DirectionalLight(0x7a9cf0, 0.9);
  moon.position.set(10, 24, -34); moon.target.position.set(0, 0, -8);
  moon.castShadow = !small;
  moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 110 });
  moon.shadow.radius = 5; moon.shadow.bias = -0.0005;
  scene.add(moon, moon.target);
  const flash = new THREE.PointLight(0xffd070, 0, 60, 2);
  flash.position.set(6, 10, 4);
  scene.add(flash);

  /* ---------- skyline: instanced, procedural, PBR ---------- */
  function facade() {
    const mk = (lit) => {
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const x = c.getContext("2d");
      x.fillStyle = lit ? "#000" : "#0b1d68"; x.fillRect(0, 0, 128, 128);
      const r = mulberry(5);
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        const on = r() < 0.2, warm = r();
        if (lit) { if (on) { x.fillStyle = warm < 0.7 ? "#ffd98a" : warm < 0.9 ? "#ffffff" : "#bcd4ff"; x.fillRect(i * 16 + 4, j * 16 + 4, 8, 9); } }
        else { x.fillStyle = "#12308f"; x.fillRect(i * 16 + 4, j * 16 + 4, 8, 9); }
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return t;
    };
    return { map: mk(false), emissiveMap: mk(true) };
  }
  const tex = facade();
  const bMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex.map, roughness: 0.5, metalness: 0.4, emissive: 0xffffff, emissiveMap: tex.emissiveMap, emissiveIntensity: 1.25 });
  bMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aSeed;\nvarying float vWY;")
      .replace("#include <uv_vertex>", `#include <uv_vertex>
        vec2 sc=vec2(max(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz)),length(instanceMatrix[1].xyz))*.25;
        vec2 off=vec2(floor(aSeed*8.)/8.,floor(fract(aSeed*17.)*8.)/8.);
        vMapUv=vMapUv*sc+off; vEmissiveMapUv=vEmissiveMapUv*sc+off;
        vWY=position.y*length(instanceMatrix[1].xyz);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vWY;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        float ao=mix(.3,1.,smoothstep(0.,3.,vWY)); totalEmissiveRadiance*=ao; diffuseColor.rgb*=mix(.6,1.,ao);`);
  };
  const NB = small ? 60 : 110;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
  const seeds = new Float32Array(NB);
  const city = new THREE.InstancedMesh(boxGeo, bMat, NB);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < NB; i++) {
    const x = -36 + (i / NB) * 76 + (rand() - 0.5) * 1.5, z = -15 + rand() * 9;
    const right = THREE.MathUtils.smoothstep(x, -6, 9);
    const w = 2 + rand() * 2.3, d = 2 + rand() * 2.2;
    const hgt = 1.8 + rand() * 2 + right * rand() * 4.2 + (z < -11 ? 1 : 0);
    dummy.position.set(x, 0, z); dummy.scale.set(w, hgt, d); dummy.updateMatrix();
    city.setMatrixAt(i, dummy.matrix); seeds[i] = rand();
  }
  boxGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
  city.castShadow = !small; city.receiveShadow = true;
  scene.add(city);

  /* ---------- fractal trees with fairy lights ---------- */
  function fractalTree(seed, x, z, scale) {
    const r = mulberry(seed), segs = [], tips = [];
    const grow = (a, dir, len, rad, depth) => {
      const b = a.clone().addScaledVector(dir, len);
      segs.push([a, b, rad]);
      if (depth === 0) { tips.push(b); return; }
      if (depth <= 3) tips.push(b);
      const n = depth > 2 ? 2 : r() < 0.5 ? 2 : 3;
      for (let i = 0; i < n; i++) {
        const axis = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).cross(dir).normalize();
        const nd = dir.clone().applyAxisAngle(axis, 0.35 + r() * 0.35); nd.y += 0.18; nd.normalize();
        grow(b, nd, len * 0.74, rad * 0.68, depth - 1);
      }
    };
    grow(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), 1.7, 0.13, 6);
    const g = new THREE.CylinderGeometry(0.7, 1, 1, 5); g.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x040c30, roughness: 1 }), segs.length);
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4();
    segs.forEach(([a, b, rad], i) => {
      const dv = b.clone().sub(a), len = dv.length();
      q.setFromUnitVectors(up, dv.normalize());
      m.compose(a, q, new THREE.Vector3(rad, len, rad)); im.setMatrixAt(i, m);
    });
    im.castShadow = !small;
    const lights = new THREE.Points(new THREE.BufferGeometry().setFromPoints(tips), new THREE.PointsMaterial({
      map: glowTex, size: 0.4, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1, 0.8, 0.4).multiplyScalar(1.3),
    }));
    lights.frustumCulled = false;
    const grp = new THREE.Group(); grp.add(im, lights);
    grp.position.set(x, 0.03, z); grp.scale.setScalar(scale);
    scene.add(grp);
    return lights.material;
  }
  const treeMats = [fractalTree(11, -18, -3.4, 1.15), fractalTree(23, 13.5, -3.6, 1)];

  // string lights along the shore (they draw golden dotted lines in the water)
  const shore = [];
  for (let x = -40; x <= 40; x += 1.3) shore.push(new THREE.Vector3(x, 0.4 + Math.sin(x * 0.8) * 0.05, -2.3));
  const shoreMat = new THREE.PointsMaterial({ map: glowTex, size: 0.5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1, 0.78, 0.38).multiplyScalar(1.2) });
  const shorePts = new THREE.Points(new THREE.BufferGeometry().setFromPoints(shore), shoreMat);
  shorePts.frustumCulled = false; scene.add(shorePts);

  /* ---------- lanterns (instanced, emissive) ---------- */
  const NL = small ? 4 : 7;
  const lan = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 12, 10), new THREE.MeshStandardMaterial({ color: 0x4a2a05, emissive: 0xffb340, emissiveIntensity: 2.4, roughness: 0.6 }), NL);
  const lp = Array.from({ length: NL }, () => ({ x: 1 + rand() * 13, y: rand() * 14, z: -11 + rand() * 7, s: 0.26 + rand() * 0.14, v: 0.3 + rand() * 0.25, ph: rand() * 6 }));
  scene.add(lan);

  /* ---------- volumetric light beams ---------- */
  const beams = [];
  [[3, -13], [12, -13]].forEach(([x, z], i) => {
    const g = new THREE.ConeGeometry(3.4, 30, 40, 1, true); g.translate(0, -15, 0);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime, uC: { value: new THREE.Color(i ? 0.5 : 0.55, i ? 0.7 : 0.7, 1) } },
      vertexShader: `varying vec3 vN, vW; varying float vT; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vT=clamp(-position.y/30.,0.,1.); gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform vec3 uC; uniform float uTime; varying vec3 vN, vW; varying float vT;
        void main(){ float f=abs(dot(normalize(vN),normalize(cameraPosition-vW))); f=pow(f,1.6);
          float dust=.85+.15*sin(vW.y*1.7+uTime*.6+vW.x);
          gl_FragColor=vec4(uC*.5, f*(1.-vT)*.42*dust); }`,
    }));
    m.position.set(x, 17, z); m.rotation.z = i ? 0.22 : -0.12; m.userData.r = m.rotation.z; m.userData.i = i;
    scene.add(m); beams.push(m);
  });

  /* ---------- fireworks: GPU particle system ---------- */
  const NBURST = 5, PER = small ? 150 : 260, COUNT = NBURST * PER;
  const dir = new Float32Array(COUNT * 3), rr = new Float32Array(COUNT * 2), bi = new Float32Array(COUNT);
  for (let b = 0; b < NBURST; b++) for (let j = 0; j < PER; j++) {
    const i = b * PER + j; let x, y, z, l;
    do { x = rand() * 2 - 1; y = rand() * 2 - 1; z = rand() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 0.05);
    l = Math.sqrt(l); dir.set([x / l, y / l, z / l], i * 3); rr[i * 2] = rand(); rr[i * 2 + 1] = rand(); bi[i] = b;
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
  fg.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  fg.setAttribute("aRand", new THREE.BufferAttribute(rr, 2));
  fg.setAttribute("aBurst", new THREE.BufferAttribute(bi, 1));
  const uB = Array.from({ length: NBURST }, () => new THREE.Vector4(0, 0, 0, -99));
  const PALETTE = [[1.7, 1.2, 0.35], [0.8, 1.2, 2.0], [1.8, 1.8, 1.9], [1.7, 1.2, 0.35], [1.0, 1.4, 2.0]];
  const uC = PALETTE.map((c) => new THREE.Vector3(...c));
  const fw = new THREE.Points(fg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    defines: { NB: NBURST },
    uniforms: { uTime, uB: { value: uB }, uC: { value: uC }, uPR: { value: renderer.getPixelRatio() } },
    vertexShader: `attribute vec3 aDir; attribute vec2 aRand; attribute float aBurst;
      uniform float uTime,uPR; uniform vec4 uB[NB]; uniform vec3 uC[NB]; varying vec3 vCol; varying float vA;
      void main(){ int id=int(aBurst+.5); vec4 b=uB[id]; float age=uTime-b.w;
        if(age<0.||age>3.2){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; vA=0.; vCol=vec3(0.); return; }
        float sp=9.*(.55+.45*aRand.x); float k=1.8; float dist=sp*(1.-exp(-k*age))/k;
        vec3 p=b.xyz+aDir*dist; p.y-=.5*1.3*age*age;
        float life=age/3.2; vA=pow(1.-life,1.5)*(.7+.3*sin(age*26.+aRand.y*60.));
        vCol=uC[id]*(1.5+exp(-age*8.)*1.4);
        vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
        gl_PointSize=uPR*(5.2+3.0*aRand.x)*(30./-mv.z)*(1.-life*.55); }`,
    fragmentShader: "varying vec3 vCol; varying float vA; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,0.,d); gl_FragColor=vec4(vCol,a*a*vA); }",
  }));
  fw.frustumCulled = false; scene.add(fw);

  let nextBurst = 0.6, burstIdx = 0, lastStart = -99, lastCol = new THREE.Color(1, 0.8, 0.4);
  function fire(t) {
    const b = uB[burstIdx];
    b.set(1.5 + rand() * 12, 9 + rand() * 5 + (aspect < 0.9 ? 3 : 0), -17 + rand() * 4, t);
    const c = PALETTE[burstIdx]; lastCol.setRGB(Math.min(c[0], 1), Math.min(c[1], 1), Math.min(c[2], 1));
    flash.color.copy(lastCol); flash.position.set(b.x, b.y - 2, 4); lastStart = t;
    burstIdx = (burstIdx + 1) % NBURST;
  }

  /* ---------- layout ---------- */
  let aspect = 1.8, px = 0, py = 0, lx = 0, ly = 0;
  function layout() {
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    aspect = w / h;
    renderer.setSize(w, h, false); composer.setSize(w, h);
    camera.aspect = aspect;
    if (aspect < 0.9) { look.set(4.5, 11, -10); camera.fov = 44; }
    else if (aspect < 1.4) { look.set(3, 7, -10); camera.fov = 42; }
    else { look.set(2.5, 4.6, -10); camera.fov = 40; }
    camera.updateProjectionMatrix();
  }
  layout();

  /* ---------- per-frame update ---------- */
  const lm = new THREE.Object3D();
  function update(t) {
    uTime.value = t;
    if (t >= nextBurst) { fire(t); nextBurst = t + 1.7 + rand() * 1.3; }
    flash.intensity = 1100 * Math.exp(-(t - lastStart) * 3.2);
    beams.forEach((m) => { m.rotation.z = m.userData.r + Math.sin(t * 0.22 + m.userData.i * 2) * 0.07; });
    lp.forEach((p, i) => {
      const y = (p.y + t * p.v) % 15;
      lm.position.set(p.x + Math.sin(t * 0.4 + p.ph) * 0.5, y + 0.6, p.z); lm.scale.set(p.s, p.s * 1.35, p.s); lm.updateMatrix();
      lan.setMatrixAt(i, lm.matrix);
    });
    lan.instanceMatrix.needsUpdate = true;
    const tw = 0.8 + 0.2 * Math.sin(t * 2.6);
    treeMats.forEach((m, i) => { m.opacity = tw - i * 0.05; });
    shoreMat.opacity = 0.85 + 0.15 * Math.sin(t * 1.7);
    lx += (px - lx) * 0.05; ly += (py - ly) * 0.05;
    camera.position.set(lx * 1.1, 2.4 + ly * 0.35, 22);
    camera.lookAt(look);
  }

  /* ---------- loop / lifecycle ---------- */
  let raf = 0, visible = true, running = false, t0 = performance.now();
  const frame = () => {
    raf = requestAnimationFrame(frame);
    update((performance.now() - t0) / 1000);
    composer.render();
  };
  const start = () => { if (!running && visible && !reduced && !document.hidden) { running = true; raf = requestAnimationFrame(frame); } };
  const stop = () => { running = false; cancelAnimationFrame(raf); };
  if (reduced) {
    // one calm still frame with a couple of bursts mid-flight
    const up = aspect < 0.9 ? 3 : 0;
    uB[0].set(5, 11 + up, -16, 5.6); uB[1].set(11, 12.5 + up, -17, 6.3);
    uB[2].set(8, 10 + up, -15, 6.9); burstIdx = 3; nextBurst = 99;
    update(7.2); composer.render();
  } else start();

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : stop(); });
  io.observe(el);
  const onVis = () => (document.hidden ? stop() : start());
  const ro = new ResizeObserver(() => { layout(); if (reduced) composer.render(); });
  ro.observe(el);
  const onMove = (e) => {
    if (e.pointerType === "touch" || reduced) return;
    px = (e.clientX / window.innerWidth - 0.5) * 2; py = -(e.clientY / window.innerHeight - 0.5) * 2;
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pointermove", onMove, { passive: true });

  return {
    dispose() {
      stop(); io.disconnect(); ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        ms.forEach((m) => { Object.values(m).forEach((v) => v && v.isTexture && v.dispose()); m.dispose?.(); });
      });
      water.getRenderTarget?.().dispose?.();
      composer.dispose(); target.dispose(); renderer.dispose(); renderer.forceContextLoss();
      cv.remove();
    },
  };
}

export default function NewYearScene({ onReady, onFail }) {
  const host = useRef(null);
  useEffect(() => {
    let dead = false, api = null;
    boot(host.current, () => dead)
      .then((a) => { if (dead) { a?.dispose(); return; } if (a) { api = a; onReady?.(); } })
      .catch((e) => { console.warn("3D scene unavailable, using the 2D fallback", e); onFail?.(); });
    return () => { dead = true; api?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={host} className="absolute inset-0 z-[1]" aria-hidden="true" />;
}
