# Plan: los prospectos en una hoja de Google, por especialidad

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-23

## Resumen

La hoja lleva un código (Google Apps Script) publicado como aplicación web, que lee y cambia la hoja cuando se lo pide el
backend con su clave. Sin Google Cloud ni una cuenta de servicio: el dueño lo pega y lo publica una vez.

## Constitución

- **II (privacidad):** contactos de negocios, públicos; no son pacientes. Clave cifrada con `TWO_FACTOR_KEY`. ✓
- **III (UI):** se actualiza la regla de Prospectos (1.70.0). ✓ · **Auditoría:** sin nombres. ✓
- La conexión directa con Google (calendario, OAuth) sigue parada: esto no la usa. ✓

## Diseño

1. **Migración 070:** `prospects_sheet`, una fila: la clave por estrenar, la clave y el enlace en uso (cifrados) y cuándo.
2. **`google-script.ts`:** el código de la hoja. Acciones `leer` y `cambiar`; `onEdit` anota los cambios de estado hechos a
   mano. Las pruebas lo ejecutan con una hoja falsa.
3. **`google-sheet.ts`:** la llamada: sólo `script.google.com`, y su redirección a `script.googleusercontent.com`; 25 s; los
   errores en palabras.
4. **Cambios por significado** (`ProspectOp`: agregar, cambiar, anotar), no por celda: el mismo pedido sirve para la hoja y
   para el Excel, donde el front lo pasa a celdas.
5. **Rutas:** `GET /admin/prospects` (Excel u hoja), `POST …/changes`, `POST …/sheet/code`, `POST …/sheet`, `DELETE …/sheet`.
6. **Front:** las reglas de `prospects.ts` devuelven `ProspectOp[]`; el filtro por especialidad; conectar, desconectar y
   agregar desde un Excel.

## Pruebas

- `tests/prospects-sheet.test.ts`: el código de la hoja con una falsa (leer, agregar, pestaña nueva, filas movidas, columnas en
  otro orden, fórmulas, `onEdit`), la conexión de punta a punta, la clave, los errores, la actividad y la base sin contactos.
- `check:prospects` con los cambios por significado. Suites, chequeos, build y recorrido.
- La hoja de verdad se prueba con el dueño al publicar.

## Publicación

Migración 070 antes de fusionar. Primero el backend y después el front.
