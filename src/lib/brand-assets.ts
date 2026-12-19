/**
 * Brand identities for the three businesses this CRM serves.
 *
 * A "brand" in the app is a connected WhatsApp number (whatsapp_config
 * row). Its label ("Decordec", "RMC Collections", "Saze Home" …) picks
 * the brand identity below, so each inbox tab, broadcast and template
 * picker shows that business's own logo.
 *
 * Logos are served from each brand's own website, so they stay in step
 * with the sites. `logoOnDark` is used in dark mode where the site
 * publishes a light version.
 */
export type BrandKey = "decordec" | "rmc" | "saze";

export interface BrandIdentity {
  key: BrandKey;
  name: string;
  /** Logo for light backgrounds. */
  logo: string;
  /** Logo for dark backgrounds, when the brand publishes one. */
  logoOnDark?: string;
  /** Brand colour, used for the fallback monogram. */
  color: string;
}

export const BRANDS: Record<BrandKey, BrandIdentity> = {
  decordec: {
    key: "decordec",
    name: "Decordec",
    logo: "https://www.decordec.com/cdn/shop/files/Primary_Black.svg",
    logoOnDark: "https://www.decordec.com/cdn/shop/files/Primary_White.svg",
    color: "#9B7746",
  },
  rmc: {
    key: "rmc",
    name: "RMC Collections",
    logo: "https://www.rmccollections.com/uploads/_v/320/rmc-log-new-1789230805.png.webp",
    color: "#9B7746",
  },
  saze: {
    key: "saze",
    name: "Saze Home",
    logo: "https://sazehome.com/wp-content/uploads/2026/10/cropped-sazehome_logo.jpg-removebg-preview-e1793350306232.png",
    color: "#0E2A18",
  },
};

/** The workspace's own identity (app header, sign-in, favicon). */
export const WORKSPACE_BRAND = BRANDS.decordec;

/** Which brand a number's label belongs to, or null for other labels. */
export function brandForLabel(label: string | null | undefined): BrandIdentity | null {
  const l = (label ?? "").toLowerCase();
  if (!l) return null;
  if (l.includes("decordec")) return BRANDS.decordec;
  if (/\brmc\b/.test(l) || l.includes("rmc collection")) return BRANDS.rmc;
  if (l.includes("saze")) return BRANDS.saze;
  return null;
}
