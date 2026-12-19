/**
 * The Decordec logo mark (the "D" monogram above the wordmark in
 * decordec.com's Primary_Black.svg), traced from the brand's own file.
 * Coordinates are the original artwork's; the box below crops to the
 * mark alone.
 */
export const DECORDEC_MARK_VIEWBOX = { x: 365, y: 9.5, width: 350, height: 335 };

export const DECORDEC_MARK_PATHS = [
  "M491.08,287.03h-120.07c-3.22,0-5.8-2.59-5.8-5.8s2.59-5.8,5.8-5.8h120.07c3.22,0,5.8,2.59,5.8,5.8s-2.59,5.8-5.8,5.8Z",
  "M605.07,287.03h-55.94c-3.22,0-5.8-2.59-5.8-5.8s2.59-5.8,5.8-5.8h55.94c54.06,0,98.11-43.99,98.11-98.11s-43.99-98.11-98.11-98.11h-136.01c-3.22,0-5.8-2.59-5.8-5.8s2.59-5.8,5.8-5.8h136.01c60.49,0,109.72,49.23,109.72,109.72s-49.23,109.72-109.72,109.72Z",
  "M411.08,79.2h-40c-3.22,0-5.8-2.59-5.8-5.8s2.59-5.8,5.8-5.8h40c3.22,0,5.8,2.59,5.8,5.8s-2.59,5.8-5.8,5.8Z",
  "M411.08,248.92h-39.16c-3.22,0-5.8-2.59-5.8-5.8s2.59-5.8,5.8-5.8h39.16c3.22,0,5.8,2.59,5.8,5.8s-2.59,5.8-5.8,5.8Z",
  "M603.88,248.92h-134.34c-3.22,0-5.8-2.59-5.8-5.8s2.59-5.8,5.8-5.8h134.34c33.08,0,60-26.92,60-60s-26.92-60-60-60h-54.27c-3.22,0-5.8-2.59-5.8-5.8s2.59-5.8,5.8-5.8h54.27c39.51,0,71.61,32.1,71.61,71.61s-32.1,71.61-71.61,71.61Z",
  "M490.66,117.31h-118.74c-3.22,0-5.8-2.59-5.8-5.8s2.59-5.8,5.8-5.8h118.74c3.22,0,5.8,2.59,5.8,5.8s-2.59,5.8-5.8,5.8Z",
  "M439.55,89.76c-3.22,0-5.8-2.59-5.8-5.8V15.35c0-3.22,2.59-5.8,5.8-5.8s5.8,2.59,5.8,5.8v68.6c0,3.22-2.59,5.8-5.8,5.8Z",
  "M439.55,258.64c-3.22,0-5.8-2.59-5.8-5.8v-112.17c0-3.22,2.59-5.8,5.8-5.8s5.8,2.59,5.8,5.8v112.17c0,3.22-2.59,5.8-5.8,5.8Z",
  "M439.55,343.74c-3.22,0-5.8-2.59-5.8-5.8v-28.39c0-3.22,2.59-5.8,5.8-5.8s5.8,2.59,5.8,5.8v28.39c0,3.22-2.59,5.8-5.8,5.8Z",
  "M518.99,48.85c-3.22,0-5.8-2.59-5.8-5.8V15.35c0-3.22,2.59-5.8,5.8-5.8s5.8,2.59,5.8,5.8v27.69c0,3.22-2.59,5.8-5.8,5.8Z",
  "M519.06,220.39c-3.22,0-5.8-2.59-5.8-5.8v-114.13c0-3.22,2.59-5.8,5.8-5.8s5.8,2.59,5.8,5.8v114.13c0,3.22-2.59,5.8-5.8,5.8Z",
  "M519.06,344.44c-3.22,0-5.8-2.59-5.8-5.8v-66.64c0-3.22,2.59-5.8,5.8-5.8s5.8,2.59,5.8,5.8v66.64c0,3.22-2.59,5.8-5.8,5.8Z",
];

/**
 * The mark in white on a bronze (#9B7746) rounded square, at `size`
 * pixels. Used for the favicon and the home-screen icon. Strokes are
 * thickened a little so the thin lines stay visible at 16–32px.
 */
export function DecordecAppIcon({ size, radius }: { size: number; radius: number }) {
  const v = DECORDEC_MARK_VIEWBOX;
  const pad = v.height * 0.2;
  const side = v.height + pad * 2;
  const vb = `${v.x + v.width / 2 - side / 2} ${v.y - pad} ${side} ${side}`;
  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#9b7746",
        borderRadius: radius,
      }}
    >
      <svg width={size} height={size} viewBox={vb} xmlns="http://www.w3.org/2000/svg">
        {DECORDEC_MARK_PATHS.map((d, i) => (
          <path key={i} d={d} fill="#ffffff" stroke="#ffffff" strokeWidth={9} strokeLinejoin="round" />
        ))}
      </svg>
    </div>
  );
}
