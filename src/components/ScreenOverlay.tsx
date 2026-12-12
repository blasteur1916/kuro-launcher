import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Bookmark, Camera, Link2, Sparkles } from "lucide-react";
import type { OverlayToastPayload } from "../types";
import { api } from "../lib/tauri";
import { ClipIcon } from "./BrandLogo";

export function ScreenOverlay() {
  const [toast, setToast] = useState<OverlayToastPayload | null>(null);
  const [progress, setProgress] = useState(100);

  useEffect(() => {
    void api
      .getLatestOverlayToast()
      .then((initial) => {
        if (initial) setToast(initial);
      })
      .catch(() => {});

    const unlistenPromise = listen<OverlayToastPayload>("overlay-toast", (event) => {
      setToast(event.payload);
      setProgress(100);
    });

    return () => {
      void unlistenPromise.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    setProgress(100);
    const raf = requestAnimationFrame(() => setProgress(0));
    return () => cancelAnimationFrame(raf);
  }, [toast?.id]);

  if (!toast) {
    return null;
  }

  const icon = () => {
    const cls = "w-4 h-4";
    if (toast.kind === "autoclip") return <Sparkles className={cls} strokeWidth={2} />;
    if (toast.kind === "screenshot") return <Camera className={cls} strokeWidth={2} />;
    if (toast.kind === "bookmark") return <Bookmark className={cls} strokeWidth={2} />;
    if (toast.kind === "share") return <Link2 className={cls} strokeWidth={2} />;
    return <ClipIcon className={cls} />;
  };

  // The window is small and transparent: no shadow or border (they get cut
  // off at its edges), the card itself fills it.
  return (
    <div className="w-screen h-screen bg-transparent p-1.5 pointer-events-none select-none">
      <div
        key={toast.id}
        className="kuro-overlay-in relative h-full w-full overflow-hidden rounded-[20px] bg-zinc-900 pl-3 pr-4 flex items-center gap-3"
      >
        <div className="w-9 h-9 rounded-full bg-white text-zinc-950 flex items-center justify-center shrink-0">
          {icon()}
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-white truncate">{toast.title}</div>
          {toast.subtitle && <div className="text-[11px] text-white/45 truncate mt-0.5">{toast.subtitle}</div>}
        </div>

        {/* Time left: a short, discreet line inside the card */}
        <div className="absolute left-4 right-4 bottom-2 h-[2px] rounded-full bg-white/[0.06] overflow-hidden">
          <div
            className="h-full rounded-full bg-white/30"
            style={{
              width: `${progress}%`,
              transition: `width ${toast.duration_ms}ms linear`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
