"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { usePathname } from "next/navigation";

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

/**
 * A business the CRM serves (brands table, migration 066): Decordec,
 * RMC Collections, Saze Home. Each has its own pipeline, lead forms,
 * mailbox and, once connected, its own WhatsApp number.
 */
export interface CrmBrand {
  id: string;
  name: string;
  pipeline_id: string | null;
  whatsapp_config_id: string | null;
}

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
  /** Every business in the account (Decordec, RMC Collections, Saze Home). */
  crmBrands: CrmBrand[];
  /** Selected business id, or ALL_BRANDS. */
  crmBrandId: string;
  /** Pick a business. Also scopes the WhatsApp screens to its number, when it has one. */
  setCrmBrandId: (id: string) => void;
  crmBrand: CrmBrand | null;
}

const STORAGE_KEY = "wacrm.brand";
const CRM_STORAGE_KEY = "wacrm.crmBrand";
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
  const [crmBrands, setCrmBrands] = useState<CrmBrand[]>([]);
  const [crmBrandId, setCrmBrandIdState] = useState<string>(ALL_BRANDS);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const crm = await supabase
        .from("brands")
        .select("id, name, pipeline_id, whatsapp_config_id")
        .order("name");
      if (!cancelled && !crm.error) {
        const list = (crm.data ?? []) as CrmBrand[];
        setCrmBrands(list);
        try {
          const saved = localStorage.getItem(CRM_STORAGE_KEY);
          if (saved && list.some((b) => b.id === saved)) setCrmBrandIdState(saved);
        } catch {
          // storage unavailable
        }
      }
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

  const setCrmBrandId = useCallback(
    (id: string) => {
      setCrmBrandIdState(id);
      try {
        localStorage.setItem(CRM_STORAGE_KEY, id);
      } catch {
        // storage unavailable
      }
      // WhatsApp screens follow: the business's own number, or every
      // number when it has none yet.
      const linked = id === ALL_BRANDS ? null : crmBrands.find((b) => b.id === id)?.whatsapp_config_id ?? null;
      setBrandId(linked && brands.some((b) => b.id === linked) ? linked : ALL_BRANDS);
    },
    [crmBrands, brands, setBrandId],
  );

  // A link can open a page already scoped to one business, e.g. the
  // dashboard's brand cards link to /pipelines?brand=<id>. Apply it as the
  // header pick (so every other screen follows too), then drop the param
  // so a later header change isn't overridden by a stale URL.
  const pathname = usePathname();
  useEffect(() => {
    if (!ready || crmBrands.length === 0) return;
    let wanted: string | null = null;
    try {
      wanted = new URLSearchParams(window.location.search).get("brand");
    } catch {
      return;
    }
    if (!wanted) return;
    if (wanted === ALL_BRANDS || crmBrands.some((b) => b.id === wanted)) {
      // Syncing from the URL (an external source) is what this effect is for.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (wanted !== crmBrandId) setCrmBrandId(wanted);
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("brand");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [pathname, ready, crmBrands, crmBrandId, setCrmBrandId]);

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
      crmBrands,
      crmBrandId,
      setCrmBrandId,
      crmBrand: crmBrandId === ALL_BRANDS ? null : crmBrands.find((b) => b.id === crmBrandId) ?? null,
    };
  }, [brands, brandId, setBrandId, ready, crmBrands, crmBrandId, setCrmBrandId]);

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
  crmBrands: [],
  crmBrandId: ALL_BRANDS,
  setCrmBrandId: () => {},
  crmBrand: null,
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
