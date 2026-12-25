# La pantalla de inicio: dónde están sus archivos

Inicio es la página de arranque de GenOffice: una barra de navegación a la izquierda y, a la derecha, los mosaicos de documentos nuevos, el botón **Abrir archivo** y su lista de archivos.

## Navegación en la barra lateral

- **Recientes**: los archivos que abrió recientemente. Cada fila lleva su momento: hoy, ayer o la fecha. En Configuración → General puedes ocultar la lista de Inicio o desactivar el registro. También puedes borrar la lista aquí.
- **Destacados**: los archivos que marcó como destacados. Pase el cursor por una fila y haga clic en la estrella para añadirlos o quitarlos. **Mover a grupo** en el menú ⋯ ordena los archivos destacados en grupos con nombre; la vista Destacados filtra por ellos.
- **Guía del usuario**: abre este manual.
- **Ask AI**: el panel de base de conocimiento — pregunta y recibe respuestas citadas desde tus archivos destacados (ver abajo).
- **Proyectos**: las carpetas (proyectos) con las que puede trabajar la IA. Cree un proyecto o use una carpeta existente, y abra uno para gestionar sus instrucciones, su memoria, sus archivos y sus chats. Véase [Proyectos](help://projects).
- **Carpetas**: los directorios que añade a la barra lateral con **Añadir carpeta…**, o que arrastra hasta ella desde el explorador de archivos. Cada uno se convierte en una raíz que puede abrir, en la que crear subcarpetas, renombrar y quitar; la que se quede sin conexión se muestra como no disponible y se puede quitar de la lista. **Nueva carpeta** crea otra.
- **La fila de abajo del todo**: muestra si hay una IA conectada —**Conectar IA**, o el nombre de la suscripción conectada— y abre Configuración.

Aquí no hay ninguna entrada Papelera. Los archivos borrados van a la papelera del sistema, y restaurarlos es asunto del sistema operativo.

## La lista de archivos

El título de la lista, los filtros por tipo (**Todos**, …) y el cuadro de búsqueda comparten una misma fila, y la lista aparece debajo en un único recuadro. Cada fila muestra un icono, el nombre del archivo, la fecha de modificación y más. El **menú ⋯** de la fila ofrece:

- **Abrir**, y **Mostrar en la carpeta** para localizar el archivo en el explorador de archivos.
- **Copiar ruta**.
- **Mover a carpeta…**: abre un selector de carpeta y mueve realmente el archivo; si el destino ya tiene un archivo con ese nombre, puede omitir, sobrescribir o renombrar.
- **Cambiar nombre**: en el sitio, la extensión se conserva automáticamente.
- **Destacar / Quitar de destacados** — los destacados persisten entre reinicios y siguen al archivo cuando lo renombra.
- **Duplicar**: crea una copia en la misma carpeta.
- **Eliminar**: mueve el archivo a la papelera del sistema; no es una eliminación definitiva.
- **Quitar de la lista**, en la vista **Recientes** de primer nivel, para quitar una entrada sin tocar el archivo.

### Varios archivos a la vez

Marque la casilla de una fila, o haga ⌘/ctrl-clic, para ir formando una selección; la casilla de la cabecera selecciona todo lo que aparece en ese momento, y una barra sobre la lista indica (**{n} seleccionados**) cuántos están seleccionados y ofrece **Mover a carpeta…** y **Eliminar archivos** para todo el conjunto. También puede arrastrar una selección múltiple sobre una carpeta de la barra lateral.

## Búsqueda

El cuadro de búsqueda de la fila que hay sobre la lista de archivos cubre dos cosas a la vez:

- **Nombres de archivo**: filtrado rápido por nombre.
- **Contenido de los archivos**: GenOffice indexa sus archivos en segundo plano (el texto de los .docx/odt/xlsx/pptx/pdf/md/html), así que buscar en el cuerpo del texto también encuentra archivos. El ámbito y los interruptores se ajustan en los ajustes de búsqueda.

## Crear nuevo

Los pequeños mosaicos bajo **Crear nuevo** crean un documento en un solo paso. Cada mosaico muestra el icono y el nombre del formato; al pasar el puntero por encima se ve la extensión. Al hacer clic en un mosaico se crea un archivo de ese tipo y se abre su editor: puede escribir de inmediato o dejar que la IA lo redacte (cada editor tiene un **botón de IA** en la cinta de opciones y **Pedir a la IA** en el menú contextual de la selección).

El archivo nuevo va a la carpeta seleccionada en la barra lateral; si no hay ninguna, va a la carpeta predeterminada.

Para ocultar mosaicos o cambiar su orden, usa **Documentos nuevos en Inicio** en Configuración → General. Un tipo desactivado solo desaparece de los mosaicos y de los menús Nuevo; sus archivos se siguen abriendo igual. En Inicio, ⌘N/Ctrl+N crea el primer tipo que sigue visible. Desactivar un editor en Configuración → Editores e IA es otra cosa: también desaparecen sus mosaicos y sus entradas de menú, y al abrir sus archivos se pregunta primero.

Qué hacen algunos de los mosaicos:

- **Docs** (.docx): un documento de texto en blanco en el editor Docs. El archivo se escribe en el disco solo al **guardar por primera vez**; los documentos nuevos se abren con el panel de IA desplegado (se desactiva en Configuración → «Abrir el panel de IA en documentos nuevos»).
- **Sheets** (.xlsx): una hoja de cálculo en blanco en el editor Sheets. Hasta que no guarde, no existe ningún archivo en el disco; el nombre queda reservado para el primer guardado. Tras la primera generación con IA, el archivo también se puede renombrar automáticamente según su contenido.
- **Slides** (.pptx): una presentación en blanco en el editor Slides.
- **Markdown** (.md): un documento Markdown en blanco en el editor Markdown.
- **HTML** (.html): una página web en blanco en el editor HTML.
- **PDF** (.pdf): distinto de los demás: **crea de inmediato** un PDF real en blanco de una sola página en la carpeta de destino y lo abre como un archivo normal (el editor PDF trabaja con archivos reales). Útil para anotar, censurar o añadir texto; el archivo se puede renombrar automáticamente según su contenido al guardarlo por primera vez.

Debajo de los mosaicos, el botón **Abrir archivo** abre un selector de archivos del sistema para Word (.docx/.doc/.odt), Excel (.xlsx/.xlsm/.xls/.csv/.tsv), PowerPoint (.pptx/.ppt), PDF, Markdown (.md/.markdown) y páginas web (.html/.htm). Permite seleccionar varios; cada archivo recibe su propia pestaña. Los archivos de texto (.txt, .json) también se abren aquí — aterrizan en la vista de código del editor Markdown. **Herramientas PDF ›**, a su lado, abre la ventana de [Herramientas PDF](help://pdf-tools).

> Sugerencia: Archivo ▸ Nuevo en la barra de menús crea los mismos tipos de documento (⌘N/Ctrl+N crea un documento de texto de forma predeterminada); arrastrar un archivo a la ventana lo abre.

## Pregunta a tu base de conocimiento

- Destaca primero archivos (cualquier tipo que la app lea); la cabecera del panel cuenta el corpus, y una base vacía te invita a destacar algo.
- Las respuestas citan los archivos de origen; haz clic en una cita para abrir el archivo en su editor.
- Necesita una IA conectada; véase [Conexión por suscripción](help://subscription). La conversación vive solo en memoria — cerrar la app la termina.
- Si elige un proyecto debajo del campo de entrada, también se buscan y se leen los archivos de esa carpeta, y el chat se guarda en ella para poder seguir en otro editor. Sin proyecto, el chat vive solo en memoria, como se indica arriba.
- La búsqueda usa el índice local de archivos, como la de Inicio; los archivos desaparecidos se salen del corpus sin ruido.
- Los grupos solo organizan la lista Destacados — la base de conocimiento siempre abarca todos los archivos destacados.
