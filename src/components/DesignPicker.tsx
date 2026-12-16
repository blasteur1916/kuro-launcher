import { Check } from "lucide-react";
import type { UiDesign } from "../lib/uiDesign";
import { useI18n } from "../lib/i18n";

/** Small sketch of each layout, so the choice is visual. */
function Sketch({ design }: { design: UiDesign }) {
  if (design === "classic") {
    return (
      <div className="relative h-24 rounded-lg bg-gradient-to-br from-zinc-700 to-zinc-900 overflow-hidden">
        <div className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-14 rounded-full bg-black/80" />
        <div className="absolute right-2 top-2 flex gap-1">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="w-3 h-4 rounded-sm bg-white/40" />
          ))}
        </div>
        <div className="absolute left-8 top-1/2 -translate-y-1/2 flex flex-col gap-1.5">
          <div className="w-16 h-2.5 rounded bg-white/80" />
          <div className="w-10 h-1.5 rounded bg-white/40" />
          <div className="w-9 h-3.5 rounded-full bg-white mt-1" />
        </div>
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex flex-col gap-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="w-2.5 h-2.5 rounded-full bg-white/35" />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="relative h-24 rounded-lg bg-gradient-to-br from-zinc-700 to-zinc-900 overflow-hidden">
      <div className="absolute left-2 top-2 flex gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-1.5 rounded ${i === 0 ? "w-5 bg-white" : "w-4 bg-white/40"}`} />
        ))}
      </div>
      <div className="absolute left-2 bottom-9 flex flex-col gap-1">
        <div className="w-16 h-2.5 rounded bg-white/80" />
        <div className="w-9 h-3.5 rounded-full bg-white mt-0.5" />
      </div>
      <div className="absolute left-2 right-2 bottom-2 flex gap-1">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex-1 h-5 rounded-sm bg-white/35" />
        ))}
      </div>
    </div>
  );
}

/** Switch between the 2.x design and the classic 1.x one. */
export function DesignPicker({ value, onChange }: { value: UiDesign; onChange: (d: UiDesign) => void }) {
  const { pick } = useI18n();
  const options: { id: UiDesign; title: string; text: string }[] = [
    {
      id: "modern",
      title: pick("Nouveau design", "New design", "Nuevo diseño", "Neues Design", "Nowy wygląd"),
      text: pick(
        "Menu en haut, jeux en grand en bas de l'accueil.",
        "Menu at the top, big game covers along the bottom of Home.",
        "Menú arriba, portadas grandes abajo en el inicio.",
        "Menü oben, große Cover unten auf der Startseite.",
        "Menu u góry, duże okładki na dole strony głównej."
      ),
    },
    {
      id: "classic",
      title: pick("Design classique", "Classic design", "Diseño clásico", "Klassisches Design", "Klasyczny wygląd"),
      text: pick(
        "L'ancien Kuro : barre à gauche, jeux rapides en haut à droite, amis à droite.",
        "The old Kuro: left dock, quick games top right, friends on the right.",
        "El Kuro de antes: barra a la izquierda, juegos rápidos arriba a la derecha, amigos a la derecha.",
        "Das alte Kuro: Leiste links, Schnellstart oben rechts, Freunde rechts.",
        "Stary Kuro: pasek po lewej, szybkie gry w prawym górnym rogu, znajomi po prawej."
      ),
    },
  ];
  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
        {pick("Design de l'interface", "Interface design", "Diseño de la interfaz", "Oberflächendesign", "Wygląd interfejsu")}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {options.map((o) => {
          const active = value === o.id;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => onChange(o.id)}
              aria-pressed={active}
              className={`text-left rounded-xl p-3 transition-colors ${active ? "bg-white/[0.12] ring-2 ring-white" : "bg-white/[0.04] hover:bg-white/[0.08]"}`}
            >
              <Sketch design={o.id} />
              <div className="mt-3 flex items-center gap-2 text-sm font-semibold text-white">
                {o.title}
                {active && <Check className="w-4 h-4" />}
              </div>
              <div className="mt-0.5 text-xs text-white/50">{o.text}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
