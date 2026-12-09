"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { createClient } from "@/lib/supabase/client";

/**
 * Brand = one connected WhatsApp number (a `whatsapp_config` row:
 * Decordec, RMC Collections, Saze Home …). The selected brand scopes
 * every screen that supports it: inbox, contacts, tags, quick replies,
 * automations, broadcasts. "all" shows every brand together.
 */
export interface Brand {
  id: string;
  label: string;
  phone_number_id: string;
  is_default: boolean;
}

export const ALL_BRANDS = "all";

interface BrandContextValue {
  brands: Brand[];
  /** Selected brand id, or ALL_BRANDS. */
  brandId: string;
  setBrandId: (id: string) => void;
  /** The selected brand row, or null when "all" is selected. */
  brand: Brand | null;
  labelFor: (id: string | null | undefined) => string | null;
  /** True once the brand list has loaded. */
  ready: boolean;
  /** True when more than one number is connected — brand UI is hidden otherwise. */
  multiBrand: boolean;
}

const STORAGE_KEY = "wacrm.brand";
// The inbox used its own key before the global switcher existed.
const LEGACY_INBOX_KEY = "wacrm.inbox.number";

const BrandContext = createContext<BrandContextValue | null>(null);

function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_INBOX_KEY);
  } catch {
    return null;
  }
}

export function BrandProvider({ children }: { children: React.ReactNode }) {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandIdState] = useState<string>(ALL_BRANDS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("whatsapp_config")
        .select("id, label, phone_number_id, is_default")
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true });
      if (cancelled) return;
      const rows = ((data ?? []) as Array<Omit<Brand, "label"> & { label: string | null }>).map(
        (row) => ({ ...row, label: row.label || row.phone_number_id }),
      );
      setBrands(rows);
      const saved = readSaved();
      if (saved && rows.some((b) => b.id === saved)) setBrandIdState(saved);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setBrandId = useCallback((id: string) => {
    setBrandIdState(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
      localStorage.setItem(LEGACY_INBOX_KEY, id);
    } catch {
      // storage unavailable (private mode) — selection still applies
    }
  }, []);

  const value = useMemo<BrandContextValue>(() => {
    const byId = new Map(brands.map((b) => [b.id, b]));
    return {
      brands,
      brandId,
      setBrandId,
      brand: brandId === ALL_BRANDS ? null : byId.get(brandId) ?? null,
      labelFor: (id) => (id ? byId.get(id)?.label ?? null : null),
      ready,
      multiBrand: brands.length > 1,
    };
  }, [brands, brandId, setBrandId, ready]);

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

const FALLBACK: BrandContextValue = {
  brands: [],
  brandId: ALL_BRANDS,
  setBrandId: () => {},
  brand: null,
  labelFor: () => null,
  ready: true,
  multiBrand: false,
};

/** Safe outside the provider (tests, standalone pages): behaves as "all brands". */
export function useBrand(): BrandContextValue {
  return useContext(BrandContext) ?? FALLBACK;
}

/**
 * Whether a brand-scoped record (tag, quick reply, automation …) should
 * show under the selected brand. A record with no brand is shared and
 * shows everywhere.
 */
export function inBrand(
  recordBrandId: string | null | undefined,
  selected: string,
): boolean {
  if (selected === ALL_BRANDS) return true;
  return !recordBrandId || recordBrandId === selected;
}
