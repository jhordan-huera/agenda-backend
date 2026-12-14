# Reporte final: Completada es pagada

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-14, PR back #97 y front #82) · **Fecha**: 2026-12-14

**Repos**: los dos · **Migración**: Sí: `066_completada_es_pagada.sql`, aplicada por el dueño el 2026-12-14 antes de fusionar

## Resumen

Completar una cita ahora la deja pagada, en todos los negocios y desde cualquier lugar del panel: la ficha, el
tablero, «Cerrar todas», al crearla o al editarla. Si el profesional no la cobró, usa «Quitar el pago», que la manda
a «Por cobrar» como siempre. Si la cita deja de estar completada («Corregir estado»), el pago puesto al completarla se
quita solo; uno puesto a mano no se toca. Al publicar, las completadas de antes que seguían sin pagar quedan pagadas,
con una entrada por negocio en la actividad. El paciente no nota el cambio: sigue viendo las cuentas y puede subir el
comprobante hasta que el negocio confirma el pago a mano (opción A del dueño).

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – Completar una cita la deja pagada | P1 | Hecha | Ficha, tablero, «Cerrar todas», crear y editar |
| H2 – Si deja de estar completada, el pago puesto al completarla se quita | P1 | Hecha | Los pagos a mano se conservan |
| H3 – Las completadas de antes quedan pagadas | P2 | Hecha | Migración 066, se puede deshacer |
| H4 – Lo que ve el paciente | P2 | Hecha | Opción A; botón nuevo «Confirmar el pago» en la ficha |

Las 33 tareas de [tasks.md](./tasks.md) están marcadas.

## Comprobación

Recorrido en local (API en el puerto 4181, front compilado en el 4180, base desechable con las 66 migraciones y la
demo, pacientes «Paciente Prueba N» con correos `@agenda360.invalid`). Pasaron 30 de 31 comprobaciones del guion.
La que faltó era leer el aviso «Pago quitado» en el tablero: el guion borraba los avisos a mano y el segundo ya no
salía. La base, la actividad y una captura del tablero confirman que el pago se quitó. Las capturas están en el
scratchpad de la sesión, fuera del repo.

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Pasar a Completada la deja pagada, desde cualquier lugar | Cumple | Prueba `completion-payment`: ficha (Recepción), precio 0, «Cerrar todas», crear ya Completada y «Editar». Recorrido: ficha («Cita completada y pagada»), arrastre al tablero, formulario y «Cerrar todas» (2 citas) |
| RF-002 – Sólo el paso a Completada pone el pago | Cumple | Prueba: editar la nota de una completada sin pago no se lo vuelve a poner; una ya pagada a mano conserva su fecha y no repite la entrada |
| RF-003 – Cada pago guarda su origen | Cumple | Columna `paid_origin` (`completion`, `backfill`; vacía es a mano). Prueba y recorrido leen el origen en la base después de cada paso |
| RF-004 – Salir de Completada quita el pago que no se puso a mano | Cumple | Prueba: «No asistió» y «Cancelada», origen `completion` y `backfill`; el pago a mano se conserva. Recorrido: «Corregir estado» con la nota en las dos citas |
| RF-005 – «Quitar el pago» y «Pagadas» → «Atendidas» igual que antes | Cumple | Prueba: «Quitar el pago» y su entrada. Recorrido: de «Pagadas» a «Atendidas» la deja sin pagar, en «Atendidas» |
| RF-006 – Cada pago puesto o quitado va a la actividad | Cumple | Prueba: `appointment.paid` «…al completarla» y `appointment.payment_cleared` «…al cambiar su estado». Recorrido: las dos entradas en la ficha |
| RF-007 – Los textos dicen que queda pagada | Cumple | Recorrido: aviso de la ficha, confirmación del tablero («pasa a «Pagadas»: al completarla queda pagada»), diálogo y aviso de «Cerrar todas», nota del formulario. `check:board` actualizado |
| RF-008 – Al publicar, las completadas sin pagar quedan pagadas | Cumple | Prueba (repite el SQL): fecha y hora de fin de la cita, también a las 24:00, y una entrada por negocio con la cifra. Base local con la demo: 267 citas en 6 negocios; con 3 más del recorrido, «Marcó como pagadas 3 citas…» |
| RF-009 – Se puede deshacer de una vez | Cumple | Prueba: deshacerla deja las mismas citas sin pagar que antes y no toca las pagadas a mano |
| RF-010 – Las cifras cuentan estos pagos como cobrados | Cumple | Reportes, Inicio y analítica siguen mirando `paid_at` (consultas sin cambios; sus suites pasan). La migración borra sólo los meses de analítica que cambió (prueba) para que el cron los rehaga. Recorrido: «Por cobrar» vacío tras completar y con la cita tras quitar el pago |
| RF-011 – Para el paciente, sólo el pago a mano está confirmado | Cumple | Prueba: `/public/payments` (`paid` falso, cuentas, subida) y «Tu cita» (`payment`). Recorrido en 420 px: cuentas y «Subir comprobante», la subida llega y la cita sigue pagada; con pago a mano, «Pago confirmado» |
| RF-012 – El canje de fidelización ajusta el precio | Cumple | Prueba `loyalty`: premio del 50 % sobre una cita pagada al completarla, el precio baja a 20.00. No se recorrió en el navegador |
| RF-013 – La constitución dice la regla nueva | Cumple | Versión 1.59.0 (2026-12-14), igual en los dos repos (`cmp`) |
| CE-001 – Completar y pagar en un solo paso | Cumple | Recorrido: un clic en la ficha, un arrastre, «Guardar cambios» y «Marcar como completadas» |
| CE-002 – «Por cobrar» vacío después de publicar | Cumple (medido en local) | Tras la 066, `0` completadas sin pagar en la base local. En producción, lo comprueba el dueño (ver abajo) |
| CE-003 – Ninguna queda pagada sin estar Completada | Cumple | Prueba: todas las correcciones probadas (3 orígenes, 2 estados) quitan el pago con origen |
| CE-004 – Ningún pago a mano se pierde | Cumple | Prueba y recorrido: la migración y «Corregir estado» conservan fecha y origen de los pagos a mano |
| CE-005 – Cada pago de la regla tiene su entrada | Cumple | Prueba: entradas al completar, al quitar y una por negocio en la migración |
| CE-006 – Lo de la migración se deshace de una vez | Cumple | Prueba: el SQL para deshacerla, y repetir la 066 no cambia nada |

