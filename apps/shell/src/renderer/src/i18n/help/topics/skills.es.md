# Habilidades

Una habilidad es un conjunto de instrucciones de trabajo para la IA. Anote una sola vez algo que hace una y otra vez —los pasos para ordenar las notas de una reunión, el tono de un informe, los puntos que hay que revisar cada vez— y podrá llamarla en el panel de IA, o la IA la usará por su cuenta cuando venga al caso. Una habilidad es una carpeta con un archivo `SKILL.md` en un formato abierto, así que una habilidad creada en GenOffice también funciona tal cual en Claude Code o Codex.

## Activar y desactivar habilidades

**Configuración ▸ Habilidades** muestra las habilidades de este PC, agrupadas según su origen. Cada habilidad aparece con su nombre, como la muestran los agentes de programación. Use el cuadro de búsqueda de arriba para encontrar una por nombre o descripción. Una habilidad suya que tiene título muestra ese título en esta lista, en la lista de `/` y en las fichas, con el nombre en pequeño al lado. También puede buscar por el título. Un nombre puesto por la aplicación (`skill-…`) no se muestra junto al título.

| Origen                               | Qué contiene                                                     | Al principio |
| ------------------------------------ | ---------------------------------------------------------------- | ------------ |
| **Integradas**                       | Las habilidades que vienen con GenOffice                         | Activadas    |
| **Mis habilidades**                  | Las habilidades que usted añadió o creó (`~/.ieumoffice/skills`) | Activadas    |
| **Carpeta de habilidades de Claude** | Las habilidades de `~/.claude/skills`                            | Desactivadas |
| **Complementos de Claude**           | Las habilidades de los complementos de Claude instalados         | Desactivadas |
| **Carpeta de habilidades de Codex**  | Las habilidades de `~/.agents/skills`                            | Desactivadas |

- El interruptor activa o desactiva una habilidad. El mismo ajuste vale para el panel de IA de todos los editores, para Ask AI en Inicio y para la ventana del agente.
- Para una habilidad activada, elija **Decide la IA** o **Solo cuando se llama**. Al principio está en Decide la IA. Con Solo cuando se llama, la habilidad solo se usa cuando usted mismo la llama. En una habilidad desactivada esta opción sigue ahí, atenuada, para que pueda elegirla antes de volver a activarla.
- Habilidades de orígenes distintos pueden tener el mismo nombre. La etiqueta de origen de cada fila las distingue. Cuando dos habilidades con el mismo nombre están activadas, solo una aparece en la lista `/` y se usa: la primera en el orden Mis habilidades, Integradas, Carpeta de habilidades de Claude, Carpeta de habilidades de Codex, Complementos de Claude. La fila de la otra indica qué habilidad se usa en su lugar.
- El menú de más opciones tiene **Ver contenido**, **Editar** (solo mis habilidades), **Exportar (zip)** (solo mis habilidades) y **Abrir carpeta**. Las habilidades integradas no tienen **Abrir carpeta**. **Dónde se usa** abre directamente el lugar donde se eligen los editores en los que se usa la habilidad.
- Mis habilidades están en la carpeta `~/.ieumoffice/skills`. En Windows es `C:\Users\<nombre de usuario>\.ieumoffice\skills`. **Abrir carpeta**, en el menú de más opciones, abre la carpeta de la habilidad.
- **Mover a la papelera** lleva una de mis habilidades a la papelera del sistema, desde donde puede restaurarla. Si una habilidad con el mismo nombre de otro origen está desactivada, la confirmación muestra una casilla marcada para volver a activarla. Desmárquela para dejarla desactivada.
- Una habilidad integrada se oculta en lugar de eliminarse: elija **Ocultar**. **Volver a mostrar**, al final de la lista, la recupera tal como era al principio.
- Para cambiar una habilidad integrada o una de otro programa, elija **Copiar a mis habilidades**. La copia aparece en mis habilidades y la original se desactiva.
- Al exportar una habilidad con plantilla, el documento de plantilla también va en el zip. Compruebe que el documento no contenga información personal antes de exportarlo.
- **Exportar varias**, arriba en la página, pone las habilidades que marque en un solo archivo zip, con una carpeta por habilidad. Quien recibe el zip lo añade igual que cualquier zip de habilidades y puede elegir cuáles de sus habilidades instalar.

