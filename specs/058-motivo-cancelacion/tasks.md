# Tareas: El motivo de la cancelación de una cita

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend. Con migración 063. La beta no cambia.

## Fase 1: La base

- [X] T001 back/db/migrations/063_motivo_cancelacion.sql: en `appointments`, `cancel_source`, `cancel_reason`, `cancel_note`, `cancelled_by_name` y `cancelled_at` (todas opcionales), con sus `check`:
  - sin `status = 'cancelled'`, las cinco vacías;
  - con `cancel_source`, siempre `cancelled_by_name` y `cancelled_at`; sin él, las otras cuatro vacías;
  - `team` con `cancel_reason in ('patient_notified','professional_unavailable','rescheduled','other')`;
  - `patient` con `cancel_reason` vacío o `in ('cannot_attend','prefers_other_date','not_needed','other')`;
  - `char_length(cancel_note) <= 300`.

  Comentarios en español, como las demás. No rellena nada.
- [X] T002 front/src/lib/constants/appointment-status.ts: `TEAM_CANCEL_REASONS`, `PATIENT_CANCEL_REASONS`, `CANCEL_REASON_LABELS` (los textos de la spec), `CANCEL_NOTE_MAX = 300` y `cancelReasonLabel(reason)`.
- [X] T003 front/src/types/index.ts: `CancelSource`, `TeamCancelReason`, `PatientCancelReason`, `AppointmentCancelDetails` (`source`, `reason`, `note`, `byName`, `at`), `Appointment.cancelDetails?: AppointmentCancelDetails | null` y, en `DataExportAppointment`, `cancelReason` y `cancelNote`.
- [X] T004 front/src/lib/validations/appointment.ts:
  - `cancelNoteSchema`: sin caracteres de control, recortada, vacía → `null`, «La nota puede tener hasta 300 caracteres.»;
  - `teamCancelSchema` (`reason` obligatorio de la lista del equipo, con «Elige el motivo de la cancelación. Si no ves dónde, actualiza la página.»; `note`);
  - `patientCancelSchema` (`reason` y `note` opcionales);
  - `cancelFollowingSchema` suma `cancel: teamCancelSchema`;
  - `appointmentCorrectionSchema` suma `cancelReason`, obligatorio sólo con `status: "cancelled"`.
- [X] T005 back: `npm run sync:shared` copia T002 a T004 a back/src/shared (no se editan a mano).

## Fase 2: El backend que guarda el motivo

- [X] T006 back/src/db/columns.ts: `appointmentColumns` suma `cancelDetails` (`json_build_object` con la fecha en ISO, o `null` sin `cancel_source`).
- [X] T007 back/src/services/business-data-service.ts:
  - `saveAppointment` escribe las cinco columnas desde `appointment.cancelDetails` y las deja vacías si el estado no es «Cancelada»;
  - `cancelDetailsFor(before, nextStatus, cancel, byName)`.
- [X] T008 back/src/services/audit-changes.ts: `AppointmentForAudit` y `APPOINTMENT_FIELDS` suman «Motivo de la cancelación» (con su texto) y «Nota de la cancelación» (con `hideValues`); `appointmentForAudit` los llena.

## Fase 3: Historia 1, el equipo cancela con un motivo (P1)