**Pruebas automáticas**:

- **Backend:** `npm run typecheck` sin errores.
- **`npm test` completo:** 87 de 88 suites. La que faltaba, `close-appointments`, esperaba una sola entrada en la
  actividad; ya cuenta también la del pago. Al repetir `close-appointments`, `loyalty` y `completion-payment`, pasan
  las 3 (la nueva tiene 44 comprobaciones).
- **`npm run check:modules`:** sin problemas de límites. Siguen los 7 archivos de más de 800 líneas de antes;
  `notifications.ts` pasa de 1004 a 1005 por un import.
- **Front:** `npm run build` y `npm run lint` sin errores, y los 17 `check:*` pasan.

## Cambios respecto al plan

- **Botón «Confirmar el pago» en la ficha:** no estaba en el plan. Sale cuando el pago vino de completar y el
  paciente ya subió el comprobante. Deja el pago como puesto a mano, y el paciente ve «Pago confirmado». Sin él, el
  negocio no tenía cómo confirmárselo: «Marcar como pagada» no sale si la cita ya está pagada.
- **Etiquetas del origen en la ficha:** dicen «Se marcó al completarla.» y «Se marcó con las completadas de antes.»,
  en lugar de «Al completarla» y «De las completadas de antes». Así se entienden solas. Ya están corregidas en
  [contracts/textos.md](./contracts/textos.md).
- **Nota de «Corregir estado»:** cambia según el origen. Para los pagos de la migración dice «También se le quitará
  el pago puesto con las completadas de antes.».
- **Orden de la actividad:** el cambio de estado y su pago se guardan en la misma transacción, con la misma hora, así
  que su orden entre sí no es fijo. Las pruebas no dependen de él.
- **Prueba de la ficha:** va dentro de `completion-payment`, no en una suite aparte.

## Pendientes y riesgos

- **Hueco entre la migración y el código:** una cita que se complete con el código viejo después de aplicar la 066
  queda sin pagar. No hay que repetir la migración después de publicar: también marcaría las que el profesional ya
  despagó con «Quitar el pago». Conviene publicar el código justo después de la migración.
- **Fidelización:** el canje se comprobó con la prueba automática, no en el navegador.
- **En producción:** la migración deja una entrada «Agenda360» en la actividad de cada negocio con completadas sin
  pagar. Así cada negocio sabe por qué cambió su «Por cobrar».

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-backend | e4d6254 | Spec 065: completada es pagada (migración 066). |
| agenda-front | c8e59fd | Spec 065: completada es pagada. |

Cambio suelto en el mismo `dev`, sin spec: agenda-front 2dfa1e8, «Servicios: buscador por nombre o descripción,
como el de «Clientes»» (pedido del dueño, 2026-12-14).

## Cómo publicarlo

1. El dueño aplica la migración en agenda-backend, como paso aparte y antes del código:
   ```
   npm run db:migrate
   ```
2. PR `dev` → `main`: primero el backend y después el front. El front funciona sin `paidOrigin`, pero sin el
   backend nuevo no cambia nada.
3. Después de publicar, sólo leyendo:
   - el despliegue de Lambda y el de Vercel terminaron bien;
   - el dueño comprueba en producción, con una consulta de sólo lectura, que no quedan completadas sin pagar y que
     cada negocio afectado tiene su entrada «Agenda360».

## Texto para el PR

Completada es pagada (spec 065): completar una cita la deja pagada, desde cualquier lugar del panel y en todos los
negocios. Salir de Completada quita ese pago, y los pagos a mano no se tocan. El paciente sigue viendo las cuentas
hasta que el negocio confirma el pago a mano. **Migración 066:** marca como pagadas las completadas de antes, con una
entrada por negocio, y se aplica antes del código. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/065-completada-es-pagada/reporte.md
