import { useCallback, useEffect, useState } from "react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { AlertTriangle, Check, Cpu, FileUp, Loader2, ShieldAlert, Sparkles, Undo2 } from "lucide-react";
import type { Game } from "../types";
import { api, type GameDlssInfo, type GpuDlssStatus } from "../lib/tauri";
import { usePlatformInfo } from "../lib/platformInfo";
import { useI18n } from "../lib/i18n";

/** Games with DLSS 5 built in, and where the toggle is. */
export const OFFICIAL_DLSS5_GAMES: { name: string; where: string }[] = [
  { name: "NBA 2K27", where: "Video Settings → DLSS Neural Rendering" },
  { name: "Hogwarts Legacy", where: "Settings → Graphics → Neural Rendering" },
  { name: "War Thunder", where: "Settings → Graphics → DLSS Neural Rendering" },
  { name: "Where Winds Meet", where: "Settings → Graphics → DLSS 5" },
];

/** GPU / driver line, shared by the settings card and game pages. */
export function useGpuDlss(): GpuDlssStatus | null {
  const [status, setStatus] = useState<GpuDlssStatus | null>(null);
  const platform = usePlatformInfo();
  useEffect(() => {
    if (platform?.os !== "windows") return;
    void api.getGpuDlssStatus().then(setStatus).catch(() => {});
  }, [platform?.os]);
  return status;
}

