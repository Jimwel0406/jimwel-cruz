import Image from "next/image";
import { useEffect, useRef, useState } from "react";

const LIVE_QUERY =
  "(min-width: 1024px) and (prefers-reduced-motion: no-preference)";

/**
 * The logo "J." as a glossy object with light moving across it. Phones, tablets
 * and visitors who prefer reduced motion keep the still; large screens swap to
 * the live version, which starts in the same pose.
 */
export default function HeroLetter() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const query = window.matchMedia(LIVE_QUERY);
    let stop: (() => void) | undefined;
    let run = 0;

    const start = async () => {
      const id = ++run;
      const [THREE, { createLetterScene }] = await Promise.all([
        import("three"),
        import("@/lib/letterScene"),
      ]);
      if (id !== run) return;

      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      } catch {
        return; // no WebGL: the still stays
      }
      const canvas = renderer.domElement;
      canvas.style.cssText = "display:block;width:100%;height:100%";
      host.appendChild(canvas);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

      const letter = createLetterScene(THREE, renderer);
      let seconds = 0;
      let last = 0;
      const draw = (now: number) => {
        // a paused tab or a scroll away must not make the light jump
        if (last) seconds += Math.min((now - last) / 1000, 0.05);
        last = now;
        letter.pose(seconds);
        renderer.render(letter.scene, letter.camera);
      };

      const resize = new ResizeObserver(() => {
        const size = host.clientWidth;
        if (!size) return;
        renderer.setSize(size, size, false);
        letter.pose(seconds);
        renderer.render(letter.scene, letter.camera);
        setLive(true);
      });
      resize.observe(host);

      const view = new IntersectionObserver(([entry]) => {
        last = 0;
        renderer.setAnimationLoop(entry?.isIntersecting ? draw : null);
      });
      view.observe(host);

      const onLost = () => setLive(false);
      canvas.addEventListener("webglcontextlost", onLost);

      stop = () => {
        canvas.removeEventListener("webglcontextlost", onLost);
        resize.disconnect();
        view.disconnect();
        renderer.setAnimationLoop(null);
        letter.dispose();
        renderer.dispose();
        canvas.remove();
        setLive(false);
      };
    };

    const sync = () => {
      run++;
      stop?.();
      stop = undefined;
      if (query.matches) void start();
    };
    sync();
    query.addEventListener("change", sync);

    return () => {
      run++;
      query.removeEventListener("change", sync);
      stop?.();
    };
  }, []);

  return (
    <div aria-hidden="true" className="relative aspect-square w-full">
      <Image
        src="/assets/hero-j.webp"
        alt=""
        fill
        sizes="(min-width: 1024px) 640px, (min-width: 768px) 440px, 100vw"
        quality={90}
        priority
        draggable={false}
        className={live ? "invisible" : ""}
      />
      <div
        ref={hostRef}
        className={`absolute inset-0 ${live ? "" : "invisible"}`}
      />
    </div>
  );
}
