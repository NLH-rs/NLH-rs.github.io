// Portable room styles are numeric and role-based: no remote CSS or URLs.
// Keys and bounds mirror the server's RoomDesign configuration.
const design = {
  shape: {
    border: ['--bw', 0, 8], inset: ['--r-inset', 0, 999], control_sm: ['--r-control-sm', 0, 999],
    control: ['--r-control', 0, 999], control_lg: ['--r-control-lg', 0, 999],
    surface: ['--r-surface', 0, 999], modal: ['--r-modal', 0, 999], pill: ['--r-pill', 0, 999],
  },
  layout: {
    padding: ['--pad', 0, 96], gutter: ['--gutter', 0, 96], gap: ['--gap', 0, 96],
    page_gap: ['--page-gap', 0, 96], page_width: ['--page-w', 640, 2400],
    control_sm: ['--h-sm', 28, 80], control: ['--h', 28, 80], control_lg: ['--h-lg', 28, 80],
  },
  elevation: {
    control: ['--raise-control', 0, 24], surface: ['--raise-surface', 0, 24], overlay: ['--raise-overlay', 0, 24],
  },
};

export function applyRoomDesign(style, overrides) {
  for (const [group, tokens] of Object.entries(design)) {
    for (const [key, [property, min, max]] of Object.entries(tokens)) {
      const value = overrides?.[group]?.[key];
      if (Number.isInteger(value) && value >= min && value <= max) style.setProperty(property, `${value}px`);
      else style.removeProperty(property);
    }
  }
}