## Añadir una habilidad

1. En **Configuración ▸ Habilidades**, haga clic en **Añadir**.
2. Elija **Desde una carpeta**, **Desde un archivo zip**, **Desde texto pegado** o **Desde un enlace de GitHub**. Para el texto pegado, pegue el `SKILL.md` completo, desde su primera línea `---`, y haga clic en **Vista previa**. Para GitHub, escriba la dirección de un repositorio público, `owner/repo` o la página de una habilidad en skills.sh, y haga clic en **Buscar**.
3. Revise en la vista previa las habilidades encontradas. Muestra el número y el tamaño de los archivos, si hay scripts, las direcciones web que aparecen en el texto, el archivo de licencia y las líneas que conviene leer antes de instalar. **Ver contenido**, debajo de una habilidad, abre el texto de su `SKILL.md` y sus archivos de texto para leerlos antes de instalar.
4. Marque solo las habilidades que quiera instalar y haga clic en **Instalar**. Las habilidades instaladas quedan activadas desde el principio.

Debajo de la vista previa siempre se lee: «Instala habilidades solo de fuentes de confianza. Una habilidad da instrucciones a la IA y, en la ventana del agente, puede ejecutar scripts.» Lea una habilidad de origen desconocido antes de instalarla.

- Si mis habilidades ya tiene una con el mismo nombre, elija **Reemplazar** u **Omitir** en esa fila. **Reemplazar** conserva los ajustes de la habilidad: activada o no, Decide la IA / Solo cuando se llama y dónde se usa.
- También puede soltar el archivo zip de una habilidad o un archivo `SKILL.md` en cualquier ventana de GenOffice. Se abre **Configuración ▸ Habilidades** con la misma vista previa. Un zip cuenta como habilidad cuando `SKILL.md` está en su nivel superior o cada carpeta del nivel superior contiene uno; con cualquier otro zip soltado solo, **Configuración ▸ Habilidades** muestra «No se encontraron habilidades». Un archivo `SKILL.md` llega solo: ponga en un zip una habilidad que tenga más archivos.
- **Líneas que conviene leer antes de instalar**: son las líneas que piden a la IA que ignore las instrucciones anteriores, que le oculte algo o que siga instrucciones de una dirección externa, y las rutas `../` que apuntan fuera de la carpeta de la habilidad. Cada una muestra su archivo y su línea. No impiden la instalación, y una habilidad sin estas líneas no es segura por eso.
- Al descargar desde GitHub, GenOffice solo se conecta a `github.com`, `api.github.com` y `codeload.github.com`, y no envía ningún dato de inicio de sesión. Si el archivo comprimido es demasiado grande o no supera las comprobaciones de seguridad, no se instala nada.
- La página de una habilidad en skills.sh (`https://skills.sh/owner/repo/skill`) se lee como esa habilidad del repositorio de GitHub `owner/repo`. GenOffice no se conecta a skills.sh.
- **Nueva habilidad** abre un editor vacío donde usted mismo escribe el nombre, la descripción y las instrucciones. El campo **Título**, arriba del todo, admite un título en cualquier idioma; el nombre se rellena a partir del título y puede cambiarlo. Si una habilidad activada de otro origen tiene el mismo nombre, se le pregunta antes de guardar, y al guardar esa habilidad se desactiva. Si el título no tiene letras latinas ni números, el nombre se rellena con `skill-` seguido de unos caracteres. El nombre es lo que usan otros programas y la llamada con `/`, así que puede quedarse como está.

## Buscar actualizaciones

- En una habilidad instalada desde GitHub, **Buscar actualizaciones** en el menú de más opciones comprueba si hay contenido nuevo. Solo se contacta con GitHub cuando usted hace clic.
- Si no ha cambiado nada, aparece «Está al día». Si algo cambió, revise los archivos cambiados y la vista previa, y haga clic en **Actualizar**.
- Si usted editó la habilidad después de instalarla, también aparece «Se perderán tus propios cambios».
- Al actualizar se conservan el estado activado o desactivado de la habilidad, la elección entre Decide la IA y Solo cuando se llama y dónde se usa.

