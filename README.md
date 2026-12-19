# Image Studio

## Revisión de imágenes

En el estudio, los pulgares sobre cada imagen permiten marcarla como buena o mala. Pulsar de nuevo la misma evaluación la retira. La evaluación pertenece a esa versión: regenerar crea una imagen pendiente y conserva las evaluaciones anteriores.

Mientras haya imágenes generadas sin revisar, un botón flotante inferior muestra el contador y abre la revisión individual a pantalla completa. La cola incluye las versiones anteriores que sigan pendientes. No incluye formatos sin imagen ni conceptos descartados.

- **← / →:** mala / buena y pasar a la siguiente imagen.
- **Espacio:** dejar para después, sin evaluar.
- **Ctrl / ⌘ Z:** deshacer la última evaluación de esta sesión de edición.
- **R:** marcar la versión actual como mala y regenerarla.
- **Escape:** salir; las evaluaciones confirmadas ya están guardadas.

El botón Regenerar de la cola guarda primero la evaluación mala y usa el prompt y formato de esa versión para generar otra. Si no se puede guardar la evaluación, no inicia la generación. Permite seguir revisando mientras se genera otra. Si la nueva versión llega durante la revisión, va al final; si llega cuando la revisión ya terminó, queda pendiente para la próxima entrada. La nueva versión queda sin evaluar. Si falla, la original conserva la evaluación mala y aparece el error. La versión reemplazada sigue en el historial.

La revisión permite salir y retomar los pendientes, y muestra un resumen al terminar o posponer todas las imágenes. No borra imágenes ni modifica generación, aprobación o exportación según la evaluación.

## Exportación ZIP

El botón principal exporta sólo imágenes buenas. Si ninguna versión activa exportable está evaluada, conserva el comportamiento de exportar todas. El desplegable permite incluir también los conceptos etiquetados como mixtos, con sus imágenes malas y sin evaluar, o exportar todas las activas. Todas las opciones incluyen únicamente la versión activa de cada formato con arte final, sin historial ni conceptos descartados.

## Actualización de base de datos

En la rama experimental `experiment/reduce-code-bold`, la instalación parte de una
base vacía y usa `bun run db:migrate`. Los comandos antiguos de conversión
`db:migrate-production`, `db:migrate-images` y `db:verify-images` se retiraron;
no son un procedimiento de actualización de instalaciones anteriores. El respaldo
y la restauración desde la app conservan su formato actual y sus protecciones.

Antes de ejecutar la nueva versión:

```sh
bun run db:migrate
```

La migración `0013_chilly_tomas` agrega `studio_variants.review_rating`, inicialmente nulo. La migración `0014_tired_diamondback` agrega `studio_variants.review_excluded` para conservar la exclusión de versiones reemplazadas sin marcarlas como buenas o malas. Los backups de los dos esquemas anteriores se actualizan en una copia temporal al restaurarlos; los nuevos incluyen las evaluaciones.

## Filtro de revisión

El selector de la revisión permite ver todas las pendientes, sólo las versiones seleccionadas actualmente en el estudio o la última tanda con imágenes recibida en esta sesión. Esta última opción se habilita al generar, regenerar o finalizar imágenes; no se infiere de fechas ni se reconstruye al recargar. Una generación fallida no sustituye la última tanda con imágenes.

Al revisar una tanda, sus imágenes pendientes se conservan y las nuevas llegadas se añaden al final. Cambiar de filtro reinicia el recorrido y los aplazamientos, conservando las evaluaciones. El contador flotante siempre indica todas las pendientes del proyecto.

## Bandeja de regeneraciones

La bandeja flotante está disponible tanto en la revisión como en el resto de la app. Muestra las regeneraciones iniciadas desde los pulgares o desde el botón habitual del estudio, con filtros por actividad en curso, resultados listos y errores.

Pulsar una fila en curso lleva al concepto, formato y versión original en el estudio. Pulsar un resultado listo abre exactamente la versión generada, aunque se haya seleccionado otra después. Desde otra sección de la app, la bandeja navega al proyecto correspondiente. Dentro de la revisión, estos enlaces salen al estudio conservando las evaluaciones.

Reintentar conserva el prompt, formato, tamaño, versión de referencia y modo de la solicitud original. Un reintento exitoso retira el error anterior. La actividad se conserva al navegar entre secciones durante esta sesión de la app; la lista no se reconstruye al recargar la página.

## Uso desde el teléfono

En pantallas de menos de 1024 px, Conceptos muestra una propuesta cada vez, con selector y botones anterior/siguiente. Los formatos son pestañas compactas; prompt, historial y acciones avanzadas se despliegan desde «Prompt, versiones y detalles». Los enlaces de la bandeja de regeneraciones seleccionan también el concepto correspondiente.

La revisión usa una imagen grande con evaluación, regeneración, aplazamiento y deshacer bajo la imagen. Los filtros se abren desde la cabecera. Las evaluaciones y los alcances de exportación mantienen las mismas reglas que en escritorio.

El brief se divide en Brief, Referencias y Salida. «Guardar borrador en este teléfono» guarda una copia en el almacenamiento local del navegador; se recupera de forma explícita y se elimina al crear el proyecto. No se sincroniza entre dispositivos y depende de que el navegador permita almacenamiento local.

Marcas y guías separan lista y editor en móvil. Configuración permite abrir una sección; guardar o restaurar afecta a esa sección, mientras que escritorio conserva el formulario completo. Biblioteca y Assets usan dos columnas. Los editores y el detalle de imagen usan diálogos a pantalla completa en teléfonos, con navegación por teclado y bloqueo del fondo.
