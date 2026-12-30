/**
 * Links from a brand's card on the dashboard. They carry the brand (so the
 * header pick and every screen follow it) and, for the pipeline, the exact
 * pipeline to open, so a click lands on that brand only instead of the
 * combined view of every pipeline.
 */
export interface BrandPipelineRef {
  id: string
  pipeline_id: string | null
}

export function brandIdForPipeline(
  pipelineId: string,
  brands: readonly BrandPipelineRef[],
): string | null {
  return brands.find((b) => b.pipeline_id === pipelineId)?.id ?? null
}

export function pipelineHref(pipelineId: string, brands: readonly BrandPipelineRef[]): string {
  const params = new URLSearchParams({ pipeline: pipelineId })
  const brandId = brandIdForPipeline(pipelineId, brands)
  if (brandId) params.set('brand', brandId)
  return `/pipelines?${params.toString()}`
}

/** Any other page, opened scoped to the brand that owns `pipelineId`. */
export function brandScopedHref(
  path: string,
  pipelineId: string,
  brands: readonly BrandPipelineRef[],
): string {
  const brandId = brandIdForPipeline(pipelineId, brands)
  if (!brandId) return path
  const [base, query = ''] = path.split('?')
  const params = new URLSearchParams(query)
  params.set('brand', brandId)
  return `${base}?${params.toString()}`
}
