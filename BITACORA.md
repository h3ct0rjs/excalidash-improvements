# Bitácora

Registro de lo que se va añadiendo a este fork, versión por versión, con la más reciente arriba. Lo pendiente está en [`ROADMAP.md`](ROADMAP.md) y el detalle técnico de cada cambio en [`FORK.md`](FORK.md).

Cada versión se publica como `ghcr.io/h3ct0rjs/excalidash-frontend` y `excalidash-backend` con la misma etiqueta.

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
