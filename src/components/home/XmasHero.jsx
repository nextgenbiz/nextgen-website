import Link from "next/link";
import Image from "next/image";
import { Kaushan_Script } from "next/font/google";
import { ArrowRight } from "@/components/ui/icons";

/** Seasonal hero (switched on/off in src/lib/season.js). The regular HomeHero is untouched. */
const script = Kaushan_Script({ weight: "400", subsets: ["latin"], display: "swap" });

// Tree light positions, in % of the 1600x900 scene image: [x, y]
const LIGHTS = [
  [62, 42], [64.4, 45.3], [67.2, 43.9], [70, 42.4], [72.8, 46.7], [75, 45.3], [60.2, 51.3], [59.7, 57.8],
  [59.2, 66.1], [60.5, 66.4], [64.4, 68.6], [68.1, 71.1], [71.4, 72.5], [75.3, 69.4], [76.6, 67.2], [81.6, 72.2],
  [55.5, 75.5], [57.8, 80.2], [61.2, 78.3], [64.7, 83.1], [66.9, 80.2], [76.9, 81.7], [80.6, 80.5], [83.1, 76.7],
  [68, 32.2], [72.5, 36.7], [70.3, 28.3], [65, 33.3],
];

// Snowfall: [left %, size px, fall seconds, start offset seconds, opacity]
const SNOW = Array.from({ length: 26 }, (_, i) => [
  (i * 37) % 100,
  10 + ((i * 7) % 5) * 4,
  9 + ((i * 5) % 8) * 1.6,
  (i * 1.9) % 14,
  0.45 + ((i * 3) % 5) * 0.12,
]);

export default function XmasHero() {
  return (
    <section className="relative overflow-hidden border-b-[3px] border-champion bg-[#0a3380] [background-image:radial-gradient(ellipse_at_68%_45%,rgba(40,100,230,.6),transparent_60%),linear-gradient(180deg,#05245a_0%,#0a3380_45%,#134a98_78%,#2d5aa8_100%)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {SNOW.map(([left, size, dur, delay, o], i) => (
          <span key={i} className="snowflake" style={{ left: `${left}%`, fontSize: size, opacity: o, color: "#fff", animationDuration: `${dur}s`, animationDelay: `-${delay}s` }}>
            ❄
          </span>
        ))}
      </div>

      <div className="relative mx-auto max-w-[1600px]">
        {/* copy */}
        <div className="relative z-10 px-5 pb-4 pt-28 text-white sm:px-8 lg:absolute lg:inset-y-0 lg:left-0 lg:flex lg:w-[56%] lg:flex-col lg:justify-center lg:px-12 lg:pb-0 lg:pt-16 xl:px-16">
          <p className="animate-rise text-2xl font-medium sm:text-3xl lg:text-[2.1rem]">New beginnings for a</p>
          <div className="relative mt-14 animate-rise [animation-delay:80ms] sm:mt-16">
            {/* hat is worn on the C: brim overlaps its top curve, tilted like it is sitting on it */}
            <Image src="/xmas/santa-hat.png" alt="" aria-hidden="true" width={189} height={117} className="pointer-events-none absolute -top-5 left-2 z-10 w-24 -rotate-[11deg] drop-shadow-[0_4px_6px_rgba(0,10,50,.4)] sm:-top-7 sm:left-5 sm:w-32 lg:-top-8" />
            <h1 className={`${script.className} !text-white text-[4.6rem] leading-[1.1] [text-shadow:0_4px_24px_rgba(0,25,110,.55)] sm:text-[6.5rem] xl:text-[8.5rem]`}>Christmas</h1>
          </div>
          <p className="animate-rise text-xl font-medium [animation-delay:160ms] sm:text-2xl lg:text-[1.7rem]">filled with bigger dreams</p>
          <span aria-hidden="true" className="mt-2 block h-[3px] w-56 rounded-full bg-gradient-to-r from-[#E9B949] to-transparent sm:w-72" />
          <p className="mt-8 max-w-md animate-rise text-base leading-relaxed text-white/90 [animation-delay:240ms] sm:text-lg">
            Let&apos;s grow your business together —<strong className="block">this festive season and beyond.</strong>
          </p>
          <div className="mt-7 animate-rise [animation-delay:320ms]">
            <Link href="/contact" className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-[15px] font-bold text-champion shadow-lg transition hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-heaven">
              Get in touch <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {/* scene: on phones it is cropped to the tree, on desktop it fills the box exactly */}
        <div className="relative aspect-[4/3] overflow-hidden lg:aspect-[16/9]">
          <div className="absolute right-0 top-0 aspect-[16/9] h-full">
            <Image src="/xmas/hero-scene.webp" alt="Santa beside a lit Christmas tree with a Grow Together sign and gifts" fill priority sizes="(min-width: 1600px) 1600px, 100vw" className="object-contain" />
            <span aria-hidden="true" className="xmas-star" />
            {LIGHTS.map(([x, y], i) => (
              <span
                key={i}
                aria-hidden="true"
                className="xmas-light"
                style={{ left: `${x}%`, top: `${y}%`, animationDuration: `${1.1 + (i % 5) * 0.35}s`, animationDelay: `-${(i * 0.37) % 2.4}s` }}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
