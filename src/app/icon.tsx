import { ImageResponse } from "next/og";

import { DecordecAppIcon } from "@/lib/decordec-mark";

// Favicon: the Decordec logo mark (from decordec.com's own artwork) in
// white on brand bronze #9B7746. Rendered at 64px so it stays sharp on
// high-density screens; browsers scale it down for the tab.
export const runtime = "edge";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(<DecordecAppIcon size={64} radius={14} />, { ...size });
}
