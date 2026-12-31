"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Kaushan_Script } from "next/font/google";
import { ArrowRight } from "@/components/ui/icons";
import { Container } from "@/components/ui/Section";
import NewYearScene from "./NewYearScene";
import s from "./NewYearHero.module.css";

/**
 * New Year's Eve hero (switched on/off in src/lib/season.js; the regular HomeHero is untouched).
 * A night-time celebration over a city skyline: bunting and string lights along the top, a disco ball and
 * gold stars hanging down, balloons, champagne flutes clinking, slow fireworks and a little gold confetti.
 * Everything is hand-drawn SVG in one glossy style (royal blue, gold, silver, white): no raster assets,
 * no extra dependencies. Motion is CSS transform/opacity only; decorations drift subtly with the cursor.
 */

const script = Kaushan_Script({ weight: "400", subsets: ["latin"], display: "swap" });

/* deterministic random, so server and browser render the same scene */
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f1 = (v) => Math.round(v * 10) / 10; // rounded so server and browser print identical numbers

/* ---------- shared gradients (referenced by every SVG below) ---------- */
function Defs() {
  const radial = (id, a, b, c) => (
    <radialGradient id={id} cx="0.35" cy="0.3" r="0.85"><stop offset="0" stopColor={a} /><stop offset="0.45" stopColor={b} /><stop offset="1" stopColor={c} /></radialGradient>
  );
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }} focusable="false">
      <defs>
        {radial("nyGold", "#fff3c2", "#f0c24d", "#a8741a")}
        {radial("nyBlue", "#8db0ff", "#0f42c0", "#071f63")}
        {radial("nySilver", "#ffffff", "#c9d6ee", "#7e90b5")}
        {radial("nyPearl", "#ffffff", "#e8eefc", "#aebbd8")}
        <linearGradient id="nyGoldL" x1="0" y1="0" x2="0.7" y2="1"><stop offset="0" stopColor="#fff3c2" /><stop offset="0.5" stopColor="#e8b93f" /><stop offset="1" stopColor="#a8741a" /></linearGradient>
        <linearGradient id="nySilverL" x1="0" y1="0" x2="0.7" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="0.5" stopColor="#c9d6ee" /><stop offset="1" stopColor="#7e90b5" /></linearGradient>
        <linearGradient id="nyRibbonB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9db8ff" /><stop offset="1" stopColor="#0f42c0" /></linearGradient>
        <linearGradient id="nyGlass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0.5" /><stop offset="0.5" stopColor="#fff" stopOpacity="0.08" /><stop offset="1" stopColor="#fff" stopOpacity="0.38" /></linearGradient>
        <linearGradient id="nyChamp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffeaa6" /><stop offset="1" stopColor="#e0a53a" /></linearGradient>
        <radialGradient id="nyGlow"><stop offset="0" stopColor="#ffe08a" stopOpacity="0.95" /><stop offset="1" stopColor="#ffc850" stopOpacity="0" /></radialGradient>
        <pattern id="nyMirror" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M0 0 H9 M0 0 V9" stroke="#0a2672" strokeOpacity="0.4" strokeWidth="0.9" fill="none" /></pattern>
        <clipPath id="nyHatClip"><path d="M35 6 L63 74 Q35 84 7 74Z" /></clipPath>
      </defs>
    </svg>
  );
}

/* ---------- hanging pieces ---------- */
function StarOrn({ silver }) {
  const g = silver ? "url(#nySilverL)" : "url(#nyGoldL)";
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 3 L40 24 L62 25 L45 39 L51 60 L32 48 L13 60 L19 39 L2 25 L24 24Z" fill={g} stroke={silver ? "#7e90b5" : "#a8741a"} strokeWidth="1" strokeLinejoin="round" />
      <path d="M32 3 L40 24 L32 30 L24 24Z" fill="#fff" opacity="0.45" />
      <path d="M32 30 L45 39 L51 60 L32 48Z" fill="#000" opacity="0.12" />
    </svg>
  );
}

