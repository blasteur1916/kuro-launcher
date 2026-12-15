import { Package } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { CorbelSwitch } from "../components/SettingsView";
import { BUILTIN_PLUGINS } from "./builtin";
import { setBuiltinEnabled, usePluginRegistry } from "./host";

/** Settings → Plugins: plugins that ship with Kuro (on by default). */
export function BuiltinPluginsPanel() {
  const { pick } = useI18n();
  const registry = usePluginRegistry();

  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
      <div className="flex items-start gap-4 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
          <Package className="w-5 h-5 text-white/80" strokeWidth={1.75} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white">
            {pick("Plugins intégrés", "Built-in plugins", "Plugins integrados", "Integrierte Plugins", "Wbudowane pluginy")}
          </div>
          <div className="text-xs text-white/50 mt-0.5 max-w-2xl">
            {pick(
              "Livrés avec Kuro et activés par défaut. Désactivez ceux dont vous n'avez pas besoin.",
              "Shipped with Kuro and on by default. Turn off the ones you don't need.",
              "Incluidos con Kuro y activados por defecto. Desactiva los que no necesites.",
              "Werden mit Kuro geliefert und sind standardmäßig an. Schalte aus, was du nicht brauchst.",
              "Dostarczane z Kuro i domyślnie włączone. Wyłącz te, których nie potrzebujesz."
            )}
          </div>
        </div>
      </div>

      {BUILTIN_PLUGINS.map((p) => {
        const enabled = !registry.builtinOff.includes(p.id);
        const err = enabled ? registry.errors[p.id] : undefined;
        const settings = enabled ? registry.settings.filter((s) => s.pluginId === p.id) : [];
        return (
          <div key={p.id} className="border-t border-white/10 pt-5 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-white">{p.name}</span>
                  <span className="text-[11px] text-white/40 tabular-nums">v{p.version}</span>
                </div>
                <div className="text-xs text-white/50 mt-1 max-w-xl">{p.description}</div>
                {err && <div className="text-xs text-amber-300 mt-1.5 break-words">{err}</div>}
              </div>
              <CorbelSwitch on={enabled} label={p.name} onChange={(next) => void setBuiltinEnabled(p.id, next)} />
            </div>
            {settings.map(({ component: Settings }, i) => (
              <div key={i} className="rounded-xl bg-white/[0.04] p-4">
                <Settings />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