/** Settings → Performance: what DLSS 5 can do on this PC. */
export function Dlss5Card() {
  const { pick } = useI18n();
  const gpu = useGpuDlss();
  if (!gpu) return null;
  const rtx = gpu.rtx_series;
  return (
    <div className="mt-6 rounded-2xl bg-zinc-900 p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <Sparkles className="w-5 h-5 text-white mt-0.5 shrink-0" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white">DLSS 5</div>
          <p className="mt-1 text-xs text-white/50 leading-relaxed">
            {gpu.gpu ?? pick("Carte graphique inconnue", "Unknown GPU", "GPU desconocida", "Unbekannte GPU", "Nieznana karta")}
            {gpu.driver ? ` · ${pick("pilote", "driver", "controlador", "Treiber", "sterownik")} ${gpu.driver}` : ""}
          </p>
        </div>
      </div>

      <div className="rounded-xl bg-white/[0.04] px-4 py-3 text-sm text-white/80 leading-relaxed">
        {gpu.dlss5_official
          ? pick(
              "DLSS 5 est disponible officiellement sur votre carte. Activez-le dans les réglages des jeux compatibles ci-dessous.",
              "DLSS 5 is officially available on your GPU. Turn it on in the settings of the supported games below.",
              "DLSS 5 está disponible oficialmente en tu GPU. Actívalo en los ajustes de los juegos compatibles.",
              "DLSS 5 ist auf deiner GPU offiziell verfügbar. Aktiviere es in den Einstellungen der unterstützten Spiele.",
              "DLSS 5 jest oficjalnie dostępny na twojej karcie. Włącz go w ustawieniach obsługiwanych gier."
            )
          : gpu.driver_too_old
            ? pick(
                "Votre RTX 50 gère DLSS 5, mais le pilote est trop ancien : installez le pilote 621.14 ou plus récent.",
                "Your RTX 50 supports DLSS 5, but the driver is too old: install driver 621.14 or newer.",
                "Tu RTX 50 admite DLSS 5, pero el controlador es antiguo: instala el 621.14 o posterior.",
                "Deine RTX 50 unterstützt DLSS 5, aber der Treiber ist zu alt: installiere 621.14 oder neuer.",
                "Twoja RTX 50 obsługuje DLSS 5, ale sterownik jest za stary: zainstaluj 621.14 lub nowszy."
              )
            : rtx
              ? pick(
                  `NVIDIA réserve pour l'instant DLSS 5 aux RTX 50 (RTX ${rtx} « plus tard »). Vous pouvez quand même l'activer dans un jeu solo depuis sa page : bouton « Activer DLSS 5 ».`,
                  `NVIDIA keeps DLSS 5 to RTX 50 GPUs for now (RTX ${rtx} "later"). You can still turn it on in a single-player game from its page: "Enable DLSS 5" button.`,
                  `NVIDIA reserva por ahora DLSS 5 a las RTX 50 (RTX ${rtx} "más adelante"). Puedes activarlo en un juego para un jugador desde su página.`,
                  `NVIDIA beschränkt DLSS 5 vorerst auf RTX 50 (RTX ${rtx} „später“). In Einzelspieler-Spielen kannst du es auf der Spielseite aktivieren.`,
                  `NVIDIA na razie ogranicza DLSS 5 do RTX 50 (RTX ${rtx} „później”). W grach jednoosobowych włączysz go na stronie gry.`
                )
              : pick(
                  "DLSS 5 demande une carte NVIDIA RTX.",
                  "DLSS 5 needs an NVIDIA RTX GPU.",
                  "DLSS 5 requiere una GPU NVIDIA RTX.",
                  "DLSS 5 benötigt eine NVIDIA-RTX-GPU.",
                  "DLSS 5 wymaga karty NVIDIA RTX."
                )}
      </div>

      <div>
        <div className="text-xs font-semibold text-white/45 mb-2">
          {pick("Jeux avec DLSS 5 officiel", "Games with official DLSS 5", "Juegos con DLSS 5 oficial", "Spiele mit offiziellem DLSS 5", "Gry z oficjalnym DLSS 5")}
        </div>
        {OFFICIAL_DLSS5_GAMES.map((g) => (
          <div key={g.name} className="flex items-center justify-between gap-4 py-2 border-t border-white/[0.06] first:border-t-0">
            <span className="text-sm text-white/85">{g.name}</span>
            <span className="text-xs text-white/45 text-right">{g.where}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type Picked = { reshade: string | null; addon: string | null; library: string | null };

/** Game page: DLSS in this game, and the DLSS 5 install / removal. */
export function DlssPanel({ game, storeAntiCheat }: { game: Game; storeAntiCheat: boolean }) {
  const { pick } = useI18n();
  const platform = usePlatformInfo();
  const gpu = useGpuDlss();
  const [info, setInfo] = useState<GameDlssInfo | null>(null);
  const [setup, setSetup] = useState(false);
  const [files, setFiles] = useState<Picked>({ reshade: null, addon: null, library: null });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    if (!game.install_dir) return;
    void api.getGameDlssInfo(game.id).then(setInfo).catch(() => setInfo(null));
  }, [game.id, game.install_dir]);
  useEffect(load, [load]);

  if (platform?.os !== "windows" || !info || !info.has_dlss) return null;

  const blocked = info.anti_cheat ?? (storeAntiCheat ? pick("anti-triche (boutique)", "anti-cheat (store page)", "antitrampas (tienda)", "Anti-Cheat (Shop)", "anty-cheat (sklep)") : null);
  const choose = async (key: keyof Picked, name: string, extensions: string[]) => {
    const selected = await openFileDialog({ multiple: false, title: name, filters: [{ name, extensions }] });
    if (typeof selected === "string") setFiles((f) => ({ ...f, [key]: selected }));
  };
  const fileName = (p: string | null) => (p ? p.split(/[\\/]/).pop() : null);

  const install = async () => {
    if (!files.reshade || !files.addon || !files.library) return;
    setBusy(true);
    setMessage(null);
    try {
      const warning = await api.installDlss5(game.id, files.reshade, files.addon, files.library);
      setMessage({
        ok: true,
        text:
          warning ??
          pick(
            "DLSS 5 installé. Lancez le jeu, activez DLSS dans ses options, puis la section DLSS 5 dans ReShade (touche Début).",
            "DLSS 5 installed. Start the game, turn DLSS on in its options, then the DLSS 5 section in ReShade (Home key).",
            "DLSS 5 instalado. Inicia el juego, activa DLSS y luego la sección DLSS 5 en ReShade (tecla Inicio).",
            "DLSS 5 installiert. Starte das Spiel, aktiviere DLSS und dann den DLSS-5-Bereich in ReShade (Pos1-Taste).",
            "DLSS 5 zainstalowany. Uruchom grę, włącz DLSS, a potem sekcję DLSS 5 w ReShade (klawisz Home)."
          ),
      });
      setSetup(false);
      load();
    } catch (err) {
      setMessage({ ok: false, text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const uninstall = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await api.uninstallDlss5(game.id);
      setMessage({ ok: true, text: pick("DLSS 5 retiré, fichiers d'origine restaurés.", "DLSS 5 removed, original files restored.", "DLSS 5 quitado, archivos originales restaurados.", "DLSS 5 entfernt, Originaldateien wiederhergestellt.", "DLSS 5 usunięty, przywrócono oryginalne pliki.") });
      load();
    } catch (err) {
      setMessage({ ok: false, text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const fileRow = (key: keyof Picked, label: string, hint: string, extensions: string[]) => (
    <button
      type="button"
      onClick={() => void choose(key, label, extensions)}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-left transition"
    >
      {files[key] ? <Check className="w-4 h-4 text-white shrink-0" /> : <FileUp className="w-4 h-4 text-white/50 shrink-0" />}
      <div className="min-w-0">
        <div className="text-sm text-white">{label}</div>
        <div className="text-[11px] text-white/40 truncate">{fileName(files[key]) ?? hint}</div>
      </div>
    </button>
  );

  return (
    <div className="rounded-2xl bg-zinc-900 p-5 flex flex-col gap-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Cpu className="w-4 h-4" />
        DLSS
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.07] text-[11px] text-white/75">
          Super Resolution {info.dlss_version ? info.dlss_version.split(".").slice(0, 3).join(".") : ""}
        </span>
        {info.has_frame_gen && <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.07] text-[11px] text-white/75">Frame Generation</span>}
        {info.has_ray_reconstruction && <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.07] text-[11px] text-white/75">Ray Reconstruction</span>}
        {(info.ships_dlss5 || info.dlss5_installed) && (
          <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white text-zinc-950 text-[11px] font-semibold">DLSS 5</span>
        )}
      </div>

      {info.ships_dlss5 ? (
        <p className="text-xs text-white/55 leading-relaxed">
          {gpu?.dlss5_official
            ? pick("Ce jeu intègre DLSS 5 : activez-le dans ses options graphiques.", "This game has DLSS 5 built in: turn it on in its graphics options.", "Este juego integra DLSS 5: actívalo en sus opciones gráficas.", "Dieses Spiel hat DLSS 5 integriert: aktiviere es in den Grafikoptionen.", "Ta gra ma wbudowany DLSS 5: włącz go w opcjach grafiki.")
            : pick("Ce jeu intègre DLSS 5, réservé aux RTX 50 par NVIDIA pour l'instant.", "This game has DLSS 5 built in, which NVIDIA keeps to RTX 50 GPUs for now.", "Este juego integra DLSS 5, reservado por ahora a las RTX 50.", "Dieses Spiel hat DLSS 5, vorerst nur für RTX 50.", "Ta gra ma DLSS 5, na razie tylko dla RTX 50.")}
        </p>
      ) : info.dlss5_installed ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void uninstall()}
          className="h-9 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.14] inline-flex items-center justify-center gap-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />}
          {pick("Retirer DLSS 5", "Remove DLSS 5", "Quitar DLSS 5", "DLSS 5 entfernen", "Usuń DLSS 5")}
        </button>
      ) : blocked ? (
        <div className="flex items-start gap-2 text-xs text-white/55 leading-relaxed">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          {pick(
            `DLSS 5 indisponible ici : ${blocked}. Ajouter des fichiers à ce jeu peut faire bannir votre compte.`,
            `DLSS 5 unavailable here: ${blocked}. Adding files to this game can get your account banned.`,
            `DLSS 5 no disponible: ${blocked}. Añadir archivos a este juego puede suspender tu cuenta.`,
            `DLSS 5 hier nicht verfügbar: ${blocked}. Dateien hinzuzufügen kann zur Kontosperre führen.`,
            `DLSS 5 niedostępny: ${blocked}. Dodanie plików może skończyć się banem konta.`
          )}
        </div>
      ) : !setup ? (
        <button
          type="button"
          onClick={() => setSetup(true)}
          className="h-9 px-4 rounded-full bg-white text-zinc-950 inline-flex items-center justify-center gap-2 text-sm font-semibold hover:bg-zinc-200"
        >
          <Sparkles className="w-4 h-4" />
          {pick("Activer DLSS 5", "Enable DLSS 5", "Activar DLSS 5", "DLSS 5 aktivieren", "Włącz DLSS 5")}
        </button>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-200/90 leading-relaxed">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            {pick(
              "Méthode non officielle, pour les jeux solo uniquement. Choisissez des fichiers téléchargés depuis leurs sources officielles (ReShade : reshade.me). Kuro sauvegarde ce qu'il remplace et peut tout retirer.",
              "Unofficial method, for single-player games only. Pick files downloaded from their official sources (ReShade: reshade.me). Kuro backs up what it replaces and can remove everything.",
              "Método no oficial, solo para juegos de un jugador. Elige archivos de sus fuentes oficiales (ReShade: reshade.me). Kuro guarda lo que reemplaza y puede quitarlo todo.",
              "Inoffizielle Methode, nur für Einzelspieler-Spiele. Wähle Dateien aus offiziellen Quellen (ReShade: reshade.me). Kuro sichert Ersetztes und kann alles entfernen.",
              "Nieoficjalna metoda, tylko dla gier jednoosobowych. Wybierz pliki z oficjalnych źródeł (ReShade: reshade.me). Kuro zapisuje kopię i może wszystko cofnąć."
            )}
          </div>
          {fileRow("reshade", pick("ReShade (édition Addon)", "ReShade (Addon edition)", "ReShade (edición Addon)", "ReShade (Addon-Edition)", "ReShade (wersja Addon)"), "ReShade64.dll / dxgi.dll", ["dll"])}
          {fileRow("addon", pick("Add-on DLSS 5", "DLSS 5 add-on", "Complemento DLSS 5", "DLSS-5-Add-on", "Dodatek DLSS 5"), "renodx-dlss5.addon64", ["addon64"])}
          {fileRow("library", pick("Bibliothèque DLSS 5", "DLSS 5 library", "Biblioteca DLSS 5", "DLSS-5-Bibliothek", "Biblioteka DLSS 5"), "nvngx_dlssnr.dll", ["dll"])}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={busy || !files.reshade || !files.addon || !files.library}
              onClick={() => void install()}
              className="h-9 px-4 rounded-full bg-white text-zinc-950 inline-flex items-center gap-2 text-sm font-semibold hover:bg-zinc-200 disabled:opacity-40"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {pick("Installer", "Install", "Instalar", "Installieren", "Zainstaluj")}
            </button>
            <button type="button" onClick={() => setSetup(false)} className="h-9 px-3 rounded-full text-sm text-white/60 hover:text-white">
              {pick("Annuler", "Cancel", "Cancelar", "Abbrechen", "Anuluj")}
            </button>
          </div>
        </div>
      )}

      {message && <p className={`text-xs leading-relaxed ${message.ok ? "text-white/70" : "text-amber-300"}`}>{message.text}</p>}
    </div>
  );
}
