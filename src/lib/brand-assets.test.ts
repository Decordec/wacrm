import { describe, expect, it } from "vitest";

import { BRANDS, brandForLabel } from "./brand-assets";

describe("brandForLabel", () => {
  it("matches each brand by its number label", () => {
    expect(brandForLabel("Decordec")).toBe(BRANDS.decordec);
    expect(brandForLabel("RMC Collections")).toBe(BRANDS.rmc);
    expect(brandForLabel("rmc")).toBe(BRANDS.rmc);
    expect(brandForLabel("Saze Home")).toBe(BRANDS.saze);
  });

  it("returns null for other labels", () => {
    expect(brandForLabel("Meta test number (App Review)")).toBeNull();
    expect(brandForLabel("")).toBeNull();
    expect(brandForLabel(null)).toBeNull();
    expect(brandForLabel("Farmco")).toBeNull();
  });
});
