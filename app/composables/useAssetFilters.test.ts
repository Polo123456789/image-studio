import { expect, test } from 'bun:test'
import { ref } from 'vue'
import { useAssetFilters } from './useAssetFilters'
import type { AssetRecord } from '../../shared/types/assets'

function asset(id: number, brandId: number | null, brandName: string | null, createdAt: string): AssetRecord {
  return { id, brandId, brandName, createdAt, updatedAt: createdAt, name: 'Item ' + id,
    description: 'Blue ocean', tags: ['sea', 'foam'], fileUrl: '', fileSize: 1,
    originalFileName: 'photo.png', mimeType: 'image/png', hash: String(id) }
}

test('asset filters keep encounter order, duplicate counts, unnamed brands and independent selection', () => {
  const source = ref([
    asset(1, 4, 'Four', '2025'), asset(2, null, null, '2026'), asset(3, 2, 'Two', '2026'),
    asset(4, 4, 'Four', '2024'), asset(5, 1, null, '2023')
  ])
  const selected = ref(4)
  const library = useAssetFilters(() => source.value)
  const picker = useAssetFilters(() => source.value, (a, b) => Number(b.id === selected.value) - Number(a.id === selected.value))
  const ids = (view: typeof library) => view.filteredAssets.value.map(item => item.id)
  expect(library.brandFilters.value.map(item => [item.id, item.count])).toEqual([['all', 5], ['global', 1], ['4', 2], ['2', 1]])
  expect(ids(library)).toEqual([2, 3, 1, 4, 5])
  expect(ids(picker)).toEqual([4, 2, 3, 1, 5])
  selected.value = 1
  expect(ids(picker)).toEqual([1, 2, 3, 4, 5])
  picker.search.value = '  four BLUE '
  expect(ids(picker)).toEqual([1, 4])
  library.activeBrandFilter.value = 'global'
  library.search.value = 'sea foam'
  expect(ids(library)).toEqual([2])
  library.activeBrandFilter.value = '1'
  expect(ids(library)).toEqual([5])
  library.activeBrandFilter.value = 'bad'
  expect(ids(library)).toEqual([])
  expect(source.value.map(item => item.id)).toEqual([1, 2, 3, 4, 5])
  source.value = []
  expect(ids(picker)).toEqual([])
  expect(library.globalAssetsCount.value).toBe(0)
})
