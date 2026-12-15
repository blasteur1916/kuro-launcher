import { motion } from "framer-motion";
import { OVERLAY_FADE } from "../lib/overlayMotion";
import type { PluginTab } from "./host";

/** Full-screen page for a plugin tab, framed like the built-in Clips page. */
export function PluginTabView({ tab, onClose }: { tab: PluginTab; onClose: () => void }) {
  const Tab = tab.component;
  return (
    <motion.section
      data-pad-scope
      data-plugin={tab.pluginId}
      variants={OVERLAY_FADE}
      initial="hidden"
      animate="shown"
      exit="leave"
      className="fixed inset-0 z-20 flex flex-col bg-zinc-950 pt-[84px] overflow-hidden"
    >
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-[4vw] pb-10">
        <Tab close={onClose} />
      </div>
    </motion.section>
  );
}
