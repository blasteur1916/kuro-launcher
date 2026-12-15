import { useState } from "react";
import type { KuroPluginContext, PluginTabProps } from "kuro-plugin";

export function activate(kuro: KuroPluginContext) {
  function Page({ close }: PluginTabProps) {
    const { games, selectedGame } = kuro.launcher.useState();
    const [count, setCount] = useState(0);
    return (
      <div className="pt-[4vh] flex flex-col gap-4">
        <h2 className="text-[2.6rem] font-extrabold leading-none tracking-tight">Hello from JSX</h2>
        <p className="text-sm text-white/50">
          {games.length} games · selected: {selectedGame?.name ?? "none"}
        </p>
        <button className="self-start h-9 px-4 rounded-full bg-white text-zinc-950 text-sm font-semibold" onClick={() => setCount(count + 1)}>
          Clicked {count}×
        </button>
        <button className="self-start text-sm text-white/50 hover:text-white" onClick={close}>
          ← Back
        </button>
      </div>
    );
  }

  kuro.registerTab({ id: "hello", label: "Hello", component: Page });
}
