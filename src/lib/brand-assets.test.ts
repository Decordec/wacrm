import { describe, expect, it } from "vitest";

import { BRANDS, brandForLabel, brandStageColor } from "./brand-assets";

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

describe("brandStageColor", () => {
  it("walks the brand palette and holds the last colour", () => {
    expect(brandStageColor(BRANDS.saze, 0)).toBe("#A79E94");
    expect(brandStageColor(BRANDS.saze, 4)).toBe("#0E2A18");
    expect(brandStageColor(BRANDS.saze, 9)).toBe("#0E2A18");
    expect(brandStageColor(BRANDS.rmc, 2)).toBe(BRANDS.decordec.stageColors[2]);
  });
});
