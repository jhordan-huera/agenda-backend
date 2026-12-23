# Plan: configurar los prospectos

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-23

## Resumen

Una fila en la base con las listas y los mensajes. El panel la lee junto con los prospectos y la hoja de Google la recibe en cada
pedido. El código sólo sabe qué significa cada dato («cierra», «lo que sigue»), no cuáles hay.

## Constitución

- **II (privacidad):** en la base, sólo configuración; los contactos siguen en su Excel o en la hoja. ✓
- **III (UI):** ventana centrada como las otras; una sola gama en el panel (el color elegido es para la hoja). Se amplía la regla
  de Prospectos (1.77.0). ✓ · **Actividad:** nada de los prospectos se anota. ✓

## Diseño

1. **Migración 073:** `prospects_options`, una fila `jsonb`, con los valores de siempre y «No respondió». La API no tiene valores
   de respaldo: sin la fila no hay listas.
2. **`options.ts`:** leer, comprobar y guardar. Los nombres sin comas ni comillas: van en la lista de una celda.
3. **Rutas:** `GET` y `PUT /admin/prospects/options`, `POST …/sheet/statuses`, y `POST …/sheet/code` con `update`.
4. **El código de la hoja, versión 2:** recibe los estados con cada cambio, para las pestañas nuevas, y con la acción `estados`
   los pone en las que ya están. La API acepta también la versión 1 y avisa con `outdated`.
5. **Front:** el libro lleva sus opciones (`book.options`) y las reglas de `prospects.ts` las usan. `options-draft.ts` guarda cada
   estado con un `id` mientras se edita, y saca de ahí los cambios de nombre para los negocios.
6. **Excel:** la plantilla queda sin listas; se le ponen al crear uno.
7. **La búsqueda de los lunes** (fuera de los repos) usaba el código del panel: ahora lleva su copia y deja el estado vacío.

## Orden al guardar

Primero la configuración, después los nombres en los negocios y al final la lista de la hoja. Cada paso se puede repetir.

## Pruebas

- `tests/prospects-options.test.ts`: con qué nace, quién entra, 17 cosas que no se guardan, la hoja con el código nuevo y el anterior.
- `check:prospects`: «No respondió», otra configuración, los cambios de nombre y las listas del Excel. Lo de antes, igual.
- Los mensajes de la migración, comparados con los que daba el código. Recorrido en claro y en oscuro.

## Publicación

Migración 073 antes de fusionar. Primero el backend y después el front.
