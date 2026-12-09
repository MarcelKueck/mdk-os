/**
 * Colours offered in the colour field, chosen to read well on the dark
 * background. Client-safe: used by forms as well as the services.
 */
export const COLOR_PRESETS = [
  "#5b7bd5",
  "#3ccf91",
  "#e8a33d",
  "#e05d9c",
  "#8b6cf0",
  "#33b5c9",
  "#d9d45b",
  "#f07a4a",
  "#7d8597",
] as const;

/** Message keys ("colors" namespace) that name each preset for screen readers. */
export const COLOR_NAMES = {
  "#5b7bd5": "blue",
  "#3ccf91": "green",
  "#e8a33d": "amber",
  "#e05d9c": "pink",
  "#8b6cf0": "violet",
  "#33b5c9": "cyan",
  "#d9d45b": "yellow",
  "#f07a4a": "orange",
  "#7d8597": "grey",
} as const satisfies Record<(typeof COLOR_PRESETS)[number], string>;
