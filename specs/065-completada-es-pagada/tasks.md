# Tareas: Completada es pagada

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend. Con migración 066. La beta no cambia.

## Fase 1: La base

- [X] T001 back/db/migrations/066_completada_es_pagada.sql, según [data-model.md](./data-model.md). Comentarios en español. Se puede repetir sin efecto.
  - `alter table appointments add column if not exists paid_origin text check (paid_origin in ('completion', 'backfill'))`. Vacía significa «a mano». Sin restricción con `paid_at`.
  - Una CTE que:
    - marca las completadas sin pagar con `paid_at = (date + end_time) at time zone timezone del negocio` y `paid_origin = 'backfill'`, sin tocar `updated_at`;
    - deja una entrada por negocio en `audit_logs` (`actor_id` vacío, `actor_name 'Agenda360'`, `action 'appointment.paid_backfill'`, `entity_type 'business'`, `entity_id` el negocio), con «Marcó como pagadas N citas completadas de antes: desde ahora, completar una cita la deja pagada.» (en singular con 1);
    - borra de `analytics_month_snapshots` los meses de esas citas.
- [X] T002 [P] front/src/lib/constants/payment.ts (nuevo, compartido):
  - `PaidOrigin = "completion" | "backfill"`;
  - `PAID_ORIGIN_LABELS` («Al completarla», «De las completadas de antes»);
  - `isPaymentConfirmed(cita)`: `paidAt !== null && !paidOrigin`. Su comentario dice para qué sirve: lo que ve el paciente y el canje de premios.
- [X] T003 [P] front/src/types/index.ts: `Appointment.paidOrigin: PaidOrigin | null`, importado de las constantes.
- [X] T004 back: `npm run sync:shared` copia T002 y T003 a back/src/shared (no se editan a mano).
- [X] T005 back/src/core/db/columns.ts: `paidOrigin: "paid_origin"` junto a `paidAt`. Revisar si hay seeds o fixtures que construyan `Appointment` a mano (`paidOrigin: null`).

## Fase 2: Completar pone el pago (Historia 1, P1)

**Prueba independiente:** se completa una cita confirmada con precio desde la ficha. Queda pagada, con `paidOrigin: "completion"` y la entrada «… al completarla» en la actividad.

- [X] T006 [US1] back/src/modules/appointments/completion-payment.ts (nuevo): `syncCompletionPayment(db, actor, before, appointment, actorName?)`. Su comentario de cabecera explica la regla y la spec.
  - Si la cita entra en Completada (`before` vacío o con otro estado) sin `paidAt`: `paid_at = now()`, `paid_origin = 'completion'` y `appointment.paid` «Marcó como pagada la cita de … al completarla».
  - Si sale de Completada con `paidAt` y origen no vacío: `paid_at = null`, `paid_origin = null` y `appointment.payment_cleared` «Quitó el pago de la cita de … al cambiar su estado».
  - Si no, devuelve la cita sin tocarla.
- [X] T007 [US1] back/src/modules/appointments/appointment-status.ts: `saveStatusChange` llama a `syncCompletionPayment` después de su `logAudit` y devuelve la cita al día (con `origin?.actorName` si no hay actor).
- [X] T008 [US1] back/src/modules/appointments/appointment-service.ts: `create` y `update` la llaman después de su `logAudit` y devuelven la cita al día (`before` vacío al crear).
- [X] T009 [US1] back/src/services/payment-service.ts: `setPaid` deja `paid_origin = null` al marcar y al quitar. Al marcar una cita que tenía un pago con origen, deja `appointment.paid` «Marcó como pagada la cita de …».
- [X] T010 [P] [US1] back/src/services/pending-payments.ts: «Marcar todas como pagadas» deja `paid_origin = null`.
- [X] T011 [US1] back/tests/completion-payment.test.ts (nuevo), con los casos de Historia 1 del plan:
  - completar desde la ficha, «Cerrar todas», la creación y la edición;
  - precio 0;
  - una cita ya pagada a mano;
  - «Quitar el pago» y luego editar la nota;
  - el orden de las entradas en la actividad;
  - `setPaid(true)` sobre un pago con origen;
  - «Por cobrar».
- [X] T012 [P] [US1] front/src/features/calendar/board-columns.ts: al atender una cita abierta, la acción es `{ status: "completed", paid: null }` y `lands` es `paid`. Se actualiza el comentario de `boardMove`.
- [X] T013 [US1] front/src/features/calendar/board-view.tsx: `describeMove` con los textos de [contracts/textos.md](./contracts/textos.md). La marca «Comprobante recibido» usa `!isPaymentConfirmed`.
- [X] T014 [P] [US1] front/src/features/appointments/appointment-details-sheet.tsx: «Cita completada y pagada» al completar una cita que no estaba pagada.
- [X] T015 [P] [US1] front/src/features/appointments/appointment-payment.tsx: bajo «Pagada», la línea `PAID_ORIGIN_LABELS[paidOrigin]` si hay origen.
- [X] T016 [P] [US1] front/src/features/appointments/to-close/to-close-list.tsx: el diálogo y el aviso de «Cerrar todas» dicen «completadas y pagadas». Revisar también el aviso de una por una.
- [X] T017 [P] [US1] front/src/features/appointments/appointment-form-dialog.tsx: con «Completada» elegido en una cita que no lo estaba, la nota «Al guardarla, queda pagada. Si no la cobraste, quítale el pago desde su ficha.»

