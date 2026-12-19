import { resolve, sep } from 'node:path'

import { assetsDirectory } from '../../../utils/assets'
import { createImageFileHandler } from '../../../utils/image-file-handler'

function resolveRequestedAssetPath(requestedPath: string) {
  const absoluteFilePath = resolve(assetsDirectory, requestedPath)
  const normalizedAssetsDirectory = `${assetsDirectory}${sep}`

  if (absoluteFilePath !== assetsDirectory && !absoluteFilePath.startsWith(normalizedAssetsDirectory)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Asset not found'
    })
  }

  return absoluteFilePath
}

export default createImageFileHandler(
  '', resolveRequestedAssetPath, 'Asset not found',
  { '.gif': 'image/gif', '.svg': 'image/svg+xml' },
  { nosniff: false }
)
