# Plan: prospectos en el panel, guardados en un Excel

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-23

## Resumen

El backend sólo guarda y entrega el archivo; el front lo lee y cambia sus celdas en el navegador. Así el Excel es la única
fuente y la API no necesita una librería de Excel.

## Constitución

- **I (SDD)** ✓ · **II (privacidad):** no son pacientes, pero son contactos: almacenamiento privado, sólo el super admin y sin
  datos en la actividad ni en el repositorio. ✓
- **III (UI):** regla nueva, 1.69.0 en los dos repos. La ficha, en ventana centrada. ✓
- **Auditoría:** cada guardado, sin nombres. ✓

## Diseño

### Backend: módulo `prospects`

1. `FileStorage.write` (nuevo) y el bucket privado `prospectos`.
2. Cada guardado es un archivo nuevo, `excel/<fecha>-<azar>.xlsx`; el actual es el último por nombre. Sin base de datos.
3. `GET /admin/prospects` → `{version, content}` (base64) o `null`. `PUT /admin/prospects` con `{base, content}`: si el
   último ya no es `base`, 409. Después de escribir se vuelve a mirar: si otro guardó a la vez, gana el primero.
4. Se comprueba que sea un .xlsx (firma y `xl/workbook.xml`) de hasta 1 MB. Se borran las versiones de más de 20.

### Front: `src/features/admin/prospects/`

1. `workbook.ts`: `patchWorkbook` cambia celdas en el XML de las hojas (fflate), conservando el estilo de la columna, las
   listas, las otras hojas y las columnas de más.
2. `prospects.ts`: del Excel a negocios e historial, y de cada acción a celdas; orden, filtros y mensajes de WhatsApp.
3. La página, la ficha, el mensaje, agregar y subir. `plantilla-prospectos.xlsx`, vacía.
4. `scripts/check-prospects.ts` con la plantilla de verdad.

## Pruebas

- `tests/prospects.test.ts`: permisos, sin archivo, guardar y leer, 409, a la vez, un archivo falso, el tope, las 20
  versiones y la actividad sin datos.
- `check:prospects`, `tsc -b`, oxlint, build y recorrido en computador y celular.
- El archivo que sale del panel, abierto con otra librería (openpyxl).

## Publicación

Sin migración. Primero el backend y después el front. El dueño sube su Excel una vez.
