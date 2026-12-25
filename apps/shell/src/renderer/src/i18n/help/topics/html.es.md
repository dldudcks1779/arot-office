# El editor HTML

El editor HTML abre .html / .htm con dos modos: **Vista previa** (la página renderizada) y **Código**.

- **Vista previa**: renderizado real; las hojas de estilo y las imágenes relativas se cargan junto al archivo.
- **Inspector de la vista previa**: haga clic para seleccionar un elemento, doble clic para editar su texto en el sitio, borrarlo con la barra de herramientas y Preguntar a la IA sobre la selección.
- **Diapositivas**: una página de diapositivas muestra una lista de diapositivas a la izquierda de la vista previa, dibujada por la propia página; haga clic en una para mostrarla. Una edición que recarga la vista previa vuelve a la diapositiva en la que estaba, y las teclas que escribe en el texto de una diapositiva nunca la pasan.
- **Modo de código**: edite el HTML; ctrl+F para buscar, Reemplazar todo guarda el marcado reescrito.
- **Guardar**: fiel byte a byte (se conservan el BOM, los CRLF y el salto de línea final); los guardados sin cambios no reescriben.
- **Zoom**: ctrl+rueda o pellizco escala la vista previa; ctrl+Z dentro de la vista previa deshace la última edición.
- **Ocultar a la IA**: en modo código, clic derecho sobre una selección — contenidos, valores de atributo, cadenas de script — y el modelo ve un marcador; la página renderizada nunca cambia (detalles en el capítulo del panel de IA).

## Editar diapositivas

La lista de diapositivas de la izquierda es el propio índice de la presentación: cada miniatura la dibuja la página y la diapositiva mostrada aparece resaltada en la lista.

- **Moverse entre diapositivas**: haga clic en una miniatura y use las flechas (o Re Pág/Av Pág, Inicio/Fin) para mostrar la diapositiva anterior, siguiente, primera o última. El foco se mueve con la lista, y la lista se desplaza para mantener visible la miniatura actual.
- **Añadir, copiar y eliminar**: haga clic derecho en una miniatura (o pulse Mayús+F10 o la tecla de menú) para Nueva diapositiva, Duplicar, Subir, Bajar y Eliminar. Las mismas acciones tienen teclas: Ctrl/Cmd+M o Intro añade una diapositiva después de la actual, Ctrl/Cmd+D la duplica, Supr o Retroceso la elimina y Ctrl/Cmd+Mayús+flecha arriba/abajo la mueve. También puede arrastrar una miniatura a otro lugar; una línea marca dónde caerá y Escape cancela el arrastre. La última diapositiva no se puede eliminar.
- **Desplazar una diapositiva ampliada**: la diapositiva se dibuja a su tamaño y se escala para caber. Al ampliarla, desplace con la rueda o mantenga pulsada la barra espaciadora (o el botón central del ratón) y arrastre para mover la vista. Mientras se mantiene la barra espaciadora se ve un cursor de mano; un toque de barra espaciadora en una página normal sigue bajando la página.
- **Editar texto y elementos**: haga doble clic en el texto de una diapositiva para editarlo en el sitio; Intro (o Mayús+Intro) inserta un salto de línea (`<br>`). Los elementos se copian, cortan, pegan y duplican con Ctrl/Cmd+C/X/V/D; sin nada seleccionado, lo pegado entra dentro de la diapositiva mostrada. El panel de estilo se abre como una columna junto a la diapositiva, así que nunca la tapa.
- **Buscar y deshacer**: Ctrl/Cmd+F busca en el código y pasa a la diapositiva que contiene la coincidencia; al cerrar la búsqueda, la vista vuelve a como estaba. Deshacer y rehacer también pasan a la diapositiva que cambiaron.
- **Notas del orador**: la franja bajo la diapositiva contiene las notas de la diapositiva mostrada. Se guardan en el lugar de notas propio de la página (`data-notes` o un elemento `aside.notes`, como ya usa la presentación) y se confirman al hacer clic fuera o pulsar Ctrl/Cmd+Intro. La franja se puede plegar y cambiar de alto arrastrando su borde superior.
- **Presentar**: F5 inicia la presentación a pantalla completa desde la diapositiva mostrada, Ctrl+F5 o Mayús+F5 la presenta dentro de la pestaña, y Escape o F5 la termina. Las teclas funcionan al momento sin hacer clic antes en la diapositiva.

