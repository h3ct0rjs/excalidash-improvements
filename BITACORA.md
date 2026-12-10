# Bitácora

Registro de lo que se va añadiendo a este fork, versión por versión, con la más reciente arriba. Lo pendiente está en [`ROADMAP.md`](ROADMAP.md) y el detalle técnico de cada cambio en [`FORK.md`](FORK.md).

Cada versión se publica como `ghcr.io/h3ct0rjs/excalidash-frontend` y `excalidash-backend` con la misma etiqueta.

## 0.7.0-animate.16 — 2026-12-10

**Tercer lote: presentaciones y ajustes tras las revisiones** (ROADMAP 3, 5, 6, 7, 11, 13 y 20)

- **Revelar paso a paso** (3): casilla "Reveal step by step" por diapositiva; cada avance muestra un elemento más antes de pasar a la siguiente.
- **Cambios en vivo** (3): la presentación sigue los cambios hechos en el dibujo mientras se presenta.
- **Añadir diapositiva** (3): botón "Add slide" en el panel Slides.
- **Notas** (13): ya no pisan los cambios de un colaborador y se guardan al ocultar o cerrar la pestaña.
- **Búsqueda dentro de los dibujos** (20): límite propio de 30 búsquedas por minuto por usuario, tope de 300 dibujos o 4 MB por búsqueda, encuentra texto partido en líneas y letras acentuadas, y el fragmento se ve en la tarjeta.
- **Exportación por lotes** (5): se detiene hacia los 300 MB y lista lo omitido; cancelar responde antes.
- **Subcolecciones** (7): menos peticiones al cambiar de colección o al renombrar, mover o borrar.
- **Favoritos** (6): aparecen justo después de importar un respaldo.
- **Respaldos programados** (11): si falla uno, aviso rojo en Admin y un correo a los administradores (si hay correo configurado). El estado se guarda en `excalidash-backup-status.json` junto a los respaldos.
- Frontend y backend, sin cambios de base de datos.

## 0.7.0-animate.15 — 2026-12-10

**Segundo lote del backlog** (ROADMAP 6, 12, 13, 15, 17 y 20)

- **Notas y vista de presentador** (13): cada diapositiva puede llevar notas (botón "Notes" en su fila del panel Slides). Al presentar, la tecla P abre una ventana aparte con la diapositiva actual, la siguiente, las notas y un cronómetro; el público solo ve la diapositiva.
- **PDF de la baraja** (15): "Print / save as PDF" en el panel Slides abre el diálogo de impresión con una página por diapositiva. PPTX sigue pendiente.
- **Minimapa** (17): botón nuevo en la cabecera del editor; clic o arrastre en el minimapa mueve el lienzo. Apagado por defecto.
- **Búsqueda dentro de los dibujos** (20): interruptor junto al buscador del panel; encuentra texto de los dibujos y nombres de marcos, y muestra el fragmento encontrado. Revisa como mucho los 300 candidatos más recientes por búsqueda.
- **Favoritos en respaldos** (6): el respaldo de cuenta guarda las estrellas de tus dibujos y la importación las restaura.
- **Páginas de error en español** (12): la 404 y la de error siguen el idioma de la preferencia o del navegador.
- El correo de restablecer contraseña dice ExcaliMagic.
- Frontend y backend, sin cambios de base de datos.

## 0.7.0-animate.14 — 2026-12-10

**Lote de mejoras del backlog** (ROADMAP 3, 4, 5, 6, 7 y 9)

- **Exportación por lotes** (5): en el panel, con varios dibujos seleccionados, el botón de descarga ofrece `.excalidraw`, PNG o SVG y baja un solo zip. Sin selección y dentro de una colección, exporta la colección entera. Máximo 200 dibujos; los que fallen quedan listados en `failed.txt`.
- **Subcolecciones** (7): botón "Include subcollections" en el panel para ver también los dibujos de las subcolecciones. Se recuerda por navegador.
- **Presentaciones** (3):
  - Enlace directo: `?present=1` abre presentando; `&slide=N` elige la diapositiva y `&auto=SEGUNDOS` avanza sola. El panel Slides tiene un botón para copiar el enlace.
  - Puntero láser con la tecla L o el botón de la barra.
  - Fundido suave entre diapositivas.
  - Los marcos pegados o de plantilla que repiten número de orden pasan al final.
  - Las vistas previas del panel se dibujan solo al entrar en pantalla.
- **Favoritos** (6): estrella en la cabecera del editor.
- **Plantillas** (4): la paleta de comandos ofrece "New from template: …".
- **GIF** (9): casilla "Transparent background" al exportar una animación como GIF.
- Solo frontend, sin cambios de base de datos.

## 0.7.0-animate.13 — 2026-12-08

**ExcaliMagic** (ROADMAP 12)

- La app se llama ahora **ExcaliMagic**: en la barra lateral, la cabecera y el título de las pestañas.
- El formato de respaldo (`.excalidash`), los correos y los repositorios conservan el nombre ExcaliDash.

## 0.7.0-animate.12 — 2026-12-08

**Correcciones tras la revisión de presentaciones** (ROADMAP 3)

- En modo presentación, Enter o Espacio sobre un botón enfocado pulsan ese botón (antes pasaban de diapositiva).
- El tabulador se queda en los controles de la presentación y, al salir, el foco vuelve al botón **Slides**.
- La paleta de comandos ya no se abre oculta detrás de la presentación.
- Las vistas previas del panel solo se redibujan para la diapositiva que cambió.
- El orden por defecto de los marcos es estable también cuando están escalonados.
- El panel ya no aparece vacío si se abre antes de que el editor termine de cargar.
- "Try again" en `/error` lleva al inicio en lugar de recargar la misma página.