function Disco() {
  const glints = [[26, 44], [50, 38], [38, 62], [56, 70], [24, 76], [46, 84]];
  return (
    <svg viewBox="0 0 80 100" aria-hidden="true">
      <rect x="35" y="5" width="10" height="9" rx="2" fill="url(#nyGoldL)" />
      <circle cx="40" cy="3.5" r="3.4" fill="none" stroke="#e8b93f" strokeWidth="1.6" />
      <circle cx="40" cy="58" r="34" fill="url(#nySilver)" />
      <circle cx="40" cy="58" r="34" fill="url(#nyMirror)" />
      <circle cx="40" cy="58" r="34" fill="url(#nyBlue)" opacity="0.28" />
      <path d="M14 70 Q40 100 66 70" stroke="#fff" strokeOpacity="0.2" strokeWidth="4" fill="none" strokeLinecap="round" />
      <ellipse cx="28" cy="40" rx="11" ry="7" transform="rotate(-35 28 40)" fill="#fff" opacity="0.55" />
      {glints.map(([x, y], i) => (
        <path key={i} className={s.glint} style={{ animationDelay: `${(i * 0.55) % 3}s` }} d={`M${x} ${y - 5} L${x + 1.6} ${y - 1.6} L${x + 5} ${y} L${x + 1.6} ${y + 1.6} L${x} ${y + 5} L${x - 1.6} ${y + 1.6} L${x - 5} ${y} L${x - 1.6} ${y - 1.6}Z`} fill="#fff" />
      ))}
    </svg>
  );
}