- [X] T009 [US1] back/src/services/business-data-service.ts y back/src/routes/business-routes.ts: `updateStatus` recibe `cancel` (de `req.body.cancel`) y lo exige al pasar a «Cancelada»; `saveStatusChange` guarda los datos; `create` y `update` piden `cancel` al dejar la cita «Cancelada» (editar una que ya lo está conserva su motivo). *(Cambió al implementar: el formulario sigue cancelando, con motivo; ver plan.md, «Cambios al implementar».)*
- [X] T010 [P] [US1] front/src/features/appointments/cancel-reason-options.tsx: el grupo de radios (`role="radiogroup"`, radios nativos, filas de 44 px, foco visible), para las dos listas.
- [X] T011 [US1] front/src/features/appointments/cancel-appointment-dialog.tsx: el diálogo con el título y la descripción de hoy, los motivos, «Nota (opcional)» con el contador «0/300» siempre a la vista, «Elige el motivo» si falta, y queda abierto si la API falla.
- [X] T012 [US1] front: `repository.ts`, `api-repository.ts` y `use-appointments.ts`: `updateStatus` y `cancelFollowing` reciben `cancel`.
- [X] T013 [US1] front/src/features/appointments/appointment-details-sheet.tsx y cancel-details.tsx: el diálogo nuevo en lugar de los dos `ConfirmDialog`, y el bloque del motivo en una cita cancelada (con la fecha en la zona del negocio).
- [X] T014 [P] [US1] front/src/features/appointments/appointment-form-dialog.tsx: con «Cancelada» elegido, los motivos y la nota bajo el estado; sin motivo no guarda. *(Cambió al implementar.)* Y «Por cerrar» (to-close-list.tsx): «Cancelada» abre el diálogo del motivo.
- [X] T015 [P] [US1] front: el historial del paciente muestra el motivo de una cancelada, entero: en la tarjeta (appointment-list-item.tsx) y en la tabla del computador (client-detail-page.tsx).

## Fase 4: Historia 2, las otras formas de cancelar del panel (P1)

- [X] T016 [US2] back/src/services/appointment-series-service.ts: `cancelFollowing` valida `cancel` y lo guarda en cada cita que cancela.
- [X] T017 [US2] back/src/services/business-data-service.ts: `correctStatus` a «Cancelada» usa `cancelReason` y el texto de la corrección como nota.
- [X] T018 [US2] front/src/features/appointments/appointment-correction-dialog.tsx: con «Cancelada» elegido, los motivos sobre el texto de la corrección.

## Fase 5: Historia 3, el paciente dice por qué cancela (P2)

- [X] T019 [US3] back: `appointment-page-service.ts` (`cancel(token, input)` con `patientCancelSchema`, un cuerpo vacío vale), `platform-routes.ts` (pasa `req.body`) y `cancelFromPatientLink` (fuente `patient`, `PATIENT_LINK_ACTOR`).
- [X] T020 [US3] front/src/features/patient-appointment/appointment-actions.tsx y el hook que cancela: los motivos del paciente y la nota con «Lo verá el consultorio», opcionales.

## Fase 6: Lo que sale de la cita

- [X] T021 [P] back/src/services/data-export-service.ts y front/src/features/data-export/sheets.ts y readme-html.ts: «Motivo de la cancelación» y «Nota de la cancelación» en `citas.xlsx`.

## Fase 7: Comprobación

- [X] T022 back/tests/cancel-reasons.test.ts (suite nueva) con lo que dice el plan en «Pruebas».
- [X] T023 back/tests: las suites que cancelan por la API mandan un motivo.
- [X] T024 [P] front: `check:cancel-reasons` (las validaciones, la corrección, `cancelReasonLabel` y `citas.xlsx`), en package.json.
- [X] T025 La constitución 1.56.0 en los dos repos (.specify/memory/constitution.md).
- [X] T026 Back: la migración 063 en la base de `dev:local`, el typecheck y todas las suites (`npm test`).
- [X] T027 Front: build, lint y todos los `check:*`.
- [X] T028 Recorrido en Chromium a 1440 px en claro y en WebKit a 390 px en oscuro con `dev:local`: lo que dice el plan en «Recorrido», y los toques de antes y de ahora (CE-002). Las capturas van en el scratchpad, no en el repo.

## Dependencias

- T001 a T005 van primero; T005 después de T002 a T004.
- T006 a T008 dependen de T005. La fase 3 depende de la 2; T011 depende de T010, y T013 de T011 y T012.
- La fase 4 depende de T009 y T011. La fase 5 depende de T007 y T010.
- T021 depende de T005. La fase 7 va al final.

## Estrategia

Lo mínimo que ya se puede mostrar es la historia 1: cancelar desde la ficha con un motivo y verlo en la ficha. La 2
cierra las otras formas del panel, y la 3 suma el motivo del paciente. Las capturas van al dueño antes del PR.
