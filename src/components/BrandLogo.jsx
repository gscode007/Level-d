import { BRAND_COLORS, BRAND_SHAPES, BRAND_VIEWBOX, brandPath } from "../brand/logo.js";

/** The approved two-color XP Spark. `size` is its height in pixels. */
export function BrandMark({ size = 24, label, style, ...props }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size * BRAND_VIEWBOX[2] / BRAND_VIEWBOX[3]}
      height={size}
      viewBox={BRAND_VIEWBOX.join(" ")}
      fill="none"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      style={{ display: "block", flexShrink: 0, ...style }}
      {...props}
    >
      {BRAND_SHAPES.map((shape, index) => (
        <path key={index} fill={BRAND_COLORS[shape.color]} d={brandPath(shape.commands)} />
      ))}
    </svg>
  );
}

export function BrandLogo({ size = 28, wordmarkSize = size * 0.8, style, ...props }) {
  return (
    <span
      role="img"
      aria-label="Leveld"
      style={{
        display: "inline-flex", alignItems: "center", gap: Math.max(8, size * 0.24),
        flexShrink: 0, whiteSpace: "nowrap", ...style,
      }}
      {...props}
    >
      <BrandMark size={size} />
      <span aria-hidden="true" style={{
        color: `var(--text-primary, ${BRAND_COLORS.text})`,
        fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, sans-serif",
        fontSize: wordmarkSize, fontWeight: 600, letterSpacing: "-0.055em", lineHeight: 1,
      }}>leveld</span>
    </span>
  );
}

export default BrandLogo;
