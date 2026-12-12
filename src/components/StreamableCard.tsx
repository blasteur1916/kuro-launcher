import { useState } from "react";
import { Link2 } from "lucide-react";
import { useI18n } from "../lib/i18n";

/** Streamable account for share links (Settings → Captures). */
export function StreamableCard({
  email,
  onSave,
}: {
  email: string;
  /** Empty email signs out; a null password keeps the saved one. */
  onSave: (email: string, password: string | null) => Promise<void>;
}) {
  const { pick } = useI18n();
  const [draftEmail, setDraftEmail] = useState(email);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const connected = email.trim().length > 0;

  const save = async (nextEmail: string, nextPassword: string | null) => {
    setSaving(true);
    try {
      await onSave(nextEmail, nextPassword);
      setPassword("");
    } finally {
      setSaving(false);
    }
  };

  const input =
    "h-9 px-3 rounded-xl bg-white/[0.06] text-sm text-white placeholder:text-white/35 focus:outline-none focus:bg-white/[0.1]";

  return (
    <div className="rounded-2xl bg-zinc-900 p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-white/45 uppercase tracking-wider">Streamable</div>
          <div className="mt-2 text-sm font-semibold text-white flex items-center gap-2">
            <Link2 className="w-4 h-4" />
            {connected
              ? pick(`Connecté : ${email}`, `Connected: ${email}`, `Conectado: ${email}`, `Verbunden: ${email}`, `Połączono: ${email}`)
              : pick("Liens de partage via Streamable", "Share links via Streamable", "Enlaces vía Streamable", "Freigabelinks über Streamable", "Linki przez Streamable")}
          </div>
          <p className="mt-1 text-xs text-white/45 max-w-xl leading-relaxed">
            {pick(
              "Le bouton lien d'un clip l'envoie sur votre compte Streamable et copie le lien (permanent). Sans compte, Kuro utilise un lien temporaire (72 h). Le mot de passe est chiffré sur ce PC.",
              "A clip's link button uploads it to your Streamable account and copies the (permanent) link. Without an account, Kuro uses a temporary link (72 h). The password is encrypted on this PC.",
              "El botón de enlace sube el clip a tu cuenta de Streamable y copia el enlace (permanente). Sin cuenta, Kuro usa un enlace temporal (72 h). La contraseña se cifra en este PC.",
              "Der Link-Button lädt den Clip in dein Streamable-Konto hoch und kopiert den (dauerhaften) Link. Ohne Konto nutzt Kuro einen temporären Link (72 h). Das Passwort wird auf diesem PC verschlüsselt.",
              "Przycisk linku wysyła klip na twoje konto Streamable i kopiuje (stały) link. Bez konta Kuro używa linku tymczasowego (72 h). Hasło jest szyfrowane na tym PC."
            )}
          </p>
        </div>
        {connected && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save("", null)}
            className="h-9 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-white shrink-0 disabled:opacity-40"
          >
            {pick("Déconnecter", "Sign out", "Cerrar sesión", "Abmelden", "Wyloguj")}
          </button>
        )}
      </div>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save(draftEmail, password || null);
        }}
      >
        <input
          type="email"
          value={draftEmail}
          onChange={(e) => setDraftEmail(e.target.value)}
          placeholder={pick("E-mail Streamable", "Streamable email", "Correo de Streamable", "Streamable-E-Mail", "E-mail Streamable")}
          autoComplete="username"
          className={`${input} w-64`}
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={
            connected
              ? pick("Nouveau mot de passe (facultatif)", "New password (optional)", "Nueva contraseña (opcional)", "Neues Passwort (optional)", "Nowe hasło (opcjonalnie)")
              : pick("Mot de passe", "Password", "Contraseña", "Passwort", "Hasło")
          }
          autoComplete="current-password"
          className={`${input} w-56`}
        />
        <button
          type="submit"
          disabled={saving || !draftEmail.trim() || (!connected && !password)}
          className="h-9 px-5 rounded-full bg-white text-zinc-950 text-sm font-semibold hover:bg-zinc-200 transition disabled:opacity-40"
        >
          {pick("Enregistrer", "Save", "Guardar", "Speichern", "Zapisz")}
        </button>
      </form>
    </div>
  );
}
