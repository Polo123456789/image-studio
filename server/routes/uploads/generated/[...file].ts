import { resolveGeneratedImagePath } from '../../../utils/generated-images'
import { createImageFileHandler } from '../../../utils/image-file-handler'

export default createImageFileHandler({
  resolvePath: file => resolveGeneratedImagePath(`/uploads/generated/${file}`),
  notFound: 'Imagen no encontrada.'
})