## Volver a una versión anterior

Cuando editas una de tus habilidades, instalas otra con el mismo nombre en su lugar o la actualizas, la versión anterior se conserva. No va a la papelera.

- **Versiones anteriores**, al final de **Ver contenido** o de **Editar**, enumera las versiones guardadas, de la más reciente a la más antigua, con cuándo y por qué se guardó cada una y su tamaño.
- **Ver diferencias** muestra qué líneas de `SKILL.md` volverían, cuáles desaparecerían y qué otros archivos cambiarían.
- **Volver a esta versión** vuelve a poner los archivos de esa versión tal como estaban. La versión actual también se guarda, así que puedes volver a ella. Si la habilidad está activada y cuándo se usa quedan como los dejaste.
- Las versiones guardadas permanecen hasta que las eliminas. **Eliminar** elimina una definitivamente.
- Las versiones están en la carpeta `~/.ieumoffice/skill-history`. **Mover a la papelera** en una habilidad envía también sus versiones guardadas a la papelera.

## Llamar a una habilidad en el panel de IA

1. Escriba `/` o `$` al principio del cuadro de entrada de la IA o justo después de un espacio. Aparece la lista de habilidades activadas.
2. Siga escribiendo para acotar la lista. Por ejemplo, `/meet` encuentra `meeting-minutes`. También sirven las palabras de la descripción, así que `/acta` funciona igual.
3. Elija una con las flechas y pulse Intro o Tab. La habilidad se convierte en una ficha encima del cuadro de entrada.
4. Escriba lo que quiere y envíelo. GenOffice añade el contenido de la habilidad a la solicitud.

- En el panel de IA de Excel, `$` solo abre la lista al principio del todo del cuadro de entrada, para no estorbar en direcciones de celda como `$A$1`.
- Puede añadir varias fichas y quitar una con ×. Esc solo cierra la lista; no detiene una ejecución de la IA.
- **Gestionar habilidades…**, al final de la lista, abre **Configuración ▸ Habilidades**.
- Las fichas se quedan en el mensaje enviado y en el chat guardado. Cuando vuelve a abrir un chat y envía de nuevo, se vuelve a leer el contenido actual de la habilidad. Una habilidad que entretanto se eliminó o se desactivó aparece como «No disponible» en su ficha.
- Si el texto de las habilidades que se envía junto es demasiado largo, aparece «Las habilidades son demasiado grandes para enviarlas» y no se envía nada.

## Habilidades que la IA usa por su cuenta

- De las habilidades activadas y configuradas con Decide la IA, la IA recibe los nombres y las descripciones en forma de lista. Cuando una encaja con la solicitud, la IA toma su contenido y la usa.
- Cuando la IA usa una habilidad, el chat dice «Se usó la habilidad 〈nombre〉».
- La IA decide a partir de la descripción si usa una habilidad. Una descripción que diga en qué casos debe usarse la habilidad le ayuda a elegir bien.

## Crear una habilidad pidiéndola

1. En el panel de IA, diga algo como «Guarda lo que acabamos de hacer como habilidad» o «Crea una habilidad que redacte los informes con nuestro estilo de la casa».
2. La IA extrae los pasos y las reglas que vale la pena repetir y muestra una tarjeta **Nueva habilidad**. Los valores usados solo esta vez, como nombres y fechas, quedan fuera de las instrucciones.
3. Revise y edite el nombre, la descripción y las instrucciones en la tarjeta. El nombre es lo que muestra la lista de habilidades y lo que se escribe después de `/`: letras minúsculas del alfabeto inglés, dígitos y guiones. El campo **Título**, encima del nombre, recibe el título que muestra la lista, en cualquier idioma.
4. Haga clic en **Guardar**. La nueva habilidad se añade a mis habilidades, queda activada y aparece enseguida en la lista de `/`.

