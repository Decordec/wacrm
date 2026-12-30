import { describe, expect, it } from 'vitest'

import { brandScopedHref, pipelineHref } from './brand-links'

const brands = [
  { id: 'b-dec', pipeline_id: 'p-dec' },
  { id: 'b-rmc', pipeline_id: 'p-rmc' },
]

describe('dashboard brand links', () => {
  it('opens the exact pipeline and its brand', () => {
    expect(pipelineHref('p-rmc', brands)).toBe('/pipelines?pipeline=p-rmc&brand=b-rmc')
  })

  it('still opens the pipeline when no brand owns it', () => {
    expect(pipelineHref('p-other', brands)).toBe('/pipelines?pipeline=p-other')
  })

  it('keeps existing query params on other pages', () => {
    expect(brandScopedHref('/settings?tab=whatsapp', 'p-dec', brands)).toBe(
      '/settings?tab=whatsapp&brand=b-dec',
    )
    expect(brandScopedHref('/leads', 'p-other', brands)).toBe('/leads')
  })
})
