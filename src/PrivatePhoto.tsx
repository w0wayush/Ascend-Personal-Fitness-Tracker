import { useEffect, useRef, useState } from "react";
import { loadPhoto } from "./model";

/** Loads one private photo from its own record, and only once it is about to be seen. */
export function PrivatePhoto({
  value,
  alt,
  className,
}: {
  value?: string;
  alt: string;
  className?: string;
}) {
  const box = useRef<HTMLSpanElement>(null),
    [src, setSrc] = useState(""),
    [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    setSrc("");
    setMissing(false);
    if (!value || !box.current) return;
    const watch = new IntersectionObserver(
      (seen) => {
        if (!seen.some((e) => e.isIntersecting)) return;
        watch.disconnect();
        loadPhoto(value)
          .then((data) => {
            if (!live) return;
            if (data) setSrc(data);
            else setMissing(true);
          })
          .catch(() => live && setMissing(true));
      },
      { rootMargin: "300px" },
    );
    watch.observe(box.current);
    return () => {
      live = false;
      watch.disconnect();
    };
  }, [value]);
  return (
    <span ref={box} className={"photo " + (className || "")}>
      {src ? (
        <img src={src} alt={alt} />
      ) : (
        missing && (
          <small role="img" aria-label={alt + " could not be loaded"}>
            Photo unavailable
          </small>
        )
      )}
    </span>
  );
}
