import { describe, expect, it } from 'vitest';

import { ALL_BRANDS, inBrand } from './use-brand';
import { automationInBrand } from '@/lib/automations/engine';

describe('inBrand', () => {
  it('shows everything under "all brands"', () => {
    expect(inBrand('b1', ALL_BRANDS)).toBe(true);
    expect(inBrand(null, ALL_BRANDS)).toBe(true);
  });
  it('shows a brand its own records plus shared ones', () => {
    expect(inBrand('b1', 'b1')).toBe(true);
    expect(inBrand(null, 'b1')).toBe(true);
    expect(inBrand('b2', 'b1')).toBe(false);
  });
});

describe('automationInBrand', () => {
  it('runs unscoped automations for every brand', () => {
    expect(automationInBrand({ whatsapp_config_id: null }, 'b1')).toBe(true);
    expect(automationInBrand({ whatsapp_config_id: undefined }, null)).toBe(true);
  });
  it('runs a scoped automation only for its brand', () => {
    expect(automationInBrand({ whatsapp_config_id: 'b1' }, 'b1')).toBe(true);
    expect(automationInBrand({ whatsapp_config_id: 'b1' }, 'b2')).toBe(false);
    expect(automationInBrand({ whatsapp_config_id: 'b1' }, null)).toBe(false);
  });
});