## La barra de herramientas

Haga clic en cualquier elemento de la vista previa y una barra de herramientas flota por encima:

![La barra de herramientas flotante sobre un elemento seleccionado](img/html-toolbar.png)

- **Archivo e historial**: Guardar, Guardar como, Deshacer, Rehacer, Buscar; el interruptor de **Autoguardado** escribe los cambios a intervalos.
- Conmutador **Vista previa / Código**; **Pantalla completa** muestra la página a pantalla completa.
- **Formato**: negrita, cursiva, aumentar/reducir el tamaño de fuente; el **panel de estilo** del elemento seleccionado (colores y más).
- **Insertar**: título, párrafo, tabla, imagen (por enlace), más.
- **Acciones de imagen** (con una imagen seleccionada): recortar, **Quitar fondo**, reemplazar, bloquear proporción.
- **Acciones de elemento** (con un elemento seleccionado en el inspector de la vista previa): eliminar, duplicar, subir/bajar.
- **Botón de IA**: abre el panel de IA; pregunte directamente sobre el elemento seleccionado.

## Exportar

Menú Archivo, todo local y todo pregunta dónde poner el resultado:

- **Exportar como Word…** y **Exportar como PDF…** escriben un .docx o .pdf de verdad.
- **Exportar como ODT…** escribe un .odt (texto OpenDocument) con la misma conversión que la exportación a Word; si algo cambia o se pierde por el camino, verá la lista y confirmará antes.
- **Exportar como HTML de archivo único…** escribe un único .html con las imágenes incrustadas. No sobrescribirá el archivo que tengas abierto ahora y te dice cuántas imágenes no pudo incrustar.

## Insertar esqueleto

Para una página en blanco, **Insertar ▸ Insertar esqueleto** escribe un documento mínimo en modo estándar:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title></title>
  </head>
  <body></body>
</html>
```

Cada parte está ahí por un motivo, y por eso es un comando y no algo que haya que escribir a mano:

- el **doctype**, o la vista previa se ejecuta en modo quirks, donde el dimensionado de las cajas y la disposición de las tablas siguen reglas distintas de las que espera;
- el **`lang`**, o un lector de pantalla no tiene con qué idioma leer la página, y el navegador elige una fuente y un corrector ortográfico para el idioma equivocado;
- el **charset**, o una página de texto no latino puede mostrarse con los caracteres corruptos (mojibake).

La etiqueta meta de viewport se omite a propósito: esto se renderiza en un panel de escritorio, sin ningún viewport móvil que pueda afectar.

El `lang` sigue el idioma de la interfaz de la aplicación, así que el esqueleto que inserte es aquel para el que sus herramientas ya están configuradas. Edítelo libremente después.

El elemento solo aparece en modo edición, y solo mientras el documento esté vacío: una vez que hay contenido, no hay nada en lo que insertar un esqueleto.

## Editar ecuación

Escriba visualmente o edite LaTeX. El HTML guarda el código para editarlo después.

Elija Insertar ecuación en la barra, use el campo visual, las plantillas o LaTeX y aplique. Pulse una ecuación guardada en la vista previa para editarla. Para insertarla en línea, seleccione un párrafo y desactive la línea aparte; se añadirá al final del párrafo.

Una expresión que el compositor no admite no se pierde: la ecuación conserva su código LaTeX y muestra el texto sin formato en la página, para volver a abrirla y corregirla.