function PartyHat() {
  return (
    <svg viewBox="0 0 70 86" aria-hidden="true">
      <path d="M35 6 L63 74 Q35 84 7 74Z" fill="#0f42c0" />
      <g clipPath="url(#nyHatClip)">
        {[-30, -6, 18, 42, 66, 90].map((y) => <path key={y} d={`M0 ${y + 40} L80 ${y - 10}`} stroke="#f0c24d" strokeWidth="6" />)}
        {[[24, 52], [43, 40], [36, 66], [30, 28], [49, 62]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.8" fill="#fff" opacity="0.9" />)}
        <path d="M35 6 L18 60 L10 74 L14 74 L32 20Z" fill="#fff" opacity="0.25" />
      </g>
      <ellipse cx="35" cy="75" rx="29" ry="7" fill="url(#nyGoldL)" />
      <g stroke="#f0c24d" strokeWidth="1.6" strokeLinecap="round">
        {[-50, -25, 0, 25, 50].map((a) => <path key={a} d="M35 8 L35 -3" transform={`rotate(${a} 35 8)`} />)}
      </g>
      <circle cx="35" cy="7" r="6" fill="url(#nyGold)" />
    </svg>
  );
}

/* ---------- bunting + string lights along the top ---------- */
const FLAGS = ["#0f42c0", "#ffffff", "#e9b949", "#7a9ff9", "#c9d6ee"];
function Bunting({ seed }) {
  const W = 1440, N = 40, r = rng(seed);
  const at = (t) => ({ x: f1(t * W), y: f1(8 + 22 * Math.sin(Math.PI * t)) });
  const rope = Array.from({ length: 97 }, (_, i) => at(i / 96));
  const flags = [], bulbs = [];
  for (let i = 0; i < N; i++) {
    const a = at((i + 0.5) / N), c = FLAGS[i % FLAGS.length], w = 12;
    flags.push(
      <g key={`f${i}`}>
        <path d={`M${f1(a.x - w)} ${a.y} L${f1(a.x + w)} ${a.y} L${a.x} ${f1(a.y + 28)}Z`} fill={c} stroke="rgba(0,0,0,0.12)" strokeWidth="0.8" strokeLinejoin="round" />
        <path d={`M${f1(a.x - w + 2)} ${f1(a.y + 1)} L${f1(a.x - 1)} ${f1(a.y + 1)} L${f1(a.x - 3)} ${f1(a.y + 12)}Z`} fill="#fff" opacity="0.28" />
      </g>
    );
  }
  for (let i = 0; i < 12; i++) {
    const p = at((i + 0.5) / 12 + 0.02), col = ["#ffd56b", "#ffffff", "#9dc0ff", "#ffd56b"][i % 4];
    bulbs.push(
      <g key={`b${i}`} className={s.bulb} style={{ animationDelay: `${f1((i * 0.47 + r()) % 3)}s` }}>
        <path d={`M${p.x} ${p.y} q3 5 0 9`} stroke="#d9c58a" strokeWidth="1" fill="none" />
        <circle cx={p.x} cy={f1(p.y + 12)} r="11" fill="url(#nyGlow)" opacity="0.65" />
        <circle cx={p.x} cy={f1(p.y + 12)} r="3.8" fill={col} /><circle cx={f1(p.x - 1)} cy={f1(p.y + 11)} r="1.1" fill="#fff" />
      </g>
    );
  }
  return (
    <svg viewBox="0 0 1440 100" aria-hidden="true">
      <polyline points={rope.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#e9d9a8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {flags}{bulbs}
    </svg>
  );
}

function Streamer({ color = "url(#nyRibbonB)" }) {
  return (
    <svg viewBox="0 0 40 220" aria-hidden="true" style={{ display: "block", width: "100%", height: "auto" }}>
      <path d="M20 0 C34 14 6 28 20 42 S34 70 20 84 S6 112 20 126 S34 154 20 168 S6 196 20 212" fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" />
      <path d="M20 0 C34 14 6 28 20 42 S34 70 20 84 S6 112 20 126 S34 154 20 168 S6 196 20 212" fill="none" stroke="#fff" strokeOpacity="0.4" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/* ---------- balloons ---------- */
function Balloon({ kind }) {
  return (
    <svg viewBox="0 0 60 270" aria-hidden="true">
      <path d="M30 80 C24 130 38 190 29 268" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.2" fill="none" />
      <path d="M30 2 C50 2 58 20 56 38 C54 56 40 68 32 70 L36 78 L24 78 L28 70 C20 68 6 56 4 38 C2 20 10 2 30 2Z" fill={`url(#ny${kind})`} />
      <path d="M30 70 L25 80 H35Z" fill="#000" opacity="0.18" />
      <ellipse cx="19" cy="24" rx="6.5" ry="12" transform="rotate(-22 19 24)" fill="#fff" opacity="0.55" />
      <circle cx="13" cy="40" r="1.6" fill="#fff" opacity="0.8" />
    </svg>
  );
}
function Cluster({ style, items }) {
  return (
    <div className={s.cluster} style={style} aria-hidden="true">
      {items.map((b, i) => (
        <span key={i} className={s.balloon} style={{ "--x": `${b.x}px`, "--w": b.w, "--r": b.r, "--dur": `${b.dur}s`, "--delay": `${b.delay}s` }}>
          <Balloon kind={b.k} />
        </span>
      ))}
    </div>
  );
}

/* ---------- champagne flutes ---------- */
const GLASS = "M-15 0 C-15 36 -11 70 -3.5 88 L-3 124 Q-3 128 -14 130 L-14 134 L14 134 L14 130 Q3 128 3 124 L3.5 88 C11 70 15 36 15 0 Z";
const LIQUID = "M-14 14 C-14 40 -10 70 -3 86 L3 86 C10 70 14 40 14 14 Z";
function Flute({ cls, bubbles }) {
  return (
    <g className={cls}>
      <path d={LIQUID} fill="url(#nyChamp)" />
      <ellipse cx="0" cy="14" rx="13.5" ry="3" fill="#fff7d6" opacity="0.9" />
      {bubbles.map(([x, y, r], i) => <circle key={i} className={s.bub} cx={x} cy={y} r={r} fill="#fff" style={{ "--dur": `${2.4 + (i % 4) * 0.5}s`, "--delay": `${f1((i * 0.43) % 2.6)}s` }} />)}
      <path d={GLASS} fill="url(#nyGlass)" stroke="#fff" strokeOpacity="0.55" strokeWidth="1" />
      <ellipse cx="0" cy="0" rx="15" ry="3.4" fill="#fff" fillOpacity="0.3" stroke="#fff" strokeOpacity="0.75" />
      <path d="M-9 8 C-9 40 -6 64 -2 80" stroke="#fff" strokeOpacity="0.7" strokeWidth="2" strokeLinecap="round" fill="none" />
    </g>
  );
}
function Flutes() {
  const bL = [[-5, 70, 1.4], [3, 60, 1.1], [-2, 48, 1.6], [6, 40, 1.2], [-6, 34, 1], [1, 26, 1.3]];
  const bR = [[4, 72, 1.3], [-4, 62, 1.5], [2, 50, 1.1], [-5, 42, 1.4], [5, 32, 1], [-1, 24, 1.2]];
  return (
    <div className={s.flutes} aria-hidden="true">
      <svg viewBox="0 0 220 240">
        <ellipse cx="110" cy="214" rx="86" ry="9" fill="#000" opacity="0.2" />
        <g transform="translate(72 52) rotate(16)"><Flute cls={s.fluteL} bubbles={bL} /></g>
        <g transform="translate(148 52) rotate(-16)"><Flute cls={s.fluteR} bubbles={bR} /></g>
        <circle cx="110" cy="53" r="14" fill="url(#nyGlow)" opacity="0.5" />
        <path className={s.clink} d="M110 38 L113 50 L125 53 L113 56 L110 68 L107 56 L95 53 L107 50Z" fill="#fff" />
      </svg>
    </div>
  );
}

/* ---------- fireworks: slow, soft bursts of gold and ice-blue ---------- */
function Burst({ x, y, size, color, delay }) {
  const rays = Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * Math.PI * 2, long = i % 2 === 0, r1 = 12, r2 = long ? 44 : 33;
    return { x1: f1(Math.cos(a) * r1), y1: f1(Math.sin(a) * r1), x2: f1(Math.cos(a) * r2), y2: f1(Math.sin(a) * r2), ex: f1(Math.cos(a) * (r2 + 4)), ey: f1(Math.sin(a) * (r2 + 4)) };
  });
  return (
    <div className={s.burst} style={{ left: `${x}%`, top: `${y}%`, width: size, animationDelay: `${delay}s` }} aria-hidden="true">
      <svg viewBox="-52 -52 104 104">
        {rays.map((r, i) => (
          <g key={i}>
            <line x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} stroke={color} strokeWidth="1.8" strokeLinecap="round" />
            <circle cx={r.ex} cy={r.ey} r="1.9" fill={color} />
          </g>
        ))}
        <circle r="5" fill={color} opacity="0.6" />
      </svg>
    </div>
  );
}

/* ---------- city skyline ---------- */
function City() {
  const r = rng(11);
  const far = [], near = [];
  for (let x = -10; x < 1450;) {
    const w = 36 + Math.floor(r() * 40), h = 60 + Math.floor(r() * 80);
    far.push(<rect key={`f${x}`} x={x} y={225 - h} width={w} height={h + 30} fill="#1a3da0" opacity="0.75" />);
    x += w + 4;
  }
  for (let x = -20, b = 0; x < 1450; b++) {
    const w = 52 + Math.floor(r() * 46), h = 90 + Math.floor(r() * 110), top = 232 - h, wins = [];
    for (let cx = x + 8; cx < x + w - 8; cx += 12) {
      for (let cy = top + 12; cy < 224; cy += 17) {
        if (r() < 0.2) wins.push(<rect key={`${cx}-${cy}`} className={r() < 0.25 ? s.win : undefined} style={{ animationDelay: `${Math.floor(r() * 50) / 10}s` }} x={cx} y={cy} width="6" height="8" fill="#ffd56b" opacity="0.85" />);
      }
    }
    near.push(<g key={`n${b}`}><rect x={x} y={top} width={w} height={h + 30} fill="#0a1d5e" />{wins}</g>);
    x += w + 6;
  }
  return (
    <svg className={s.city} viewBox="0 0 1440 250" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {far}
      {near}
      <rect x="0" y="228" width="1440" height="30" fill="#07154a" />
      <rect x="0" y="228" width="1440" height="2" fill="#f0c24d" opacity="0.35" />
    </svg>
  );
}

/* ---------- layout data ---------- */
// hanging pieces: x %, string px, type, size px, parallax depth, swing seconds, delay, swing degrees
const HANG = [
  { x: 94, len: 60, t: "star", size: 34, d: 14, dur: 6.2, delay: -1, amp: 3.5 },
  { x: 4, len: 44, t: "star", size: 28, d: 8, dur: 6.8, delay: -3, amp: 3 },
];
const STARS = [[8, 18, 6], [24, 12, 5], [47, 20, 5], [66, 10, 5], [88, 30, 5]];
const SPARKS = Array.from({ length: 8 }, (_, i) => ({ left: (i * 37 + 9) % 100, size: 3 + (i % 3) * 1.5, dur: 12 + ((i * 5) % 9) * 1.6, delay: (i * 2.7) % 18, dx: -16 + ((i * 13) % 5) * 9 }));
const CONFETTI = [
  [9, 4, 34, "#f0c24d", 7, 11, 40], [21, 17, 38, "#ffffff", 6, 6, -30], [34, 28, 31, "#c9d6ee", 7, 10, 25], [48, 9, 40, "#7a9ff9", 6, 6, -20],
  [58, 24, 36, "#f0c24d", 6, 12, 35], [67, 14, 33, "#ffffff", 7, 7, -45], [76, 31, 39, "#f0c24d", 6, 11, 20], [84, 6, 35, "#c9d6ee", 6, 10, -25],
  [91, 21, 37, "#f0c24d", 7, 6, 30], [14, 33, 41, "#7a9ff9", 6, 10, 20], [41, 3, 32, "#ffffff", 7, 6, -35], [72, 36, 38, "#f0c24d", 6, 9, 28],
];
const RIGHT_BALLOONS = [
  { k: "Gold", w: 66, x: 0, r: -6, dur: 7, delay: -1 }, { k: "Blue", w: 60, x: 56, r: 4, dur: 8, delay: -3 },
  { k: "Pearl", w: 58, x: 108, r: -2, dur: 6.5, delay: -2 },
];
const LEFT_BALLOONS = [
  { k: "Blue", w: 50, x: 0, r: -5, dur: 7.5, delay: -2 }, { k: "Gold", w: 56, x: 38, r: 5, dur: 6.8, delay: -4 },
];

const REDUCED = "(prefers-reduced-motion: reduce)";

export default function NewYearHero() {
  const root = useRef(null);
  const [gl, setGl] = useState(false); // true once the 3D scene is on screen and the 2D fallback can go
  const [glShown, setGlShown] = useState(false);

  // cursor parallax: lerps --mx/--my on the section; runs only while the cursor moves
  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia(REDUCED).matches) return;
    let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
    const loop = () => {
      cx += (tx - cx) * 0.06; cy += (ty - cy) * 0.06;
      el.style.setProperty("--mx", cx.toFixed(3)); el.style.setProperty("--my", cy.toFixed(3));
      raf = Math.abs(tx - cx) > 0.002 || Math.abs(ty - cy) > 0.002 ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
    const move = (e) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2; ty = ((e.clientY - r.top) / r.height - 0.5) * 2; kick();
    };
    const leave = () => { tx = 0; ty = 0; kick(); };
    el.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerleave", leave);
    return () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); cancelAnimationFrame(raf); };
  }, []);

  const BTN =
    "inline-flex items-center justify-center gap-2 border-[3px] px-6 py-3 text-[15px] font-bold transition hover:translate-x-[3px] hover:translate-y-[3px] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-heaven";

  return (
    <section ref={root} className={`${s.root} relative isolate overflow-hidden border-b-[3px] border-champion bg-champion text-white`}>
      <Defs />

      {/* 3D scene (WebGL). Fades in over the 2D scene below, which is the fallback if WebGL is unavailable or reduced motion is set */}
      <div className={`absolute inset-0 z-[6] transition-opacity duration-700 ${glShown ? "opacity-100" : "opacity-0"}`}>
        <NewYearScene onReady={() => { setGlShown(true); setTimeout(() => setGl(true), 800); }} />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#030b34]/85 via-[#030b34]/45 to-transparent" />
      </div>

      {!gl && (<>
      {/* sky: stage lights, stars, fireworks, then the skyline */}
      <div className={s.sky} aria-hidden="true">
        <i className={s.beam} style={{ left: "52%" }} />
        {STARS.map(([x, y, z], i) => <i key={i} className={s.star} style={{ left: `${x}%`, top: `${y}%`, width: z, height: z, animationDelay: `-${(i * 0.9) % 4}s` }} />)}
        <Burst x={76} y={30} size={190} color="#f0c24d" delay={0} />
      </div>
      <City />

      {/* champagne and balloons */}
      <Flutes />
      <Cluster style={{ right: "2%", width: 200 }} items={RIGHT_BALLOONS} />

      {/* top decorations: bunting + string lights, streamers, hanging pieces */}
      <div className={`${s.bunting} ${s.buntingL}`} style={{ width: "100%" }}><Bunting seed={7} /></div>
      {HANG.map((h, i) => (
        <div key={i} className={`${s.hang} ${h.sm ? s.hideSm : ""}`} style={{ left: `${h.x}%`, "--d": h.d }} aria-hidden="true">
          <div className={s.swing} style={{ "--dur": `${h.dur}s`, "--delay": `${h.delay}s`, "--amp": h.amp, "--len": `${h.len}px`, "--s": h.size }}>
            <i className={s.string} />
            <span className={s.thing}>{h.t === "disco" ? <Disco /> : <StarOrn silver={h.silver} />}</span>
          </div>
        </div>
      ))}

      {/* gold glitter rising all the time, confetti only now and then */}
      <div className={s.fall} aria-hidden="true">
        {SPARKS.map((p, i) => (
          <span key={i} className={`${s.spark} ${i % 3 === 2 ? s.hideSm : ""}`} style={{ left: `${p.left}%`, width: p.size, height: p.size, "--dx": `${p.dx}px`, animationDuration: `${p.dur}s`, animationDelay: `-${p.delay}s` }} />
        ))}
      </div>

      </>)}

      {/* copy */}
      <Container className="relative z-20 pb-[15rem] pt-32 sm:pt-36 lg:min-h-[720px] lg:pb-24 lg:pt-44">
        <div className="max-w-xl lg:max-w-[34rem]">
          <h1 className="relative font-display !text-white">
            <span className="pointer-events-none absolute -top-8 left-4 z-10 block w-11 rotate-[8deg] drop-shadow-[0_3px_4px_rgba(0,10,50,.45)] sm:-top-10 sm:left-6 sm:w-14 xl:-top-12 xl:left-7 xl:w-[4.1rem]" aria-hidden="true"><PartyHat /></span>
            <span className={s.line}>
              <span style={{ "--i": 0 }} className={`${script.className} block pl-1 pt-2 text-[3.1rem] leading-[1.15] drop-shadow-[0_3px_14px_rgba(0,20,100,.55)] sm:text-[4.2rem] xl:text-[5rem]`}>Hello, 2027!</span>
            </span>
            <span className="mt-3 block text-[1.85rem] leading-[1.14] tracking-tight sm:text-[2.3rem] lg:text-[2.7rem]">
              <span className={s.line}><span style={{ "--i": 1 }}>A New Year.</span></span>
              <span className={s.line}><span style={{ "--i": 2 }}>A New Chapter.</span></span>
              <span className={s.line}><span style={{ "--i": 3 }}><span className={s.gold}>New Possibilities.</span></span></span>
            </span>
          </h1>

          <p className="mt-6 max-w-md animate-rise text-base leading-relaxed text-white/90 [animation-delay:700ms] sm:text-lg">
            Let&apos;s make 2027 a year of meaningful business growth.
          </p>

          <div className="mt-8 flex animate-rise flex-col gap-4 [animation-delay:820ms] sm:flex-row">
            <Link href="/contact" className={`${BTN} border-white bg-[#F0C24D] text-champion shadow-[5px_5px_0_0_#0F42C0] hover:shadow-[2px_2px_0_0_#0F42C0]`}>
              Let&apos;s Grow Together <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/solution" className={`${BTN} border-white/85 bg-white/5 text-white shadow-[5px_5px_0_0_#0F42C0] hover:bg-white/15 hover:shadow-[2px_2px_0_0_#0F42C0]`}>
              Explore Our Services
            </Link>
          </div>
        </div>
      </Container>
    </section>
  );
}
