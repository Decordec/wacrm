import { ImageResponse } from "next/og";

import { DecordecAppIcon } from "@/lib/decordec-mark";

// Home-screen icon (iPhone / iPad "Add to Home Screen").
export const runtime = "edge";
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(<DecordecAppIcon size={180} radius={0} />, { ...size });
}
