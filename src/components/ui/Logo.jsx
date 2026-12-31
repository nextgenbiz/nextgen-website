import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { XMAS } from "@/lib/season";

// Guideline: never smaller than 120px wide on screen; keep proportions; use the
// white version on dark / Impact Blue backgrounds.
export default function Logo({ variant = "color", className, priority = false, linked = true, width = 150 }) {
  // The full-colour logo is the Christmas version while XMAS is on (src/lib/season.js).
  const sources = {
    white: { src: "/brand/logo-white.png", w: 1800, h: 523 },
    champion: { src: "/brand/logo-champion.png", w: 1800, h: 523 },
    color: XMAS ? { src: "/brand/logo-xmas.png", w: 1042, h: 377 } : { src: "/brand/logo.png", w: 1800, h: 523 },
  };
  const { src, w, h } = sources[variant] ?? sources.color;
  const img = (
    <Image
      src={src}
      alt="Nextgen Group of Companies"
      width={w}
      height={h}
      priority={priority}
      sizes={`${width}px`}
      style={{ width, height: "auto" }}
      className={cn("select-none", className)}
    />
  );
  if (!linked) return img;
  return (
    <Link href="/" aria-label="Nextgen home" className="inline-block">
      {img}
    </Link>
  );
}
