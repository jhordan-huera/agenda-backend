# Reporte final: los prospectos en una hoja de Google, por especialidad

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-23, PR backend #114 y front #109; las ampliaciones, el mismo día, backend #115 y front #110 a #112) · **Fecha**: 2026-12-23 · **Repos**: los dos · **Migración**: 070

## Resumen

/admin → Prospectos se puede conectar con una hoja de Google del dueño, con una pestaña por especialidad, para que varias
personas cambien los estados sin tener cuenta en Agenda360. El panel sigue igual y trabaja sobre la hoja. Sin conectar, sigue
el Excel del sistema, ahora con filtro por especialidad y con «agregar sólo los nuevos» al subir otro.

## Qué se entrega

| Historia | Prioridad | Estado |
|---|---|---|
| H1 – Varias personas en la misma lista | P1 | Hecha |
| H2 – Por especialidad | P1 | Hecha |
| H3 – Conectarla y desconectarla | P1 | Hecha |
| H4 – Sumar contactos de un Excel | P2 | Hecha |

- **agenda-backend:** migración 070 (sólo la conexión, cifrada), el código de la hoja (`google-script.ts`), la llamada a
  Google (`google-sheet.ts`) y cuatro rutas.
- **agenda-front:** los cambios por significado (`ProspectOp`), conectar, desconectar, el filtro y agregar desde un Excel.
- **Constitución:** 1.70.0 en los dos repos.

**Ampliación del 2026-12-23** (sin migración, con su propia publicación): la pestaña «Prospectos» en /admin → Actividad
(`?ver=prospectos`, alcance `prospects` de `GET /admin/audit-logs`), también para lo que ya estaba guardado. Constitución 1.71.0.

**Segunda ampliación del 2026-12-23** (sólo el front, sin migración): el próximo paso y su fecha salen solos (RF-008).
Comprobado con `check:prospects` y un recorrido local. Quien cambia el estado en la hoja de Google ve la fecha en el panel; en la
hoja se escribe con el siguiente cambio desde el panel. Constitución 1.72.0.

**Tercera ampliación del 2026-12-23** (sólo el front, sin migración ni cambios en el código de la hoja): el celular en la lista y
en el buscador, la prioridad en las notas, los filtros en dos líneas y la lista por partes (RF-009 a RF-011). Comprobado con
`check:prospects` y dos recorridos locales, con el Excel y con la hoja falsa de Google: escritorio, 820, 390 y 360 px, claro y
oscuro. Constitución 1.73.0.

**Cuarta ampliación del 2026-12-23** (sólo el front, sin migración): el primer mensaje explica más (RF-012) y guardar se ve al
momento (RF-013). `check:prospects` compara cada cambio adelantado con lo que devolvería la hoja; en un recorrido local con una hoja
simulada que tarda 3 segundos, el cambio se ve en unos 50 ms, tres seguidos llegan en orden y un fallo se deshace y se reintenta.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Sólo el super admin | Cumple | 403 al propietario en las cuatro rutas |
| RF-002 – En la base, sólo la conexión cifrada | Cumple | La prueba mira las columnas y que ni la clave ni el enlace estén en claro |
| RF-003 – La hoja pide la clave | Cumple | Con otra clave no responde nada; cada conexión estrena una |
| RF-004 – Sólo direcciones de Google Apps Script | Cumple | Cinco enlaces que no lo son: 400, sin llamarlos |
| RF-005, CE-003 – Por nombre, con la hoja movida | Cumple | Con filas insertadas y ordenadas y una columna de más, cambia el negocio correcto; si uno falta, no cambia ninguno |
| RF-006 – Nada en la actividad (cambiado el 2026-12-23) | Cumple | `prospects.test.ts` y `prospects-sheet.test.ts`: ni una entrada; la limpieza borra las de antes y deja lo demás |
| RF-007 – La pestaña en Actividad | Retirado | `check:admin-activity`: «?ver=prospectos» abre la de siempre |
| CE-001 – Lo de la hoja se ve en el panel | Cumple | Recarga cada 45 segundos y al volver a la página |
| CE-002 – No se pierde nada al conectar ni al desconectar | Cumple | `check:prospects` pasa un libro entero de ida y vuelta; el recorrido, con estado e historial |
| Errores de Google | Cumple | Sin permiso, una página en vez de la respuesta, un enlace que no existe y el código de otra conexión: dice qué revisar |

El código de la hoja se ejecutó en una hoja falsa que imita a Google (fórmulas, fechas, apóstrofos y la redirección). **Recorrido
en local** con Playwright, sin errores en la consola; las capturas quedaron fuera del repo.

**Pruebas automáticas:** backend, todas las suites, `typecheck` y `check:modules`; front, `tsc -b`, oxlint, los `check:*` y el
build.

## Pendientes y riesgos

- **Falta probarlo con el Google de verdad:** se hace con el dueño al conectarla, porque pide su cuenta.
- Quien puede editar la hoja puede borrar filas. Google guarda las versiones (Archivo → Historial de versiones).
- Guardar tarda de 1 a 3 segundos: es lo que demora Google.

## Cómo publicarlo

1. Aplicar la migración 070 (`npm run db:migrate`).
2. PR `dev` → `main`, primero en agenda-backend y después en agenda-front.
3. En /admin → Prospectos, «Conectar Google Sheets» y seguir los cuatro pasos.
