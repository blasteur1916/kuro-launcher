import { useEffect, useState } from "react";
import type { WineRunner } from "../types";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

let cached: Promise<WineRunner[]> | null = null;

/** Runners found on this PC; scanned once per session (`refresh` rescans). */
export function useWineRunners(): [WineRunner[], () => void] {
  const [runners, setRunners] = useState<WineRunner[]>([]);
  const load = (force: boolean) => {
    if (force || !cached) cached = api.listWineRunners().catch(() => []);
    void cached.then(setRunners);
  };
  useEffect(() => load(false), []);
  return [runners, () => load(true)];
}

/**
 * Linux: picks what runs a Windows .exe. `value` "" = auto (or "use the
 * default" for a single game, when `defaultLabel` is given).
 */
export function WineRunnerSelect({
  runners,
  value,
  defaultLabel,
  onChange,
}: {
  runners: WineRunner[];
  value: string;
  defaultLabel?: string;
  onChange: (runner: string) => void;
}) {
  const { pick } = useI18n();
  const known = !value || runners.some((r) => r.id === value);
  const protons = runners.filter((r) => r.kind === "proton");
  const others = runners.filter((r) => r.kind !== "proton");
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-[15rem] rounded-lg bg-black/40 px-2 text-xs text-white outline-none"
    >
      <option value="">
        {defaultLabel ?? pick("Auto (umu-run, sinon Wine)", "Auto (umu-run, else Wine)", "Auto (umu-run, si no Wine)", "Auto (umu-run, sonst Wine)", "Auto (umu-run, inaczej Wine)")}
      </option>
      {!known && <option value={value}>{pick("Introuvable", "Missing", "No encontrado", "Fehlt", "Brak")}: {value.replace(/^proton:/, "")}</option>}
      {others.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
      {protons.length > 0 && (
        <optgroup label="Proton">
          {protons.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}
