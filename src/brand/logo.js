// Shared geometry for React, downloadable SVGs, PWA icons and the desktop tray.
// Traced from the approved XP Spark concept; keep the amber tip at every size.
export const BRAND_COLORS = {
  blue: "#3B82F6",
  amber: "#FFB547",
  navy: "#080E1A",
  surface: "#131F35",
  text: "#E8EEFF",
};

export const BRAND_VIEWBOX = [0, 0, 128, 192];
export const BRAND_ICON_TRANSFORM = { x: 112, y: 39, scale: 2.2 };

export const BRAND_SHAPES = [
  {
    color: "blue",
    commands: [
      ["M", 59, 57], ["L", 17, 98], ["Q", 15, 100, 15, 104],
      ["L", 16, 131], ["Q", 16, 135, 20, 139],
      ["L", 61, 178], ["Q", 66, 183, 72, 179], ["L", 107, 156],
      ["L", 68, 132], ["Q", 59, 127, 59, 117], ["Z"],
    ],
  },
  {
    color: "blue",
    commands: [
      ["M", 95, 111], ["L", 111, 121], ["L", 109, 153],
      ["L", 96, 134], ["L", 85, 123], ["Z"],
    ],
  },
  {
    color: "amber",
    commands: [
      ["M", 100, 15], ["L", 68, 47], ["L", 78, 62],
      ["Q", 81, 66, 81, 71], ["L", 81, 113],
      ["Q", 81, 119, 85, 122], ["L", 112, 92],
      ["Q", 118, 86, 116, 78], ["Z"],
    ],
  },
];

export function brandPath(commands) {
  return commands.map(command => command.join(" ")).join(" ");
}

export function getBrandSvg({ icon = false } = {}) {
  const paths = BRAND_SHAPES.map(shape =>
    `<path fill="${BRAND_COLORS[shape.color]}" d="${brandPath(shape.commands)}"/>`
  ).join("");
  const artwork = icon
    ? `<rect width="512" height="512" rx="112" fill="${BRAND_COLORS.navy}"/><g transform="translate(${BRAND_ICON_TRANSFORM.x} ${BRAND_ICON_TRANSFORM.y}) scale(${BRAND_ICON_TRANSFORM.scale})">${paths}</g>`
    : paths;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon ? "0 0 512 512" : BRAND_VIEWBOX.join(" ")}" role="img" aria-labelledby="title"><title id="title">Leveld XP Spark</title>${artwork}</svg>\n`;
}
