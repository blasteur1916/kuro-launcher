/** "modern": the 2.x layout (top nav, home shelf). "classic": the 1.x one. */
export type UiDesign = "modern" | "classic";

const KEY = "kuro_ui_design";

export function loadUiDesign(): UiDesign {
  try {
    return localStorage.getItem(KEY) === "classic" ? "classic" : "modern";
  } catch {
    return "modern";
  }
}

export function saveUiDesign(design: UiDesign) {
  try {
    localStorage.setItem(KEY, design);
  } catch {
    // Ignore storage errors: the choice lasts for this session.
  }
}
