import { resolveGeneratedImagePath } from '../../../utils/generated-images'
import { createImageFileHandler } from '../../../utils/image-file-handler'

export default createImageFileHandler(
  '/uploads/generated/', resolveGeneratedImagePath, 'Imagen no encontrada.'
)
