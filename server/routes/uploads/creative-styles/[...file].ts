import { resolveCreativeStyleReferencePath } from '../../../utils/creative-styles'
import { createImageFileHandler } from '../../../utils/image-file-handler'

export default createImageFileHandler({
  resolvePath: file => resolveCreativeStyleReferencePath(`/uploads/creative-styles/${file}`),
  notFound: 'Imagen de referencia no encontrada.',
  extraMimeTypes: { '.gif': 'image/gif' }
})
