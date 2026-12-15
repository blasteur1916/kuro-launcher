import { useEffect, useState } from "react";
import { FolderOpen, Hammer, Puzzle, RefreshCw, TriangleAlert } from "lucide-react";
import type { UserPluginInfo } from "../types";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { CorbelSwitch } from "../components/SettingsView";
import { syncPlugins, usePluginRegistry } from "./host";

/** Settings → Plugins: JavaScript plugins from the user's plugins folder. */
export function CommunityPluginsPanel() {
  const { pick } = useI18n();
  const registry = usePluginRegistry();
  const [plugins, setPlugins] = useState<UserPluginInfo[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Plugin id → cargo output of the last build.
  const [buildLog, setBuildLog] = useState<Record<string, { ok: boolean; text: string }>>({});

  const refresh = async (reload: boolean) => {
    setBusy("*");
    setError(null);
    try {
      setPlugins(await api.listUserPlugins());
      await syncPlugins(reload);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    void refresh(false);
  }, []);

  const toggle = async (p: UserPluginInfo, enabled: boolean) => {
    setBusy(p.id);
    setError(null);
    try {
      setPlugins(await api.setUserPluginEnabled(p.id, enabled));
      await syncPlugins();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(null);
    }
  };

  const build = async (p: UserPluginInfo) => {
    setBusy(`build:${p.id}`);
    try {
      const text = await api.buildNativePlugin(p.id);
      setBuildLog((l) => ({ ...l, [p.id]: { ok: true, text } }));
    } catch (err) {
      setBuildLog((l) => ({ ...l, [p.id]: { ok: false, text: String(err) } }));
    } finally {
      setPlugins(await api.listUserPlugins().catch(() => plugins));
      setBusy(null);
    }
  };

  const button =
    "h-8 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white/80 inline-flex items-center gap-1.5 transition disabled:opacity-50";

  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
            <Puzzle className="w-5 h-5 text-white/80" strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white">
              {pick("Plugins communautaires", "Community plugins", "Plugins de la comunidad", "Community-Plugins", "Pluginy społeczności")}
            </div>
            <div className="text-xs text-white/50 mt-0.5 max-w-2xl">
              {pick(
                "Ajoutent des onglets, des réglages ou un tout nouveau look. Déposez un dossier de plugin dans le dossier des plugins puis activez-le ici.",
                "Add tabs, settings or a whole new look. Drop a plugin folder into the plugins folder, then turn it on here.",
                "Añaden pestañas, ajustes o un aspecto totalmente nuevo. Copia la carpeta del plugin en la carpeta de plugins y actívalo aquí.",
                "Fügen Tabs, Einstellungen oder einen ganz neuen Look hinzu. Lege einen Plugin-Ordner in den Plugin-Ordner und aktiviere ihn hier.",
                "Dodają karty, ustawienia albo zupełnie nowy wygląd. Wrzuć folder pluginu do folderu pluginów i włącz go tutaj."
              )}
            </div>
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          <button type="button" className={button} onClick={() => void api.openUserPluginsFolder().catch((e) => setError(String(e)))}>
            <FolderOpen className="w-3.5 h-3.5" />
            {pick("Dossier", "Folder", "Carpeta", "Ordner", "Folder")}
          </button>
          <button type="button" className={button} disabled={busy !== null} onClick={() => void refresh(true)}>
            <RefreshCw className={`w-3.5 h-3.5 ${busy === "*" ? "animate-spin" : ""}`} />
            {pick("Recharger", "Reload", "Recargar", "Neu laden", "Przeładuj")}
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-xl bg-amber-400/[0.08] px-3.5 py-2.5 text-[11px] text-amber-200/80">
        <TriangleAlert className="w-3.5 h-3.5 mt-px shrink-0" />
        {pick(
          "Un plugin s'exécute avec les mêmes droits que Kuro. N'activez que ceux dont vous avez lu le code ou en qui vous avez confiance.",
          "A plugin runs with the same rights as Kuro. Only turn on plugins whose code you have read or whose author you trust.",
          "Un plugin se ejecuta con los mismos permisos que Kuro. Activa solo los que hayas revisado o cuyo autor sea de confianza.",
          "Ein Plugin läuft mit denselben Rechten wie Kuro. Aktiviere nur Plugins, deren Code du kennst oder deren Autor du vertraust.",
          "Plugin działa z tymi samymi uprawnieniami co Kuro. Włączaj tylko te, których kod przejrzałeś lub których autorowi ufasz."
        )}
      </div>

      {plugins?.length === 0 && (
        <div className="text-xs text-white/45">
          {pick(
            "Aucun plugin installé. Guide de création : docs/plugins dans le dépôt Kuro.",
            "No plugins installed. Writing one: see docs/plugins in the Kuro repository.",
            "No hay plugins instalados. Para crear uno: docs/plugins en el repositorio de Kuro.",
            "Keine Plugins installiert. Eigene schreiben: docs/plugins im Kuro-Repository.",
            "Brak zainstalowanych pluginów. Jak napisać własny: docs/plugins w repozytorium Kuro."
          )}
        </div>
      )}

      {plugins?.map((p, idx) => {
        const err = p.error ?? (p.enabled ? registry.errors[p.id] : undefined);
        const settings = p.enabled ? registry.settings.filter((s) => s.pluginId === p.id) : [];
        return (
          <div key={p.id} className={`flex flex-col gap-3 ${idx > 0 ? "border-t border-white/10 pt-5" : ""}`}>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-white">{p.name}</span>
                  {p.version && <span className="text-[11px] text-white/40 tabular-nums">v{p.version}</span>}
                  <span className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[10px] font-medium text-white/60">
                    {p.kind === "overhaul" ? "Overhaul" : pick("Extension", "Extension", "Extensión", "Erweiterung", "Rozszerzenie")}
                  </span>
                </div>
                {p.description && <div className="text-xs text-white/50 mt-1 max-w-xl">{p.description}</div>}
                <div className="text-[11px] text-white/35 mt-1 truncate">
                  {p.author && <>{p.author} · </>}
                  {p.id}
                </div>
                {err && <div className="text-xs text-amber-300 mt-1.5 break-words">{err}</div>}
              </div>
              {!p.error && (
                <div className={busy === p.id ? "pointer-events-none opacity-60" : ""}>
                  <CorbelSwitch on={p.enabled} label={p.name} onChange={(next) => void toggle(p, next)} />
                </div>
              )}
            </div>
            {p.native && (
              <div className="rounded-xl bg-white/[0.04] p-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-white/60">
                    {pick("Code Rust", "Rust code", "Código Rust", "Rust-Code", "Kod Rust")}
                    {" · "}
                    <span className={p.native.built ? "text-emerald-300" : "text-amber-300"}>
                      {p.native.built
                        ? pick("compilé", "built", "compilado", "gebaut", "skompilowany")
                        : pick("pas encore compilé", "not built yet", "sin compilar", "noch nicht gebaut", "jeszcze nie skompilowany")}
                    </span>
                    {p.native.running && <span className="text-white/40"> · {pick("en cours", "running", "en ejecución", "läuft", "działa")}</span>}
                  </div>
                  {p.enabled && (
                    <button type="button" className={button} disabled={busy !== null} onClick={() => void build(p)}>
                      <Hammer className={`w-3.5 h-3.5 ${busy === `build:${p.id}` ? "animate-pulse" : ""}`} />
                      {busy === `build:${p.id}`
                        ? pick("Compilation…", "Building…", "Compilando…", "Wird gebaut…", "Kompilowanie…")
                        : pick("Compiler", "Build", "Compilar", "Bauen", "Skompiluj")}
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-white/35 break-all">{p.native.crate_dir}</div>
                {buildLog[p.id] && (
                  <pre
                    className={`max-h-56 overflow-auto rounded-lg bg-black/40 p-3 text-[11px] leading-relaxed whitespace-pre-wrap ${
                      buildLog[p.id].ok ? "text-white/55" : "text-amber-200"
                    }`}
                  >
                    {buildLog[p.id].text || "OK"}
                  </pre>
                )}
              </div>
            )}
            {settings.map(({ component: Settings }, i) => (
              <div key={i} className="rounded-xl bg-white/[0.04] p-4">
                <Settings />
              </div>
            ))}
          </div>
        );
      })}

      {error && <p className="text-xs text-amber-300">{error}</p>}
    </div>
  );
}
