"use client";

/* eslint-disable @next/next/no-img-element -- logos come from each brand's own site */
import { useState } from "react";

import { BRANDS, brandForLabel, type BrandIdentity } from "@/lib/brand-assets";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  /** A WhatsApp number's label, e.g. "RMC Collections". */
  label?: string | null;
  /** Or the brand itself. */
  brand?: BrandIdentity | null;
  /** Height in pixels; width follows the logo. */
  height?: number;
  className?: string;
}

/**
 * A brand's logo on a white chip, so it reads in light and dark mode.
 * Falls back to a monogram in the brand colour when the label matches
 * no brand or the image can't load.
 */
export function BrandLogo({ label, brand, height = 20, className }: BrandLogoProps) {
  const identity = brand ?? brandForLabel(label);
  const [failed, setFailed] = useState(false);
  const text = identity?.name ?? label ?? "";

  if (!identity || failed) {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-md font-heading font-semibold text-white",
          className,
        )}
        style={{
          height,
          width: height,
          fontSize: Math.max(10, Math.round(height * 0.55)),
          background: identity?.color ?? "var(--muted-foreground)",
        }}
      >
        {(text.trim()[0] ?? "?").toUpperCase()}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md bg-white px-1 ring-1 ring-black/5",
        className,
      )}
      style={{ height: height + 6, ...(identity.chipBg ? { background: identity.chipBg } : {}) }}
    >
      <img
        src={identity.logo}
        alt={identity.name}
        style={{ height, width: "auto", maxWidth: height * 4 }}
        onError={() => setFailed(true)}
        loading="lazy"
        decoding="async"
      />
    </span>
  );
}

/**
 * The workspace logo (Decordec) for the app header and sign-in page,
 * swapping to the light version in dark mode.
 */
export function WorkspaceLogo({ height = 28, className }: { height?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className={cn("font-heading text-lg font-semibold text-foreground", className)}>
        Decordec
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center", className)}>
      <img
        src="https://www.decordec.com/cdn/shop/files/Primary_Black.svg"
        alt="Decordec"
        className="logo-on-light"
        style={{ height, width: "auto" }}
        onError={() => setFailed(true)}
      />
      <img
        src="https://www.decordec.com/cdn/shop/files/Primary_White.svg"
        alt="Decordec"
        className="logo-on-dark"
        style={{ height, width: "auto" }}
        onError={() => setFailed(true)}
      />
    </span>
  );
}

/**
 * The CRM's own mark: all three businesses side by side (Decordec,
 * RMC Collections, Saze Home), so no single brand stands for the whole
 * workspace.
 */
export function GroupLogo({ height = 18, className }: { height?: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)} aria-label="Decordec, RMC Collections, Saze Home">
      {(["decordec", "rmc", "saze"] as const).map((k) => (
        <BrandLogo key={k} brand={BRANDS[k]} height={height} />
      ))}
    </span>
  );
}
