"use client";

import { useEffect, useRef } from "react";

/**
 * Real-time "first light of 2027" scene (three.js, loaded on demand, home page only).
 *
 * A dusk-to-dawn sky with lit clouds, a city with drawn facades (brick, glass, concrete, balconies), shops and
 * people on a stone promenade, reflecting water, searchlights and a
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
  const [THREE, { EffectComposer }, { RenderPass }, { UnrealBloomPass }, { ShaderPass }, { Reflector }] = await Promise.all([
    import("three"),
    import("three/examples/jsm/postprocessing/EffectComposer.js"),
    import("three/examples/jsm/postprocessing/RenderPass.js"),
    import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
    import("three/examples/jsm/postprocessing/ShaderPass.js"),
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
  const grade = new ShaderPass({ // sRGB output, a gentle grade and fine film grain (also hides banding in the sky)
    uniforms: { tDiffuse: { value: null }, uT: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uT; varying vec2 vUv;
      void main(){ vec3 c=max(texture2D(tDiffuse,vUv).rgb,0.); c=c/(1.+max(c-.75,0.)*.6);
        c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
        float g=fract(sin(dot(gl_FragCoord.xy+uT,vec2(12.9898,78.233)))*43758.5453)-.5;
        gl_FragColor=vec4(c+g*.024,1.); }`,
  });
  composer.addPass(grade);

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

  /* ---------- sky: first light, clouds painted once into a texture, light from every firework ---------- */
  const cloudRT = new THREE.WebGLRenderTarget(1024, 1024, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping });
  {
    const s = new THREE.Scene(), m = new THREE.ShaderMaterial({
      vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
      fragmentShader: `varying vec2 vUv; ${NOISE}
        float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<7;i++){ s+=a*nn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
        float dens(vec2 p){ vec2 w=vec2(fbm(p+1.7),fbm(p+9.2)); return smoothstep(.40,.70,fbm(p*vec2(1.,1.25)+w*1.3)); }
        void main(){ vec2 p=vUv*7.; float d=dens(p); float l=clamp(d-dens(p+vec2(.05,-.22))+.45,0.,1.); gl_FragColor=vec4(d,l,fbm(p*4.),1.); }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); s.add(quad);
    renderer.setRenderTarget(cloudRT); renderer.render(s, camera); renderer.setRenderTarget(null);
    quad.geometry.dispose(); m.dispose();
  }
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uF, uFC, uTime, uCloud: { value: cloudRT.texture } },
      vertexShader: "varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform vec4 uF[${NF}]; uniform vec3 uFC[${NF}]; uniform float uTime; uniform sampler2D uCloud; varying vec3 vP;
        void main(){
          vec3 n=normalize(vP); float h=max(n.y,0.);
          float sun=exp(-pow((n.x-.16)*2.3,2.))*step(n.z,0.);                                   // where the sun is about to rise
          vec3 c=mix(vec3(.62,.25,.17),vec3(.98,.46,.13),sun);
          c=mix(c,vec3(.46,.17,.25),smoothstep(.02,.13,h));
          c=mix(c,vec3(.15,.12,.40),smoothstep(.10,.25,h));
          c=mix(c,vec3(.025,.085,.37),smoothstep(.20,.42,h));
          c=mix(c,vec3(.008,.03,.17),smoothstep(.40,.95,h));
          vec2 p=n.xz/(h+.16)*.115+vec2(uTime*.0009,.31);
          vec4 k=texture2D(uCloud,p); float d=k.r*smoothstep(.015,.10,h)*(1.-smoothstep(.5,.9,h)*.6);
          vec3 lit=mix(vec3(1.05,.47,.24),vec3(.62,.30,.46),smoothstep(.08,.36,h));               // undersides catch the light
          vec3 sh=mix(vec3(.25,.12,.24),vec3(.045,.065,.24),smoothstep(.05,.34,h));
          c=mix(c,mix(sh,lit,smoothstep(.30,.75,k.g)*(.55+.45*sun)),d*.86);
          c+=vec3(1.,.42,.12)*sun*exp(-h*h*90.)*.18;
          vec3 v=normalize(vP-cameraPosition);
          for(int i=0;i<${NF};i++){ vec4 f=uF[i]; if(f.w>.002){
            float a=acos(clamp(dot(v,normalize(f.xyz-cameraPosition)),-1.,1.));
            c+=uFC[i]*f.w*(exp(-a*a*26.)*.085+exp(-a*a*4.5)*.024)*(.65+d*1.5); } }           // clouds light up most
          gl_FragColor=vec4(c,1.); }`,
    })
  );
  // the glass and wet stone reflect this very sky
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  envScene.add(sky);
  const envRT = pmrem.fromScene(envScene, 0, 1, 300); pmrem.dispose();
  scene.environment = envRT.texture; scene.environmentIntensity = 0.75;
  add(sky);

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
  dots(small ? 150 : 340, () => [(rand() - 0.5) * 170, 30 + Math.pow(rand(), 0.8) * 34, -100], { size: 7, color: [0.8, 0.9, 1.2] });
  dots(small ? 14 : 36, () => [2 + rand() * 20, rand() * 15, -6 + rand() * 12], { size: 2.6, rise: 0.3, h: 15, color: [1.6, 1.1, 0.4] });

  /* ---------- distant hills (vertex displacement) and quay ---------- */
  const hills = add(new THREE.Mesh(
    new THREE.PlaneGeometry(260, 12, 220, 4),
    new THREE.ShaderMaterial({
      vertexShader: `varying float vY; void main(){ vec3 p=position; float x=p.x;
        p.y+=uv.y*(sin(x*.045)*1.9+sin(x*.11+1.7)*.9+sin(x*.27)*.35+3.); vY=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
      fragmentShader: "varying float vY; void main(){ gl_FragColor=vec4(mix(vec3(.50,.23,.24),vec3(.20,.12,.30),vY),1.); }",
    })
  ));
  hills.position.set(0, 0, -62);

  const land = add(new THREE.Mesh(new THREE.PlaneGeometry(260, 60), new THREE.MeshStandardMaterial({ color: 0x2a2438, roughness: 0.95 })));
  land.rotation.x = -Math.PI / 2; land.position.set(0, 0.02, -32); land.receiveShadow = true;

  const canvasTex = (w, h, draw, srgb = true) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
    const x = new THREE.CanvasTexture(c); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = 8;
    if (srgb) x.colorSpace = THREE.SRGBColorSpace;
    return x;
  };
  // speckle, stains and rain streaks: the wear that makes a surface look like a material
  const weather = (x, w, h, k = 1) => {
    const q = mulberry(w + h);
    for (let i = 0; i < 26; i++) { const a = q() * w, b = q() * h, s = 30 + q() * 110, g = x.createRadialGradient(a, b, 0, a, b, s); const v = q() < 0.6 ? "30,20,25" : "255,235,210"; g.addColorStop(0, `rgba(${v},${0.16 * k})`); g.addColorStop(1, `rgba(${v},0)`); x.fillStyle = g; x.fillRect(a - s, b - s, s * 2, s * 2); }
    for (let i = 0; i < 70; i++) { const a = q() * w, b = q() * h, l = 20 + q() * 90, g = x.createLinearGradient(0, b, 0, b + l); g.addColorStop(0, `rgba(25,18,22,${0.24 * k})`); g.addColorStop(1, "rgba(25,18,22,0)"); x.fillStyle = g; x.fillRect(a, b, 1 + q() * 4, l); }
    for (let i = 0; i < (w * h) / 26; i++) { x.fillStyle = q() < 0.5 ? `rgba(0,0,0,${0.13 * k})` : `rgba(255,245,230,${0.1 * k})`; x.fillRect(q() * w, q() * h, 1 + q() * 1.6, 1 + q() * 1.6); }
  };
  const TOP = 0.75; // promenade level
  const stone = canvasTex(1024, 64, (x, w, h) => {
    const q = mulberry(3);
    x.fillStyle = "#4b4247"; x.fillRect(0, 0, w, h);
    for (let row = 0; row < 3; row++) for (let i = -1; i < 17; i++) { const v = 118 + q() * 46; x.fillStyle = `rgb(${v},${v * 0.9},${v * 0.86})`; x.fillRect(i * 64 + (row % 2) * 32 + 1.5, 10 + row * 18 + 1, 61, 16); }
    x.fillStyle = "#c9b7a8"; x.fillRect(0, 0, w, 9); x.fillStyle = "rgba(20,12,20,.55)"; x.fillRect(0, 9, w, 3);
    weather(x, w, h, 1.3);
    const g = x.createLinearGradient(0, 30, 0, h); g.addColorStop(0, "rgba(16,22,30,0)"); g.addColorStop(1, "rgba(16,22,30,.8)"); x.fillStyle = g; x.fillRect(0, 0, w, h); // wet tide line
  });
  stone.repeat.set(15, 1);
  const quay = add(new THREE.Mesh(new THREE.BoxGeometry(260, TOP + 0.15, 2.4), new THREE.MeshStandardMaterial({ map: stone, roughness: 0.8 })));
  quay.position.set(0, (TOP - 0.15) / 2, -2.9);

  add(new THREE.HemisphereLight(0x8ea2ee, 0x6a4658, 0.9));
  const sunlight = add(new THREE.DirectionalLight(0xffa565, 3.4));
  sunlight.position.set(-36, 17, 15); sunlight.target.position.set(0, 0, -8); add(sunlight.target);
  sunlight.castShadow = !small; sunlight.shadow.mapSize.set(1024, 1024);
  Object.assign(sunlight.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 130 });
  sunlight.shadow.radius = 5; sunlight.shadow.bias = -0.0005;

  /* ---------- city: drawn facades, sunlit, three layers of haze, live windows ---------- */
  const BAY = 0.62; // one window bay / one floor, in world units; every texture is 8 x 8 bays
  function patch(mat, windows, round) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime, uF, uFC, uMouse, uCalm });
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aSeed; attribute float aHaze; varying float vHaze,vWY; varying vec3 vWpos,vWN;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vWpos=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz; vWN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal); vHaze=aHaze; vWY=vWpos.y;`);
      if (windows) sh.vertexShader = sh.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>
          float wide=${round ? "3.14*length(instanceMatrix[0].xyz)" : "abs(normal.x)>.5?length(instanceMatrix[2].xyz):length(instanceMatrix[0].xyz)"};
          vec2 bays=max(vec2(1.),floor(vec2(wide,length(instanceMatrix[1].xyz))/${BAY}+.5));    // whole windows only
          vec2 fuv=(uv*bays+vec2(floor(aSeed*8.),floor(fract(aSeed*17.)*8.))+8.*floor(aSeed*91.))/8.;
          if(abs(normal.y)>.5) fuv=vec2(.004);                                                  // roofs: plain wall
          vMapUv=fuv; vEmissiveMapUv=fuv; vRoughnessMapUv=fuv; vMetalnessMapUv=fuv;`);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>
          uniform float uTime; uniform vec4 uF[${NF}]; uniform vec3 uFC[${NF}]; uniform vec3 uMouse; uniform vec2 uCalm;
          varying float vHaze,vWY; varying vec3 vWpos,vWN;
          float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          ${windows ? `
          vec2 cell=floor(vEmissiveMapUv*8.); float w1=h21(cell), w2=h21(cell+7.7);
          float on=smoothstep(.60,.72,.5+.5*sin(uTime*(.12+w1*.3)+w1*53.))*step(.3,w2);          // windows switch slowly
          on=max(on,smoothstep(5.,0.,length(vWpos.xy-uMouse.xy))*step(.25,w2));                  // and wake up near the mouse
          totalEmissiveRadiance*=on*smoothstep(uCalm.x,uCalm.y,vWpos.x)*(.6+.6*w1);` : ""}
          diffuseColor.rgb*=mix(.5,1.,smoothstep(.4,3.2,vWY));                                   // occlusion at street level
          vec3 wash=vec3(0.);
          for(int i=0;i<${NF};i++){ vec4 f=uF[i]; if(f.w>.002){ vec3 L=f.xyz-vWpos; float d=length(L); L/=d;
            float lam=clamp(dot(vWN,L)*.5+.5,0.,1.); wash+=uFC[i]*f.w*lam*lam/(1.+d*d*.012); } }
          totalEmissiveRadiance+=wash*(diffuseColor.rgb*1.1+.05);                                // the light picks up the wall texture`)
        .replace("#include <opaque_fragment>", `#include <opaque_fragment>
          vec3 air=mix(vec3(.56,.27,.25),vec3(.20,.16,.38),smoothstep(0.,9.,vWY));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,air,clamp(vHaze*(.72+.35*(1.-smoothstep(0.,5.,vWY))),0.,.92));`);
    };
    mat.customProgramCacheKey = () => `ny-${windows}-${round}`;
    return mat;
  }

  // Facades are painted on canvases: colour, lit windows, and roughness (G) + metalness (B).
  const T = small ? 256 : 512, U = T / 8;
  function facade(style) {
    const cell = (fn) => (x) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.save(); x.translate(i * U, j * U); x.scale(U / 64, U / 64); fn(x, i, j); x.restore(); } };
    // window rectangle of each style inside its 64 x 64 bay
    const W = { glass: [3, 3, 58, 47], brick: [18, 12, 28, 38], concrete: [0, 16, 64, 27], balcony: [9, 8, 46, 42], shop: [5, 20, 54, 40] }[style];
    const map = canvasTex(T, T, (x) => {
      const q = mulberry(style.length * 77);
      x.fillStyle = { glass: "#8d97a8", brick: "#a8604a", concrete: "#b5a99c", balcony: "#d8c3a4", shop: "#6d5a55" }[style]; x.fillRect(0, 0, T, T);
      if (style === "brick") for (let b = 0; b < T; b += U / 9) { x.fillStyle = "rgba(225,190,165,.30)"; x.fillRect(0, b, T, 1); for (let a = 0; a < T; a += U / 5) { x.fillStyle = `rgba(${q() < 0.5 ? "70,25,20" : "215,130,95"},${q() * 0.28})`; x.fillRect(a + (Math.round(b / (U / 9)) % 2) * U * 0.1, b, U / 5 - 1, U / 9 - 1); } }
      weather(x, T, T, style === "glass" ? 0.5 : 1);
      cell((c) => {
        const [a, b, w, h] = W, v = q();
        const g = c.createLinearGradient(a, b, a + w * 0.4, b + h); // panes: sky at the top, dark room below
        g.addColorStop(0, style === "glass" ? "#7ea2cf" : "#51607f"); g.addColorStop(0.5, style === "glass" ? "#3c5f94" : "#2a3350"); g.addColorStop(1, "#1a2440");
        c.fillStyle = "rgba(20,12,18,.55)"; c.fillRect(a - 2, b - 3, w + 4, h + 5); // reveal
        c.fillStyle = g; c.fillRect(a, b, w, h);
        c.fillStyle = `rgba(255,225,200,${0.05 + v * 0.14})`; c.beginPath(); c.moveTo(a + w * 0.15, b); c.lineTo(a + w * 0.5, b); c.lineTo(a + w * 0.2, b + h); c.lineTo(a, b + h); c.lineTo(a, b + h * 0.5); c.fill();
        if (style === "glass") { c.fillStyle = "#c3ccd8"; c.fillRect(0, 0, 3, 64); c.fillRect(31, 3, 2, 47); c.fillStyle = "#5d6b82"; c.fillRect(0, 51, 64, 13); c.fillStyle = "#cdd5df"; c.fillRect(0, 50, 64, 2); }
        if (style === "brick") { c.fillStyle = "#e7d6c0"; c.fillRect(14, 50, 36, 5); c.fillRect(15, 6, 34, 5); c.fillStyle = "rgba(20,10,14,.5)"; c.fillRect(15, 55, 34, 3); c.fillStyle = "#efe4d4"; c.fillRect(31, 12, 2, 38); c.fillRect(18, 29, 28, 2); }
        if (style === "concrete") { c.fillStyle = "#d9cec0"; c.fillRect(0, 10, 64, 5); c.fillStyle = "rgba(20,14,20,.5)"; c.fillRect(0, 43, 64, 4); c.fillStyle = "#6c6468"; c.fillRect(20, 16, 2, 27); c.fillRect(42, 16, 2, 27); if (v < 0.25) { c.fillStyle = "#c9c4be"; c.fillRect(45, 47, 14, 10); c.fillStyle = "#55504f"; c.fillRect(47, 49, 10, 6); } }
        if (style === "balcony") { c.fillStyle = "#f2e6d2"; c.fillRect(31, 8, 2, 42); c.fillRect(0, 58, 64, 6); c.fillStyle = "rgba(20,12,18,.45)"; c.fillRect(0, 0, 64, 5); c.fillStyle = "#3c3440"; c.fillRect(4, 38, 56, 2); for (let k = 5; k < 60; k += 5) c.fillRect(k, 38, 1.4, 20); if (v < 0.4) { c.fillStyle = ["#4f7a48", "#b8543c", "#d6a13a"][Math.floor(v * 7.4)]; c.fillRect(8 + v * 60, 44, 14, 13); } }
        if (style === "shop") { const A = ["#c2453a", "#e9b949", "#2456c8", "#e8e2d8", "#3a7d6b"][Math.floor(v * 5)]; for (let k = 0; k < 6; k++) { c.fillStyle = k % 2 ? "#f4ece0" : A; c.fillRect(2 + k * 10, 12, 10, 12); } c.fillStyle = "rgba(20,10,16,.5)"; c.fillRect(2, 24, 60, 4); c.fillStyle = A; c.fillRect(6, 3, 52, 7); }
      })(x);
    });
    const emissiveMap = canvasTex(T, T, (x) => {
      const q = mulberry(style.length * 31); x.fillStyle = "#000"; x.fillRect(0, 0, T, T);
      cell((c) => {
        const [a, b, w, h] = W, v = q(), tone = v < 0.6 ? ["#ffd694", "#c97f35"] : v < 0.85 ? ["#ffe9c9", "#d9a05c"] : ["#d6e4ff", "#7d97cc"];
        const g = c.createLinearGradient(0, b, 0, b + h); g.addColorStop(0, tone[0]); g.addColorStop(1, tone[1]); c.fillStyle = g; c.fillRect(a, b, w, h);
        c.fillStyle = "rgba(60,25,15,.55)"; // curtains, furniture, somebody at the window
        if (q() < 0.5) { c.fillRect(a, b, w * 0.2, h); c.fillRect(a + w * 0.8, b, w * 0.2, h); }
        if (q() < 0.5) c.fillRect(a + w * q() * 0.6, b + h * 0.65, w * 0.35, h * 0.35);
        if (q() < 0.25) { const k = a + w * (0.3 + q() * 0.4); c.beginPath(); c.arc(k, b + h * 0.45, 4, 0, 7); c.fill(); c.fillRect(k - 5, b + h * 0.55, 10, h * 0.45); }
        c.fillStyle = "#000"; if (style !== "concrete") c.fillRect(a + w / 2 - 1, b, 2, h); else { c.fillRect(20, b, 2, h); c.fillRect(42, b, 2, h); }
        if (style === "balcony") for (let k = 5; k < 60; k += 5) c.fillRect(k, 38, 1.4, 12);
        if (style === "shop") c.fillRect(0, 0, 64, 28);
      })(x);
    });
    const orm = canvasTex(T, T, (x) => { x.fillStyle = "rgb(0,225,0)"; x.fillRect(0, 0, T, T); cell((c) => { c.fillStyle = style === "glass" ? "rgb(0,36,205)" : "rgb(0,50,120)"; c.fillRect(...W); })(x); }, false);
    return { map, emissiveMap, roughnessMap: orm, metalnessMap: orm };
  }

  const box = () => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; };
  const cyl = (a = 0.5, b = 0.5, n = 24) => { const g = new THREE.CylinderGeometry(a, b, 1, n); g.translate(0, 0.5, 0); return g; };
  const skyline = [];
  function instanced(geo, mat, list, up2 = true) {
    if (!list.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, list.length), d = new THREE.Object3D(), col = new THREE.Color();
    const seed = new Float32Array(list.length), haze = new Float32Array(list.length);
    list.forEach((o, i) => {
      d.position.set(o.x, o.y || 0, o.z); d.scale.set(o.w, o.h, o.d); d.rotation.y = o.ry || 0; d.updateMatrix(); m.setMatrixAt(i, d.matrix);
      m.setColorAt(i, col.set(o.c || 0xffffff)); seed[i] = o.seed ?? rand(); haze[i] = o.haze || 0;
    });
    geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 1));
    geo.setAttribute("aHaze", new THREE.InstancedBufferAttribute(haze, 1));
    m.frustumCulled = false; m.castShadow = m.receiveShadow = !small;
    if (up2) skyline.push(m);
    return add(m);
  }

  const parts = { glass: [], brick: [], concrete: [], balcony: [], tower: [], trim: [], tank: [], spire: [], pole: [], shop: [] }, beacons = [];
  const TINT = { glass: [0xffffff, 0xcfe0ff, 0xffe9d0, 0xb9d0ea], brick: [0xffffff, 0xe8c9b4, 0xffd9b0, 0xc9a9a4], concrete: [0xffffff, 0xf2dcc6, 0xd6dbe6, 0xe9c7b2], balcony: [0xffffff, 0xf6d3bb, 0xdfe6d8, 0xffe2a8], tower: [0xffffff, 0xd4e4ff] };
  const LAYERS = [
    { n: small ? 24 : 38, x0: -46, x1: 58, z0: -38, z1: -30, w: [3, 5.6], h: [4, 4.5], tall: 9, haze: 0.8 }, // far
    { n: small ? 20 : 30, x0: -34, x1: 44, z0: -19, z1: -13, w: [2.6, 4.6], h: [2.4, 2.4], tall: 5.4, haze: 0.3 }, // middle
    { n: small ? 13 : 19, x0: -28, x1: 34, z0: -8.6, z1: -6.6, w: [2.6, 4.4], h: [1.8, 1.4], tall: 1.9, haze: 0.05 }, // near
  ];
  const snap = (v) => Math.max(1, Math.round(v / BAY)) * BAY;
  LAYERS.forEach((L, li) => {
    for (let i = 0; i < L.n; i++) {
      const x = L.x0 + ((i + 0.2 + rand() * 0.6) / L.n) * (L.x1 - L.x0), z = L.z0 + rand() * (L.z1 - L.z0);
      const right = THREE.MathUtils.smoothstep(x, -4, 14), k = rand(), q = rand(); // the skyline grows away from the text
      const h = snap(L.h[0] + rand() * L.h[1] + right * k * k * L.tall), tall = h > L.h[0] + L.h[1] * 1.1;
      const style = tall ? (q < 0.45 ? "glass" : q < 0.6 ? "tower" : q < 0.8 ? "concrete" : "balcony") : q < 0.38 ? "brick" : q < 0.72 ? "balcony" : q < 0.9 ? "concrete" : "glass";
      const w = snap(L.w[0] + rand() * (L.w[1] - L.w[0])) * (tall ? 0.85 : 1), d = snap(2 + rand() * 1.4), haze = L.haze, seed = rand();
      const c = TINT[style][Math.floor(rand() * TINT[style].length)], put = (o) => parts[style].push({ x, z, haze, seed, c, ...o });
      const ledge = (y, ww, dd) => parts.trim.push({ x, y, z, w: ww + 0.16, h: 0.13, d: dd + 0.16, haze, c: 0xcdbbaa });
      if (style === "tower") { put({ w: 2.7, h, d: 2.7 }); parts.tank.push({ x, y: h, z, w: 2.9, h: 0.16, d: 2.9, haze, c: 0xd8dce6 }, { x, y: h + 0.16, z, w: 1.5, h: 0.5, d: 1.5, haze, c: 0x9aa3b5 }); }
      else if (tall && rand() < 0.6) { // set back towards the top, same facade all the way up
        const h1 = snap(h * 0.62), h2 = h - h1, w2 = snap(w * 0.7), d2 = snap(d * 0.7);
        put({ w, h: h1, d }); put({ y: h1, w: w2, h: h2, d: d2 }); ledge(h1, w, d); ledge(h, w2, d2);
        if (rand() < 0.4) parts.spire.push({ x, y: h + 0.12, z, w: w2 * 0.8, h: 0.9 + rand(), d: d2 * 0.8, ry: Math.PI / 4, haze, c: 0x8d7c8c });
      } else { put({ w, h, d }); ledge(h, w, d); }
      for (let j = 0; j < 3; j++) if (!tall && rand() < 0.6) { // roof clutter: water tanks, stair heads
        const ox = (rand() - 0.5) * w * 0.7, oz = (rand() - 0.3) * d * 0.5, s = 0.25 + rand() * 0.2;
        if (rand() < 0.55) parts.tank.push({ x: x + ox, y: h, z: z + oz, w: s * 1.3, h: s * 1.5, d: s * 1.3, haze, c: rand() < 0.5 ? 0x3a3a48 : 0xd9d2c8 });
        else parts.trim.push({ x: x + ox, y: h, z: z + oz, w: s * 2.4, h: s * 1.6, d: s * 2, haze, c: 0xb9a596 });
      }
      if (tall && rand() < 0.6) { const ph = 1 + rand() * 1.5; parts.pole.push({ x, y: h, z, w: 0.05, h: ph, d: 0.05, haze, c: 0x6b6478 }); beacons.push(new V3(x, h + ph, z)); }
      if (li === 2) parts.shop.push({ x, y: TOP, z: z + d / 2 + 0.25, w: w * 0.96, h: BAY, d: 0.5, haze: 0, seed });
    }
  });
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, emissive: 0xffffff, emissiveIntensity: 1.25, ...o });
  ["glass", "brick", "concrete", "balcony"].forEach((k) => instanced(box(), patch(std(facade(k)), true, false), parts[k]));
  instanced(cyl(), patch(std(facade("glass")), true, true), parts.tower);
  instanced(box(), patch(std({ ...facade("shop"), emissiveIntensity: 1.6 }), true, false), parts.shop);
  const plain = () => patch(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }), false, false);
  instanced(box(), plain(), parts.trim); instanced(cyl(), plain(), parts.tank); instanced(cyl(0.02, 0.7, 4), plain(), parts.spire); instanced(box(), plain(), parts.pole);
  const beaconMat = glowMat(new THREE.Color(1.5, 0.5, 0.35), 0.6);
  if (beacons.length) skyline.push(pointsFrom(beacons, beaconMat));

  /* ---------- life on the promenade: lamp posts, railing, people watching the sky ---------- */
  const posts = [], lamps = [];
  for (let x = -1; x <= 40; x += 3.1) { posts.push({ x, y: TOP, z: -2.1, w: 0.05, h: 1.15, d: 0.05, c: 0x2b2432 }, { x, y: TOP + 1.12, z: -2.1, w: 0.2, h: 0.07, d: 0.2, c: 0x2b2432 }); lamps.push(new V3(x, TOP + 1.08, -2.02)); }
  instanced(box(), plain(), posts, false);
  pointsFrom(lamps, glowMat(new THREE.Color(1.5, 1.0, 0.5), 0.95));
  const crowd = canvasTex(2048, 64, (x, w) => {
    const q = mulberry(41), CL = ["#23304f", "#4a2733", "#5b4a3a", "#1f3d4a", "#6b3a2c", "#2c2838", "#8a6a3c", "#38506e", "#7d8296"];
    for (let a = 14; a < w - 20; a += 13 + q() * q() * 95) {
      const n = q() < 0.45 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const c = a + i * 11, s = q() < 0.16 ? 0.66 : 0.92 + q() * 0.14, y = (v) => 64 - v * s;
        x.fillStyle = "#1c1626"; x.fillRect(c - 3.4 * s, y(17), 2.9 * s, 17 * s); x.fillRect(c + 0.6 * s, y(17), 2.9 * s, 17 * s);
        x.fillStyle = CL[Math.floor(q() * CL.length)]; x.beginPath(); x.roundRect(c - 4.8 * s, y(33), 9.6 * s, 18 * s, 3); x.fill();
        if (q() < 0.3) { x.lineWidth = 2.4; x.strokeStyle = x.fillStyle; x.beginPath(); x.moveTo(c + 3.6 * s, y(31)); x.lineTo(c + 9 * s, y(44)); x.stroke(); x.fillStyle = "#ffe0a0"; x.fillRect(c + 7.6 * s, y(48), 3, 4); } // arm up, phone filming
        x.fillStyle = "#6d4636"; x.beginPath(); x.arc(c, y(37.5), 3.7 * s, 0, 7); x.fill(); x.fillStyle = "#17101a"; x.beginPath(); x.arc(c - 0.4, y(38.8), 3.7 * s, 3, 6.6); x.fill();
        x.fillStyle = "rgba(255,190,130,.55)"; x.fillRect(c - 4.8 * s, y(32), 1.2, 15 * s); // sun on the shoulder
      }
    }
    x.fillStyle = "#2b2432"; x.fillRect(0, 42, w, 2); x.fillRect(0, 52, w, 1); for (let a = 0; a < w; a += 16) x.fillRect(a, 42, 1.6, 22);
  });
  const people = add(new THREE.Mesh(new THREE.PlaneGeometry(44, 1.375), new THREE.MeshBasicMaterial({ map: crowd, transparent: true, alphaTest: 0.35 })));
  people.position.set(20, TOP + 0.67, -1.75);

  /* ---------- fractal trees with fairy lights on the quay ---------- */
  const treeMat = glowMat(new THREE.Color(1.25, 0.85, 0.4), 0.26);
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a332c, roughness: 1 });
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
    g.position.set(x, TOP, -3); g.scale.setScalar(scale);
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
          gl_FragColor=vec4(vec3(.45,.65,1.), f*pow(1.-vT,1.7)*.17*haze); }`,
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
          float fres=pow(1.-clamp(V.y,0.,1.),3.)*.72+.12;
          vec3 col=mix(vec3(.010,.055,.17),min(refl,vec3(1.2)),fres);
          float chop=nn(p*vec2(2.2,9.)+vec2(uTime*.25,uTime*.6))*.6+nn(p*vec2(6.,22.)-vec2(uTime*.4,0.))*.4; // small wind texture
          col*=.80+.40*chop; col+=vec3(1.,.52,.25)*smoothstep(.70,.92,chop)*.10*(1.-near*.5);
          float shim=.55+.9*nn(p*vec2(1.2,4.)+vec2(0.,uTime*.5));
          for(int i=0;i<${NF};i++){ vec4 f=uF[i]; if(f.w>.002){ float dx=p.x-mix(f.x,cameraPosition.x,clamp((p.y+18.)/40.,0.,1.)*.75);
            col+=uFC[i]*f.w*(exp(-dx*dx*.045)*.055*shim+.006); } }             // path of light under each burst
          col+=vec3(.25,.45,1.)*max(ring,0.)*.10;
          col*=mix(.5,1.,smoothstep(-1.7,1.,p.y));                             // shadow under the quay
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
  [[-5.6, 2.2, 0.16], [3.5, 0.9, 0.06]].forEach(([z, y, k], i) => {
    const m = add(new THREE.Mesh(new THREE.PlaneGeometry(120, 3.2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime, uF, uFC },
      vertexShader: "varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }",
      fragmentShader: `uniform float uTime; uniform vec4 uF[${NF}]; uniform vec3 uFC[${NF}]; varying vec2 vUv; varying vec3 vW; ${NOISE}
        void main(){ vec2 p=vec2(vW.x*.16+uTime*${i ? "-.05" : ".07"},vW.y*.7+${i}.3);
          float n=nn(p)*.6+nn(p*2.3+uTime*.04)*.4; float a=smoothstep(.3,.85,n)*sin(vUv.y*3.1416)*${k};
          vec3 c=vec3(.75,.42,.42); for(int i=0;i<${NF};i++){ c+=uFC[i]*uF[i].w*.10; }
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
        const i = spawn(x, y, H, Math.cos(a) * s, Math.sin(a) * s, 0, { life: 99, drag: 0, grav: 0, c: rand() < 0.06 ? WHITE : [2.1, 1.05, 0.02], hot: 1, size: (small ? 3.4 : 5.4) * (0.8 + rand() * 0.5), tw: 7 });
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
    now += dt; uTime.value = now; wu.uTime.value = now; grade.uniforms.uT.value = Math.floor(now * 12) % 50;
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
      water.dispose(); cloudRT.dispose(); envRT.dispose(); composer.passes.forEach((p) => p.dispose?.()); composer.dispose(); target.dispose();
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
