import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, User } from "lucide-react";
import { api, resolveImageSrc, type SteamAccount } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

/** Switch between the Steam accounts remembered on this PC (top bar). */
export function SteamAccountMenu({ onSwitched }: { onSwitched: (persona: string) => void }) {
  const { pick } = useI18n();
  const [accounts, setAccounts] = useState<SteamAccount[]>([]);
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const load = () => void api.getSteamAccounts().then(setAccounts).catch(() => setAccounts([]));
  useEffect(load, []);

  useEffect(() => {
    if (!open) return;
    load();
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  // Only useful with two accounts or more.
  if (accounts.length < 2) return null;
  const active = accounts.find((a) => a.active) ?? accounts[0];

  const avatar = (a: SteamAccount, size: string) =>
    a.avatar_path ? (
      <img src={resolveImageSrc(a.avatar_path)} alt="" className={`${size} rounded-full object-cover`} />
    ) : (
      <div className={`${size} rounded-full bg-zinc-800 flex items-center justify-center text-white/60`}>
        <User className="w-3.5 h-3.5" />
      </div>
    );

  const switchTo = async (a: SteamAccount) => {
    setSwitching(a.account_name);
    setError(null);
    try {
      await api.switchSteamAccount(a.account_name);
      onSwitched(a.persona_name);
      setOpen(false);
      load();
    } catch (err) {
      setError(String(err));
    } finally {
      setSwitching(null);
    }
  };

  return (
    <div ref={ref} className="pointer-events-auto relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={pick("Changer de compte Steam", "Switch Steam account", "Cambiar de cuenta de Steam", "Steam-Konto wechseln", "Zmień konto Steam")}
        className="h-11 pl-1.5 pr-3 rounded-full bg-black shadow-[0_10px_30px_rgba(0,0,0,0.65)] inline-flex items-center gap-2 text-white/75 hover:text-white transition"
      >
        {avatar(active, "w-8 h-8")}
        <span className="text-xs font-semibold max-w-[110px] truncate">{active.persona_name}</span>
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div className="absolute right-0 top-[52px] w-72 rounded-2xl bg-zinc-900 shadow-[0_24px_64px_rgba(0,0,0,0.8)] p-1.5 z-50">
          <div className="px-3 py-2 text-xs font-semibold text-white/45">
            {pick("Comptes Steam sur ce PC", "Steam accounts on this PC", "Cuentas de Steam en este PC", "Steam-Konten auf diesem PC", "Konta Steam na tym PC")}
          </div>
          {accounts.map((a) => (
            <button
              key={a.steam_id}
              type="button"
              disabled={a.active || switching !== null}
              onClick={() => void switchTo(a)}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left hover:bg-white/[0.06] disabled:hover:bg-transparent"
            >
              {avatar(a, "w-8 h-8")}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-white truncate">{a.persona_name}</div>
                <div className="text-xs text-white/40 truncate">
                  {a.active
                    ? pick("Connecté", "Signed in", "Conectado", "Angemeldet", "Zalogowano")
                    : a.remembered
                      ? pick("Cliquer pour basculer", "Click to switch", "Clic para cambiar", "Klicken zum Wechseln", "Kliknij, aby przełączyć")
                      : pick("Connexion requise une fois dans Steam", "Sign in once in Steam first", "Inicia sesión una vez en Steam", "Erst einmal in Steam anmelden", "Najpierw zaloguj się w Steam")}
                </div>
              </div>
              {a.active && <Check className="w-4 h-4 text-white" />}
              {switching === a.account_name && <Loader2 className="w-4 h-4 animate-spin text-white/70" />}
            </button>
          ))}
          <p className="px-3 pt-2 pb-1.5 text-[11px] text-white/35 leading-relaxed">
            {switching
              ? pick("Redémarrage de Steam…", "Restarting Steam…", "Reiniciando Steam…", "Steam wird neu gestartet…", "Ponowne uruchamianie Steam…")
              : pick(
                  "Steam redémarre sur le compte choisi. Aucun mot de passe n'est stocké par Kuro.",
                  "Steam restarts on the chosen account. Kuro stores no password.",
                  "Steam se reinicia en la cuenta elegida. Kuro no guarda contraseñas.",
                  "Steam startet mit dem gewählten Konto neu. Kuro speichert kein Passwort.",
                  "Steam uruchomi się na wybranym koncie. Kuro nie zapisuje haseł."
                )}
          </p>
          {error && <p className="px-3 pb-2 text-xs text-amber-300">{error}</p>}
        </div>
      )}
    </div>
  );
}
