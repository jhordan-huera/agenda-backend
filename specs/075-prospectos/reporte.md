# Reporte final: prospectos en el panel, guardados en un Excel

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-23, PR backend #113 y front #108) · **Fecha**: 2026-12-23

**Repos**: los dos · **Migración**: No

## Resumen

/admin → Prospectos muestra los negocios a quienes ofrecer Agenda360, con su estado, su próximo paso y su historial. Todo
vive en un Excel del almacenamiento privado: el panel cambia sólo las celdas que tocó, y el archivo se descarga y se vuelve a
subir cuando se quiera. No hay ninguna tabla.

## Qué se entrega

| Historia | Prioridad | Estado |
|---|---|---|
| H1 – Ver a quién contactar y en qué va | P1 | Hecha |
| H2 – Escribirle y que quede en el historial | P1 | Hecha |
| H3 – El Excel sigue siendo suyo | P1 | Hecha |

- **agenda-backend:** el módulo `prospects`, el bucket privado `prospectos` y `FileStorage.write`.
- **agenda-front:** la página, `workbook.ts` (cambia celdas), `prospects.ts` (las reglas), la plantilla vacía y
  `check:prospects`.
- **Constitución:** 1.69.0 en los dos repos.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Sólo el super admin | Cumple | 403 al propietario y 401 sin sesión |
| RF-002 – Sólo en el Excel | Cumple | La prueba busca tablas de prospectos (ninguna) y que la actividad no lleve nombres ni detalles |
| RF-003 – Privado, con 20 versiones | Cumple | Después de 25 guardados quedan 20, con la actual |
| RF-004, CE-003 – No se pisa un cambio más nuevo | Cumple | 409 en la API; con dos pestañas, avisa, recarga y el segundo intento guarda los dos cambios |
| RF-005, CE-001 – Sólo cambia sus celdas | Cumple | `check:prospects`: los estilos y la «Guía» iguales byte por byte; las listas, los colores y una columna de más siguen. El archivo se abrió también con openpyxl |
| RF-006 – Un .xlsx de hasta 1 MB | Cumple | Un texto, otro zip y uno de más de 1 MB: 400 |
| RF-007 – Nada de los negocios en el repositorio | Cumple | Sólo la plantilla vacía; las pruebas usan nombres inventados |
| H2 – WhatsApp | Cumple | Abre `wa.me` con el número y el texto; queda «Le escribí» y pasa a «Contactado» |
| H3 – Subir uno viejo | Cumple | «Se perderían: 1 negocio y 3 anotaciones», antes de reemplazar |

**Recorrido en local** con Playwright: 1280 × 860 en claro y 390 × 844 en oscuro, sin errores en la consola. Las capturas
quedaron fuera del repo.

**Pruebas automáticas:** backend, las 94 suites, `typecheck` y `check:modules`; front, `tsc -b`, oxlint, los 24 `check:*` y el
build.

## Pendientes y riesgos

- **El almacenamiento de producción se estrena al publicar:** en local los archivos van a una carpeta. El bucket se crea solo
  la primera vez, como los otros; hay que comprobar la primera subida.
- Si dos personas guardan en el mismo instante, podría quedar sólo el cambio de la segunda. La versión anterior se conserva.
- Las versiones no entran en la copia de seguridad de la base.

## Cómo publicarlo

1. PR `dev` → `main`, primero en agenda-backend y después en agenda-front. Sin migración ni variables.
2. En /admin → Prospectos, subir el Excel de Descargas una vez.
