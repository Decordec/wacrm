"use client";

import { Check, ChevronsUpDown, Store } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ALL_BRANDS, useBrand } from "@/hooks/use-brand";
import { BrandLogo } from "@/components/brand/brand-logo";

/**
 * Header control that picks which brand (WhatsApp number) the app is
 * showing. Hidden when only one number is connected.
 */
export function BrandSwitcher() {
  const t = useTranslations("Brand");
  const { brands, brandId, setBrandId, brand, multiBrand } = useBrand();
  if (!multiBrand) return null;

  const options = [
    { id: ALL_BRANDS, label: t("allBrands") },
    ...brands.map((b) => ({ id: b.id, label: b.label })),
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-9 max-w-[12rem] items-center gap-2 rounded-md border border-border bg-background px-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted/70 focus:outline-none data-popup-open:bg-muted/70"
        aria-label={t("switcherLabel")}
      >
        {brand ? (
          <BrandLogo label={brand.label} height={16} />
        ) : (
          <Store className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate">{brand ? brand.label : t("allBrands")}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="min-w-48 bg-popover text-popover-foreground ring-border"
      >
        {options.map((opt) => (
          <DropdownMenuItem
            key={opt.id}
            onClick={() => setBrandId(opt.id)}
            className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
          >
            <Check className={`size-4 ${opt.id === brandId ? "opacity-100" : "opacity-0"}`} />
            {opt.id === ALL_BRANDS ? (
              <Store className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <BrandLogo label={opt.label} height={16} />
            )}
            {opt.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