- No se escribe ningún archivo hasta que hace clic en **Guardar**. Si hace clic en **Cancelar**, el chat la conserva solo como «Propuesta de habilidad sin guardar».
- También puede pedir que se cambie una habilidad existente, por ejemplo «Cambia la habilidad de actas a nuestra manera de hacerlas». La tarjeta se titula entonces **Cambiar habilidad**. Una de mis habilidades se sobrescribe con **Reemplazar**; una habilidad integrada o de otro programa se guarda como copia en mis habilidades y la original se desactiva.

## Elegir dónde se usa una habilidad

Una habilidad que solo sirve para un tipo de documento, como dar estilo a diapositivas u ordenar una hoja de cálculo, puede mostrarse solo en el panel de IA de ese editor. En los demás editores, la lista `/` y la lista de habilidades que la IA usa por su cuenta se acortan, y la IA elige mejor la habilidad adecuada.

- Para una de mis habilidades, abre **Editar** y elige **Todos los editores** o **Solo estos editores** en **Dónde se usa**. Los editores elegidos se escriben en el archivo de la habilidad, así que la acompañan al exportarla o al llevarla a otro programa. **Solo estos editores** empieza sin ningún editor marcado; **Marcar todos** y **Desmarcar todos** los cambian todos de una vez.
- Para una habilidad integrada o de otro programa, cámbialo en **Dónde se usa** dentro de **Ver contenido**. Se guarda solo en la configuración de este PC; el archivo de la habilidad no cambia.
- Una habilidad que no se usa en todos los editores lo indica en su fila, por ejemplo «Se usa en: Presentación».
- Cuando la IA crea una habilidad que solo sirve para un formato, propone también dónde usarla; si no, la deja en todos los editores. Puedes cambiarlo en **Dónde se usa** en la tarjeta antes de guardar.
- Preguntar a la IA en Inicio y la ventana del agente usan todas las habilidades activadas, sin importar dónde se usen.

## Añadir un documento como plantilla

Cuando crea una habilidad en el panel de IA de un editor, el documento actual puede ir con ella como plantilla. Marque **Guardar también este documento como plantilla** en la tarjeta y el botón se convierte en dos.

- **Crear una plantilla en blanco**: se abre una copia del documento en una pestaña nueva, «Vista previa de la plantilla - 〈título〉», y la IA de esa pestaña vacía los valores rellenados, como nombres, fechas e información personal. Revise la pestaña, cambie más cosas a mano si hace falta y haga clic en **Guardar esta pestaña como plantilla**; la pestaña tal como está en ese momento pasa a ser la plantilla.
- **Guardar el documento tal cual**: guarda el documento actual como plantilla sin cambios. Si el documento tiene partes que usted ocultó a la IA, este botón queda bloqueado, para que el contenido oculto no acabe tal cual en la plantilla.
- La plantilla se guarda como copia del documento dentro de la carpeta de la habilidad. El documento original no cambia.

## Usar una habilidad con plantilla

- Una habilidad con plantilla muestra **Incluye plantilla** en la lista.
- Llámela como ficha y envíe: se abre una copia de la plantilla como documento nuevo sin título, y la IA de esa pestaña continúa con su solicitud. El panel original conserva «Se trabaja con la plantilla en una pestaña nueva» e **Ir a la pestaña**.
- Cuando la IA elige por su cuenta una habilidad con plantilla, no se abre ninguna pestaña de inmediato. En su lugar, el chat muestra un botón **Abrir un documento nuevo con esta plantilla**.
- Si la llamas en un documento que ya tiene contenido, pregunta dónde trabajar en lugar de abrir una pestaña enseguida. **Hacerlo en este documento** modifica el documento actual según la habilidad, sin pestaña nueva (no se abre el archivo de plantilla). **Documento nuevo desde la plantilla (adjuntar este)** abre la copia de la plantilla en una pestaña nueva y envía el documento actual al panel de IA de esa pestaña como adjunto. Para adjuntarlo, el documento actual debe estar guardado. Si nunca se guardó o tiene cambios sin guardar, el panel lo indica, y **Abrir sin adjuntar** abre la copia sin él. El botón que aparece cuando la IA usa por sí misma una habilidad con plantilla también adjunta un documento con contenido. Los editores de Markdown y PDF no admiten adjuntos, así que una plantilla que se abre allí no recibe nada.
- Normalmente usted elige dónde va el documento nuevo la primera vez que lo guarda. Los editores de Markdown y HTML guardan en la carpeta predeterminada como siempre. El archivo de plantilla en sí se queda como estaba.

