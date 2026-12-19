import { resolveCreativeStyleReferencePath } from '../../../utils/creative-styles'
import { createImageFileHandler } from '../../../utils/image-file-handler'

export default createImageFileHandler(
  '/uploads/creative-styles/', resolveCreativeStyleReferencePath, 'Imagen de referencia no encontrada.',
  { '.gif': 'image/gif' }
)
