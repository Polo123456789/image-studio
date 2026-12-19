import { computed, ref } from 'vue'
import type { AssetRecord } from '../../shared/types/assets'

export function useAssetFilters(
  assets: () => AssetRecord[],
  prioritize?: (a: AssetRecord, b: AssetRecord) => number
) {
  const search = ref('')
  const activeBrandFilter = ref('all')
  const globalAssetsCount = computed(() => assets().filter(asset => asset.brandId === null).length)

  const brandFilters = computed(() => {
    const brands = new Map<number, { id: string, label: string, count: number }>()
    for (const { brandId, brandName } of assets()) {
      if (brandId === null || !brandName) continue
      const filter = brands.get(brandId)
      if (filter) filter.count++
      else brands.set(brandId, { id: String(brandId), label: brandName, count: 1 })
    }
    return [
      { id: 'all', label: 'Todos', count: assets().length },
      { id: 'global', label: 'Global', count: globalAssetsCount.value },
      ...brands.values()
    ]
  })

  const filteredAssets = computed(() => {
    const filter = activeBrandFilter.value
    const brandId = filter === 'global' ? null : Number(filter)
    const term = search.value.trim().toLowerCase()
    return assets().filter(asset => {
      if (filter !== 'all' && asset.brandId !== brandId) return false
      if (!term) return true
      return [asset.name, asset.brandName || '', asset.description, asset.tags.join(' ')]
        .join(' ').toLowerCase().includes(term)
    }).sort((a, b) => prioritize?.(a, b) || b.createdAt.localeCompare(a.createdAt))
  })

  return { search, activeBrandFilter, globalAssetsCount, brandFilters, filteredAssets }
}