## 0.7.0-animate.11 — 2026-12-08

**Presentaciones** (ROADMAP 3)

- Botón **Slides** en la cabecera del editor: cada marco (frame) del dibujo es una diapositiva, con su vista previa.
- Se reordenan arrastrando o con las flechas del panel; el orden se guarda con el dibujo.
- **Present** abre el modo presentación a pantalla completa: flechas, Espacio, Inicio, Fin y Esc. Se puede empezar desde cualquier diapositiva.
- Las animaciones del panel Animate se reproducen al mostrar cada diapositiva.
- Funciona también desde un enlace compartido de solo lectura (sin reordenar).
- Solo frontend; sin cambios en la base de datos.

**El maguito y las páginas de error** (ROADMAP 12)

- El logo y el favicon son ahora el mago en pixel art del sitio de sesiones de re:Invent.
- Página 404 propia para direcciones que no existen (antes redirigían al inicio).
- Página de error con el mago ("Are you lost?") cuando la app falla al pintar o no puede hablar con el servidor.
- El nombre sigue siendo "ExcaliDash"; cambiarlo queda pendiente en el ROADMAP.

**Backlog**

- Revisadas las funciones de Excalidraw+ y añadidas ocho ideas al ROADMAP como pendientes (13 a 20): vista de presentador con notas, mando desde el móvil, exportar diapositivas a PDF/PPTX, comentarios, minimapa, servidor MCP, texto/Mermaid a diagrama y búsqueda dentro de los dibujos.

## 0.7.0-animate.10 — 2026-12-08

**Plantillas** (ROADMAP 4)

- Los dibujos de una colección propia de primer nivel llamada `Templates` aparecen en un menú junto a **New Drawing**.
- Al elegir una se crea una copia con el nombre de la plantilla, en la colección abierta, y se abre en el editor.
- Solo frontend; sin cambios en la base de datos.

## 0.7.0-animate.9 — 2026-12-08

**Respaldos programados desde Admin** (ROADMAP 11)

- Tarjeta "Database backups" en la página de Admin: activar o desactivar, frecuencia (de cada hora a semanal, o una expresión cron) y días de retención.
- Botón **Back up now** y lista de respaldos guardados, con descarga y borrado.
- Las variables `BACKUP_SCHEDULE` y `BACKUP_RETENTION_DAYS` siguen siendo el valor por defecto hasta que se guarda algo en la tarjeta.
- Migración: tres columnas opcionales en `SystemConfig`.

## 0.7.0-animate.8 — 2026-12-08

**Favoritos, recientes y colecciones anidadas** (ROADMAP 6 y 7)

- Estrella en las tarjetas, en su menú y en el árbol de la barra lateral; los favoritos y los cinco últimos dibujos abiertos se listan arriba en la barra.
- Colecciones dentro de colecciones, hasta 6 niveles: "New Subcollection", "Move to" y arrastrar una colección sobre otra.
- Al borrar una colección, sus subcolecciones suben un nivel.
- Primera versión con backend propio del fork (`publish-backend.yml`). Migración: tabla `DrawingMark` y columna `Collection.parentId`.

## 0.7.0-animate.7 — 2026-12-04

**Animación de grupos y figuras** (ROADMAP 10)

- Cada grupo es un elemento en el panel Animate; **Pulse** o **Fade in** se aplica a todos sus miembros.
- Una figura suelta se puede animar al seleccionarla.
- La exportación a GIF o vídeo también se abre desde el panel Animate.

## 0.7.0-animate.6 — 2026-12-04

**Exportar animaciones** (ROADMAP 9)

- Botón **Export animation** en el editor: GIF o vídeo (MP4 si el navegador puede grabarlo, si no WebM).
- Opciones de tamaño, fotogramas por segundo y duración.

## 0.7.0-animate.5 — 2026-12-03

**Árbol de la barra lateral, paleta de comandos y búsqueda en la librería** (ROADMAP 1, 2 y 8)

- El árbol recuerda qué colecciones están abiertas; los dibujos se pueden arrastrar entre colecciones y tienen menú contextual (renombrar, duplicar, mover, papelera).
- Paleta de comandos con Cmd/Ctrl+K (Cmd/Ctrl+Shift+K en el editor) para abrir dibujos, colecciones y acciones.
- La búsqueda de la librería del editor también encuentra el texto escrito dentro de un elemento.

## 0.7.0-animate.4 — 2026-11-27

- Corrección: el botón +/− de una colección ya no queda dentro del botón de la fila.

## 0.7.0-animate.3 — 2026-11-27

- Cada colección de la barra lateral tiene un +/− que lista sus dibujos, con enlace directo al editor.

## 0.7.0-animate.2 — 2026-11-26

- Corrección: el modo "seguir a un usuario" vuelve a funcionar con el editor nuevo.
- CI propio del fork (`fork-ci.yml`).

## 0.7.0-animate.1 — 2026-11-26

**Primer release del fork**

- El editor pasa a ser [8gears/excalidraw-animate](https://github.com/8gears/excalidraw-animate): panel **Animate** para flechas y líneas, y exportación a SVG animado.
- Publicación de la imagen del frontend en GHCR.