## Habilidades con scripts

- En el panel de IA normal y en Ask AI de Inicio, los scripts de una habilidad nunca se ejecutan. Solo el texto de la habilidad llega a la IA.
- Una habilidad con scripts muestra **Incluye scripts · funciona por completo en la ventana del agente**, y al añadirla como ficha aparece «Los scripts de esta habilidad no se ejecutan en el panel de IA normal». El envío no se bloquea.
- `hangeul-gosu` no muestra esta etiqueta, y el aviso no aparece en el panel de IA del editor de Hangul. Allí la aplicación crea el documento por sí misma con el Python que incluye.
- Para usar también los scripts, llame a la habilidad en la ventana del agente. Consulte [Modo agente](help://agent-mode).

## Habilidades integradas

| Habilidad                     | Qué hace                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `meeting-minutes`             | Convierte las notas de una reunión en un acta que muestra las decisiones y las tareas                                                                                                                                                                                                                                                            |
| `internal-comms`              | Redacta avisos, boletines, informes de avance, preguntas frecuentes y otros textos internos                                                                                                                                                                                                                                                      |
| `humanizer`                   | Busca las expresiones que suenan escritas por una IA y las vuelve naturales                                                                                                                                                                                                                                                                      |
| `copy-editing`                | Repasa un texto en inglés ya escrito para hacerlo más claro y conciso                                                                                                                                                                                                                                                                            |
| `find-skills`                 | Busca en la ventana del agente las habilidades que necesita y propone instalarlas                                                                                                                                                                                                                                                                |
| `administration-report`       | Ajusta un informe a la guía del Ministerio del Interior y Seguridad de Corea: frases redactadas, numeración estándar, fuentes disponibles en cualquier equipo, tablas sencillas                                                                                                                                                                  |
| `administration-report-draft` | Escribe un informe administrativo desde cero con el formato del ministerio: secciones, numeración Ⅰ·1·가, frases redactadas, títulos de tablas y fuentes disponibles                                                                                                                                                                             |
| `docx`                        | Solo funciona en la ventana del agente. Ejecuta scripts para crear, editar y leer archivos .docx en la carpeta del proyecto. Python y los paquetes que usa vienen con la aplicación. Algunos pasos necesitan que este PC tenga instalado un programa como LibreOffice o pandoc                                                                   |
| `pptx`                        | Solo funciona en la ventana del agente. Ejecuta scripts para crear, editar y leer archivos .pptx en la carpeta del proyecto. Python y los paquetes que usa vienen con la aplicación. Algunos pasos necesitan que este PC tenga instalado un programa como LibreOffice o Poppler                                                                  |
| `xlsx`                        | Solo funciona en la ventana del agente. Ejecuta scripts para crear y editar archivos .xlsx en la carpeta del proyecto y recalcular sus fórmulas. Python y los paquetes que usa vienen con la aplicación. Algunos pasos necesitan que este PC tenga instalado un programa como LibreOffice                                                        |
| `pdf`                         | Solo funciona en la ventana del agente. Ejecuta scripts para leer, combinar y dividir archivos .pdf en la carpeta del proyecto y rellenar formularios. Python y los paquetes que usa vienen con la aplicación. Algunos pasos necesitan que este PC tenga instalado un programa como Poppler o qpdf                                               |
| `hangeul-gosu`                | Crea documentos Hangul (.hwpx) con un diseño cuidado: informes, planes, oficios, avisos, boletines y fichas de actividades. También rellena los formularios recibidos y revisa la redacción, las cifras y la impresión. Todo lo necesario viene con la aplicación, así que no hay que instalar nada más                                          |
| `hwp-document`                | Redacta un documento .hwp o .hwpx nuevo desde cero: elige la estructura de un informe, plan, aviso, oficio o acta, escribe en el estilo del documento y revisa el resultado                                                                                                                                                                      |
| `hwp-worksheet`               | Crea en documento Hangul una evaluación formativa, una ficha de trabajo o un cuestionario: preguntas ligadas a los objetivos de aprendizaje, opciones incorrectas que revelan errores de comprensión, un diseño A4 con línea para el nombre y líneas de respuesta, y una página de soluciones que explica cada opción incorrecta                 |
| `school-documents`            | Redacta en documento Hangul los documentos administrativos de una escuela (borradores y cartas oficiales, planes, circulares a las familias, informes de resultados, actas): pide los datos necesarios, deja lo desconocido como ○○, escribe fechas, horas, importes y anexos según las normas oficiales y comprueba las cuentas del presupuesto |
| `mindmap`                     | Construye un mapa mental a partir de un tema o de materiales: de tres a siete ramas principales equilibradas, títulos cortos con el detalle en las notas y una revisión de la estructura al final                                                                                                                                                |
| `diagram`                     | Dibuja un diagrama claro: elige el tipo adecuado, mantiene una sola dirección, etiquetas cortas y pocos colores, y revisa solapamientos y formas sueltas                                                                                                                                                                                         |
| `html-document`               | Crea un documento HTML que se lee bien en pantalla y se imprime limpio: define primero el lector, la extensión y el papel, y luego revisa las páginas y el contenido                                                                                                                                                                             |

`copy-editing` está pensada para textos de marketing en inglés. `find-skills` solo funciona en la ventana del agente. En **Ver contenido** de una habilidad integrada, la descripción aparece en el idioma de la interfaz y las instrucciones son el texto que recibe la IA, mostrado tal cual (en inglés). `docx`, `pptx`, `xlsx` y `pdf` solo funcionan en la ventana del agente; ejecutan scripts con el Python y los paquetes que vienen con la aplicación, y algunos pasos necesitan que este PC tenga instalados programas como LibreOffice, pandoc o Poppler. `hwp-document`, `mindmap`, `diagram` y `html-document` solo se usan en el editor para el que está escrito cada uno. `hangeul-gosu` crea documentos Hangul en el panel de IA del editor Hangul y en la ventana del agente. Todo lo necesario viene con la aplicación, así que no hay que instalar nada más. Las habilidades Hangul anteriores `hwp-document`, `hwp-worksheet`, `school-documents` y `hwp-official-prose` se integran en ella y ya no aparecen en la lista; solo vuelven cuando la aplicación no puede usar el Python que incluye. En el editor Hangul, `administration-report` y `administration-report-draft` también le ceden el sitio. Los exámenes se siguen haciendo con `hwp-exam-paper`. Si desactivas u ocultas `hangeul-gosu`, las habilidades de Hangul anteriores y las dos habilidades administrativas también vuelven al editor de Hangul.

## En la ventana del agente

- La ventana del agente sigue los mismos ajustes de activación de **Configuración ▸ Habilidades**, y en su cuadro de entrada las habilidades se llaman igual, con `/` o `$`.
- Las habilidades de `.claude/skills` y `.agents/skills` de la carpeta del proyecto se usan en esa sesión sin necesidad de activarlas.
- La lista de habilidades queda fijada al iniciar la sesión. Si activa o desactiva habilidades durante una sesión, aparece «Las habilidades modificadas se aplican a partir de la próxima sesión».
- Cuando el agente crea una habilidad, aparece la misma tarjeta en la ventana. Para la plantilla, elija entre los documentos abiertos en pestañas y los archivos de la carpeta del proyecto.
- Cuando el agente encuentra una habilidad que vale la pena instalar, aparece una propuesta de instalación. Ábrala con **Abrir vista previa** y haga clic usted mismo en **Instalar**; si no, no se instala nada. Una habilidad instalada está disponible a partir de la próxima sesión.
