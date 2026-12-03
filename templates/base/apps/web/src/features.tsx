import type { ComponentType } from "react";

/**
 * Panels added by optional features, shown on the home page below the contacts.
 * A feature registers its panel below this list (the generator appends it when the
 * feature is chosen); add your own the same way: `featurePanels.push(MyPanel)`.
 */
export const featurePanels: ComponentType[] = [];
