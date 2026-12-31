"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { Kaushan_Script } from "next/font/google";
import { ArrowRight } from "@/components/ui/icons";
import { Container } from "@/components/ui/Section";
import NewYearScene from "./NewYearScene";
import s from "./NewYearHero.module.css";

/**
 * New Year 2027 hero. Switch it on/off with NEW_YEAR in src/lib/season.js (HomeHero is the normal hero).
 *
 * The copy is plain HTML. Behind it sits a static dawn sky (first paint; it gains a skyline when WebGL is
 * unavailable), and NewYearScene fades in over that. The scene never receives pointer events: this
 * component forwards them, so links, buttons, text selection and scrolling keep working normally.
 */

const script = Kaushan_Script({ weight: "400", subsets: ["latin"], display: "swap" });

function PartyHat() {
  return (
    <svg viewBox="0 0 70 86" aria-hidden="true">
      <defs>
        <radialGradient id="nyGold" cx="0.35" cy="0.3" r="0.85"><stop offset="0" stopColor="#fff3c2" /><stop offset="0.45" stopColor="#f0c24d" /><stop offset="1" stopColor="#a8741a" /></radialGradient>
        <linearGradient id="nyGoldL" x1="0" y1="0" x2="0.7" y2="1"><stop offset="0" stopColor="#fff3c2" /><stop offset="0.5" stopColor="#e8b93f" /><stop offset="1" stopColor="#a8741a" /></linearGradient>
        <clipPath id="nyHatClip"><path d="M35 6 L63 74 Q35 84 7 74Z" /></clipPath>
      </defs>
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

/* static skyline: deterministic, so server and browser render the same markup */
const SKYLINE = (() => {
  let seed = 11;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const out = [];
  for (let x = -20; x < 1450;) {
    const w = 52 + Math.floor(r() * 46), h = 50 + Math.floor(r() * 50 + (x > 620 ? r() * 90 : 0)), wins = [];
    for (let cx = x + 10; cx < x + w - 10; cx += 13) for (let cy = 242 - h; cy < 222; cy += 18) if (x > 620 && r() < 0.16) wins.push([cx, cy]);
    out.push({ x, w, h, wins });
    x += w + 3;
  }
  return out;
})();

function StaticScene({ city }) {
  return (
    <div className={s.night} aria-hidden="true">
      {city && <svg className={s.city} viewBox="0 0 1440 250" preserveAspectRatio="xMidYMax slice">
        {SKYLINE.map((b) => (
          <g key={b.x}>
            <rect x={b.x} y={230 - b.h} width={b.w} height={b.h + 20} fill="#071447" />
            {b.wins.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="5" height="7" fill="#ffcf7a" opacity="0.8" />)}
          </g>
        ))}
        <rect x="0" y="230" width="1440" height="20" fill="#040c36" />
      </svg>}
    </div>
  );
}

/* short-lived paper pieces thrown from the hat; each one removes itself */
const PAPER = ["#F0C24D", "#FFFFFF", "#7A9FF9", "#0F42C0", "#FFE9A8"];
function throwConfetti(layer, from) {
  if (!layer || layer.childElementCount > 120) return;
  const a = layer.getBoundingClientRect(), b = from.getBoundingClientRect();
  const x = b.left - a.left + b.width / 2, y = b.top - a.top + b.height * 0.25;
  for (let i = 0; i < 40; i++) {
    const el = document.createElement("i"), w = 5 + Math.random() * 5;
    el.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${w * (0.5 + Math.random())}px;background:${PAPER[i % 5]};border-radius:${i % 4 ? 1 : 9}px`;
    layer.appendChild(el);
    const dx = (Math.random() - 0.5) * 320, rise = 20 + Math.random() * 90, fall = 160 + Math.random() * 220, spin = (Math.random() - 0.5) * 1400;
    const at = (k, dy, turn) => `translate(${dx * k}px, ${dy}px) rotate(${spin * turn}deg) rotateX(${spin * turn * 1.3}deg)`;
    el.animate(
      [
        { transform: at(0, 0, 0), opacity: 1, easing: "cubic-bezier(.1,.7,.3,1)" },
        { transform: at(0.65, -rise, 0.35), opacity: 1, offset: 0.28, easing: "cubic-bezier(.5,.1,.8,.8)" },
        { transform: at(0.95, fall * 0.7, 0.8), opacity: 1, offset: 0.8 },
        { transform: at(1, fall, 1), opacity: 0 },
      ],
      { duration: 1700 + Math.random() * 1100, fill: "forwards" }
    ).onfinish = () => el.remove();
  }
}

const BTN =
  "inline-flex items-center justify-center gap-2 border-[3px] px-6 py-3 text-[15px] font-bold transition hover:translate-x-[3px] hover:translate-y-[3px] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-heaven";

export default function NewYearHero() {
  const scene = useRef(null);
  const hat = useRef(null);
  const paper = useRef(null);
  const [live, setLive] = useState(false);
  const [failed, setFailed] = useState(false); // no WebGL: show the static skyline
  const onReady = useCallback((api) => { scene.current = api; setLive(true); }, []);

  // a click on the sky launches a firework; clicks on copy, links and buttons, or ending a text selection, do not
  const onClick = (e) => {
    if (e.target.closest("a,button,h1,p") || window.getSelection()?.toString()) return;
    scene.current?.launch(e.clientX, e.clientY);
  };

  const celebrate = () => {
    const el = hat.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    throwConfetti(paper.current, el);
    el.firstElementChild.animate(
      [
        { transform: "none", easing: "ease-out" },
        { transform: "translateY(6%) scale(1.1, .86)", offset: 0.12, easing: "cubic-bezier(.2,.8,.4,1)" },
        { transform: "translateY(-55%) rotate(-16deg)", offset: 0.45, easing: "cubic-bezier(.6,0,.8,.4)" },
        { transform: "translateY(4%) scale(1.08, .9)", offset: 0.78, easing: "ease-out" },
        { transform: "none" },
      ],
      { duration: 850 }
    );
  };

  return (
    <section
      className="relative isolate overflow-hidden border-b-[3px] border-champion bg-champion text-white"
      onPointerMove={(e) => scene.current?.pointer(e.clientX, e.clientY, e.pointerType)}
      onPointerLeave={() => scene.current?.leave()}
      onClick={onClick}
    >
      <StaticScene city={failed} />
      <div className={`pointer-events-none absolute inset-0 transition-opacity duration-1000 ${live ? "opacity-100" : "opacity-0"}`}>
        <NewYearScene onReady={onReady} onFail={() => setFailed(true)} />
      </div>
      <div className={s.shade} aria-hidden="true" />
      <div ref={paper} className="pointer-events-none absolute inset-0 z-30 overflow-hidden" aria-hidden="true" />

      <Container className="relative z-20 pb-[19rem] pt-32 sm:pt-36 lg:min-h-[720px] lg:pb-24 lg:pt-44">
        <div className="relative max-w-xl lg:max-w-[34rem]">
          <button
            ref={hat} type="button" onClick={celebrate} aria-label="Throw some confetti"
            className={`${s.hat} absolute -top-8 left-4 z-10 block w-11 rotate-[8deg] drop-shadow-[0_3px_4px_rgba(0,10,50,.45)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-heaven sm:-top-10 sm:left-6 sm:w-14 xl:-top-12 xl:left-7 xl:w-[4.1rem]`}
          >
            <PartyHat />
          </button>
          <h1 className="font-display !text-white">
            <span className={s.line}>
              <span style={{ "--i": 0 }} className={`${script.className} block pl-1 pt-2 text-[3.1rem] leading-[1.15] sm:text-[4.2rem] xl:text-[5rem]`}>Hello, 2027!</span>
            </span>
            <span className="mt-3 block text-[1.85rem] leading-[1.14] tracking-tight sm:text-[2.3rem] lg:text-[2.7rem]">
              <span className={s.line}><span style={{ "--i": 1 }}>A New Year.</span></span>
              <span className={s.line}><span style={{ "--i": 2 }}>A New Chapter.</span></span>
              <span className={s.line}><span style={{ "--i": 3 }}><span className={s.gold}>New Possibilities.</span></span></span>
            </span>
          </h1>

          <p className="mt-6 max-w-md animate-rise text-base leading-relaxed text-white/90 [animation-delay:950ms] sm:text-lg">
            Let&apos;s make 2027 a year of meaningful business growth.
          </p>

          <div className="mt-8 flex flex-col gap-4 sm:flex-row">
            <div className="flex animate-rise flex-col [animation-delay:1100ms]">
              <Link
                href="/contact"
                onPointerEnter={(e) => { if (e.pointerType !== "touch") scene.current?.behindCity(); }}
                className={`${BTN} border-white bg-[#F0C24D] text-champion shadow-[5px_5px_0_0_#0F42C0] hover:shadow-[2px_2px_0_0_#0F42C0]`}
              >
                Let&apos;s Grow Together <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="flex animate-rise flex-col [animation-delay:1250ms]">
              <Link href="/solution" className={`${BTN} border-white/85 bg-[#06123f]/60 text-white shadow-[5px_5px_0_0_#0F42C0] hover:bg-[#0F42C0]/60 hover:shadow-[2px_2px_0_0_#0F42C0]`}>
                Explore Our Services
              </Link>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