## Fase 3: Salir de Completada quita el pago puesto al completar (Historia 2, P1)

**Prueba independiente:**
- se completa una cita (queda pagada) y se corrige a «No asistió»: queda sin pagar;
- con un pago puesto a mano, la corrección lo conserva.

- [X] T018 [US2] back/tests/completion-payment.test.ts: «Corregir estado»:
  - quita un pago con origen `completion` y con `backfill`;
  - conserva uno puesto a mano;
  - completar de nuevo vuelve a pagarla;
  - el comprobante subido queda.
- [X] T019 [P] [US2] front/src/features/appointments/appointment-correction-dialog.tsx: si la cita tiene pago con origen, la línea «También se le quitará el pago puesto al completarla.»

## Fase 4: Las completadas de antes (Historia 3, P2)

**Prueba independiente:** la migración, repetida sobre datos de prueba, marca las completadas sin pagar y deja una entrada por negocio.

- [X] T020 [US3] back/tests/completion-payment.test.ts: repetir el SQL de la 066, como `booking-limits.test.ts` con la 021. Comprueba que:
  - marca con la fecha de la cita (también con `24:00`);
  - deja una entrada por negocio con la cifra y ninguna sin citas;
  - no toca las pagadas a mano ni otros estados;
  - borra sólo las fotos de esos meses;
  - repetirla no cambia nada;
  - el `update` para deshacerla deja las mismas citas sin pagar.

## Fase 5: Lo que ve el paciente (Historia 4, P2)

**Prueba independiente:** con un pago puesto al completar, la página de pago devuelve `paid: false` y «Tu cita» trae las cuentas. Con uno a mano, `paid: true`.

- [X] T021 [US4] back/src/services/payment-service.ts: la página pública devuelve `paid: isPaymentConfirmed(appointment)`.
- [X] T022 [P] [US4] back/src/services/appointment-page-service.ts: `payment` con `!isPaymentConfirmed(appointment)`.
- [X] T023 [P] [US4] back/src/services/notifications.ts: los datos de pago del correo (`buildEmailData`) con `!isPaymentConfirmed(appointment)`.
- [X] T024 [P] [US4] back/src/services/loyalty.ts: al canjear, el precio se ajusta si el pago no está confirmado (`a.paid_origin` en la consulta y las dos condiciones). El archivo no crece.
- [X] T025 [P] [US4] front/src/features/appointments/whatsapp-notice.tsx: el enlace de pago con `!isPaymentConfirmed`.
- [X] T026 [P] [US4] front/src/features/appointments/receipt-badge.tsx: la marca del comprobante con `!isPaymentConfirmed`.
- [X] T027 [P] [US4] front/src/features/loyalty/redeem-reward-dialog.tsx: «ya pagada» y la nota del precio con `isPaymentConfirmed`.
- [X] T028 [US4] back/tests/completion-payment.test.ts: la página de pago (`paid`, subir el comprobante), «Tu cita» (`payment`) y el canje sobre un pago con origen. Si queda mejor, el canje va en back/tests/loyalty.test.ts.

## Fase 6: Cierre

- [X] T029 back: ajustar las pruebas que completaban y esperaban «sin pagar». Primero se corre `npm test` para verlas. Cada cambio, con su motivo.
- [X] T030 back/.specify/memory/constitution.md: la regla nueva en el párrafo de «Por cobrar» (spec 046) y una viñeta de la spec 065. Versión 1.59.0, con su fecha.
- [X] T031 back/docs/arquitectura.md: `completion-payment.ts` en el mapa del módulo de citas, si el mapa lista archivos.
- [X] T032 Comprobación:
  - back: `npm run typecheck`, `npm test` (todas las suites), `npm run check:modules` y, si cambió una ruta, `UPDATE_ROUTES=1 npm test -- api-routes`;
  - front: `npm run build`, `npm run lint` y los `check`.
- [X] T033 Recorrido en local según [quickstart.md](./quickstart.md), con la API y el front en puertos propios y pacientes inventados. Capturas en el scratchpad.

## Dependencias

- La fase 1 va primero. T004 depende de T002 y T003.
- La fase 2 depende de la 1. T007 y T008 dependen de T006. T011 depende de T006 a T010.
- La fase 3 depende de T006 y T007.
- La fase 4 depende de T001.
- La fase 5 depende de T004 y T005.
- Las tareas del front ([P]) se pueden hacer en paralelo con las del backend una vez hecho T003.

## Estrategia

Lo mínimo útil es la fase 2: completar pone el pago. Las fases 3 y 5 evitan errores con el paciente y en las cifras.
Por eso todo sale junto en una sola publicación: migración, backend y front.
