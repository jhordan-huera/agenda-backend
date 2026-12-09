# Plan de implementación: El motivo de la cancelación de una cita

**Rama**: `dev` · **Fecha**: 2026-12-09 · **Spec**: [spec.md](./spec.md)

**Con migración 063**: cinco columnas en `appointments`, sin tablas nuevas.
- **agenda-backend:**
  - guardar el motivo, la nota, quién y cuándo;
  - exigir el motivo en las cancelaciones del panel y aceptarlo, opcional, en «Tu cita»;
  - la actividad, la descarga de datos y las pruebas.
- **agenda-front:**
  - el diálogo con el motivo al cancelar, al cancelar «ésta y las siguientes» y al corregir a «Cancelada»;
  - el motivo opcional en «Tu cita»;
  - el motivo en la ficha y en el historial del paciente.
- **Al publicar:**
  1. la migración 063, como paso aparte;
  2. el front;
  3. el backend.

  Esta vez el front va antes que el backend (ver «Decisiones»). El backend de hoy no lee el motivo y sigue
  funcionando con el front nuevo. En cambio, el backend nuevo con el front de hoy rechazaría las cancelaciones del
  panel mientras Vercel no publique, y Vercel ya tardó una vez 55 minutos.

## Decisiones que salen del código

- **Hoy hay seis formas de dejar una cita cancelada** (al implementar salió la sexta, «Por cerrar»). Las seis pasan a
  llevar el motivo:

  | Desde | En el código | Motivo |
  |---|---|---|
  | La ficha: «Cancelar cita» | `PATCH …/appointments/:id/status` → `updateStatus` → `changeAppointmentStatus` → `saveStatusChange` | Obligatorio |
  | La ficha: «Cancelar ésta y las siguientes» | `POST …/cancel-following` → `cancelFollowing` (appointment-series-service.ts) | Obligatorio |
  | «Corregir estado» (sólo el propietario) | `POST …/correct-status` → `correctStatus` → `saveStatusChange` | Obligatorio si pasa a «Cancelada» |
  | «Tu cita» | `POST /public/appointments/:token/cancel` → `appointmentPageService.cancel` → `cancelFromPatientLink` | Opcional |
  | «Nueva cita» y «Editar cita» | `POST` y `PUT …/appointments`: el campo «Estado» del formulario ofrece «Cancelada» | Obligatorio, en el mismo formulario (cambió al implementar) |
  | «Por cerrar» (lista y pantalla que bloquea) | `PATCH …/appointments/:id/status` con `onlyIfOpen` → `updateStatus` | Obligatorio (salió al implementar) |

  El tablero no deja llevar una cita a «No asistió / Canceladas», y «Cerrar todas» sólo acepta Atendida
  (`closeAllSchema`). Esas dos no cambian.
- **El formulario ya no cancela.** *(Cambió al implementar: el formulario sigue ofreciendo «Cancelada» y pide ahí el
  motivo. Ver «Cambios al implementar».)* Hoy «Estado» ofrece «Cancelada» al editar (`canChangeStatus`) y también al crear.
  Pedir el motivo dentro del formulario duplicaría el diálogo. Por eso:
  - el formulario sólo ofrece «Cancelada» si la cita ya lo está;
  - la API rechaza crear una cita cancelada y editarla a «Cancelada», con el mensaje «Para cancelar la cita usa
    «Cancelar cita» en su ficha: ahí se elige el motivo.»;
  - editar una cita que ya está cancelada (por ejemplo, sus notas) conserva su motivo.
- **La nota no se copia a la actividad.** La actividad guarda el motivo con su valor y sólo dice que hubo una nota,
  sin el texto. Es lo que ya se hace con las «Notas» de la cita (`hideValues`) y con los comentarios de la encuesta
  («la actividad tampoco lo guarda», constitución). La nota la puede escribir el paciente y contar algo de su salud,
  y el super admin ve las últimas entradas de la actividad de cada negocio (`admin-service.ts`).
  - el texto de la nota queda en la cita mientras está cancelada, y en la descarga de datos;
  - si la cita deja de estar cancelada, el texto se pierde. El motivo queda en la actividad;
  - el texto de «Corregir estado» ya va hoy en la actividad («Motivo: …») y sigue igual: lo escribe el propietario
    para explicar la corrección.

  Esto ajusta el RF-010 y el RF-013 de la spec. Los dos quedan corregidos ahí.
- **Todo pasa por `saveAppointment`.** Guarda las cinco columnas. Si el estado no es «Cancelada», las deja vacías,
  así el RF-013 se cumple sin código en cada camino. Un `check` de la base impide una cita no cancelada con motivo.
- **Quién canceló se guarda con su nombre**, como la actividad (`actor.name`), porque el miembro puede dejar el
  equipo. Si cancela el paciente, se guarda `PATIENT_LINK_ACTOR` («Paciente (desde su email)»).
- **El campo nuevo de la cita se llama `cancelDetails`.** `PublicAppointment.cancellation` ya existe (si el paciente
  puede cancelar y hasta cuándo); otro nombre evita confundirlos. «Tu cita» no lo devuelve.
- **Un panel abierto desde antes de publicar** manda la cancelación sin `cancel`. La API responde un error de
  validación: «Elige el motivo de la cancelación. Si no ves dónde, actualiza la página.». El panel lo muestra como
  cualquier error y la cita no cambia.
- **Las pruebas que hoy cancelan sin motivo** (por la API: `waitlist`, `analytics`, `completed-appointments`,
  `calendar-invites`, `close-appointments`, `multi-agenda`, `appointment-page`, `monthly-report` y otras) pasan a
  mandar uno, con una función común de las pruebas. Las que preparan citas canceladas por SQL no cambian.

## Diseño

### Backend

- **Migración `db/migrations/063_motivo_cancelacion.sql`** (comentada como las demás):
  - columnas en `appointments`, todas opcionales:
    - `cancel_source text`: `team` o `patient`;
    - `cancel_reason text`: el código del motivo;
    - `cancel_note text`: hasta 300 caracteres;
    - `cancelled_by_name text`;
    - `cancelled_at timestamptz`;
  - `check`:
    - sin «Cancelada», las cinco vacías;
    - con `cancel_source`, siempre `cancelled_by_name` y `cancelled_at`;
    - `team` siempre con un motivo de su lista; `patient` con uno de la suya o sin motivo;
    - `char_length(cancel_note) <= 300`.
  - Las canceladas de antes quedan con las cinco vacías y cumplen los `check`. No se rellena nada.
- **Compartido** (se cambia en el front y se copia con `npm run sync:shared`):
  - `src/lib/constants/appointment-status.ts`:
    - `TEAM_CANCEL_REASONS`: `patient_notified`, `professional_unavailable`, `rescheduled`, `other`;
    - `PATIENT_CANCEL_REASONS`: `cannot_attend`, `prefers_other_date`, `not_needed`, `other`;
    - `CANCEL_REASON_LABELS` con los textos de la spec;
    - `CANCEL_NOTE_MAX = 300`;
  - `src/lib/validations/appointment.ts`:
    - `teamCancelSchema`: motivo obligatorio de la lista del equipo y nota opcional. La nota se limpia de
      caracteres de control, se recorta y, si queda vacía, es `null`;
    - `patientCancelSchema`: motivo y nota opcionales;
    - `cancelFollowingSchema` suma `cancel`;
    - `appointmentCorrectionSchema` suma `cancelReason`, obligatorio sólo con `status: "cancelled"`;
  - `src/types/index.ts`:
    - `CancelSource`, `TeamCancelReason`, `PatientCancelReason`;
    - `AppointmentCancelDetails` (`source`, `reason`, `note`, `byName`, `at`);
    - `Appointment.cancelDetails`;
    - en `DataExportAppointment`, `cancelReason` y `cancelNote`.
- **`src/db/columns.ts`:** `appointmentColumns` suma `cancelDetails` como un objeto JSON, o `null` si no hay
  `cancel_source`. La fecha va en ISO, como las demás.
- **`src/services/business-data-service.ts`:**
  - `saveAppointment` escribe las cinco columnas desde `appointment.cancelDetails`. Las deja vacías si el estado no
    es «Cancelada». `cancelled_at` es `now()` al cancelar y se conserva en las ediciones de una cita ya cancelada;
  - `cancelDetailsFor(before, nextStatus, cancel, byName)`: los datos nuevos al pasar a «Cancelada», los de antes
    si sigue cancelada y `null` si deja de estarlo;
  - `updateStatus` recibe `cancel`. Con `nextStatus = "cancelled"` y una cita no cancelada, lo valida con
    `teamCancelSchema`. Sin él, responde el error de validación del panel viejo;
  - `saveStatusChange` recibe los datos de la cancelación y los pone en la cita antes de guardar;
  - `correctStatus`: si pasa a «Cancelada», usa `cancelReason` y el texto de la corrección como nota;
  - `create` y `update` rechazan dejar la cita cancelada (ver «Decisiones»);
  - `cancelFromPatientLink(db, before, cancel)` guarda la fuente `patient` con su motivo o sin él.
- **`src/services/appointment-series-service.ts`:** `cancelFollowing` valida `cancel` y lo guarda en cada cita que
  cancela.
- **`src/services/appointment-page-service.ts`:** `cancel(token, input)` valida con `patientCancelSchema`. Un cuerpo
  vacío vale.
- **Rutas:**
  - `PATCH …/status` pasa `req.body?.cancel`;
  - `POST /public/appointments/:token/cancel` pasa `req.body`. El límite de peticiones ya existe
    (`appointmentActionLimit`).
- **`src/services/audit-changes.ts`:** `AppointmentForAudit` suma dos campos:
  - `cancelReason`: el texto del motivo, o «—»;
  - `cancelNote`: con `hideValues`.

  `APPOINTMENT_FIELDS` los suma como «Motivo de la cancelación» y «Nota de la cancelación». Así cada cancelación,
  y cada cita que deja de estar cancelada, deja el cambio en la actividad con el `diffChanges` de siempre.
- **`src/services/data-export-service.ts`:** la consulta de `citas.xlsx` suma `cancel_reason` y `cancel_note`.
- **Sin cambios:**
  - los emails y sus plantillas;
  - las copias al profesional;
  - los avisos al celular y los de ntfy;
  - las invitaciones de calendario;
  - la analítica;
  - el calendario de /admin;
  - el informe mensual.

  Ninguno lee las columnas nuevas. Las pruebas comprueban que el motivo no aparece en ellos.

### Front

- **`src/features/appointments/cancel-reason-options.tsx`** (nuevo):
  - un `role="radiogroup"` con radios nativos, como `theme-mode-card.tsx`;
  - una fila por motivo a todo el ancho, con al menos 44 px de alto;
  - sirve para la lista del equipo y para la del paciente.
- **`src/features/appointments/cancel-appointment-dialog.tsx`** (nuevo): reemplaza a los dos `ConfirmDialog` de la
  ficha. Lleva:
  - el mismo título y la misma descripción de hoy;
  - los motivos;
  - «Nota (opcional)», con un `Textarea` y el contador «0/300» siempre a la vista, para que nada salte al elegir
    (RF-016);
  - «Cancelar cita» (o «Cancelar ésta y las siguientes») y «Volver».

  Sin motivo, «Elige el motivo» aparece bajo la lista y el foco va a la lista; no se cierra. Si la API falla, queda
  abierto con lo elegido.
- **`appointment-details-sheet.tsx`:**
  - `changeStatus("cancelled", cancel)` y `cancelThisAndFollowing(cancel)`;
  - en una cita cancelada con `cancelDetails`, el bloque nuevo `cancel-details.tsx`: «Motivo: …» (o «Motivo del
    paciente: …»), la nota y «Cancelada por … el …», con la fecha en la zona del negocio.
- **`use-appointments.ts`, `repository.ts` y `api-repository.ts`:**
  - `updateStatus` y `cancelFollowing` reciben `cancel`;
  - `cancelAppointment(token, input)` recibe el motivo del paciente.
- **`appointment-correction-dialog.tsx`:** con «Cancelada» elegido, muestra `CancelReasonOptions` sobre el motivo de
  la corrección.
- **`appointment-form-dialog.tsx`:** `statusOptions` sin «Cancelada», salvo que la cita ya lo esté.
- **`appointment-list-item.tsx`** (el historial del paciente): bajo «Cancelada», el motivo en una línea, recortado
  si no cabe.
- **`src/features/patient-appointment/appointment-actions.tsx`:** el diálogo de «Cancelar mi cita» suma
  `CancelReasonOptions` con la lista del paciente y la nota con «Lo verá el consultorio». Las dos cosas son
  opcionales. `use-public-booking.ts` las manda.
- **`src/features/data-export/sheets.ts` y `readme-html.ts`:** dos columnas en `citas.xlsx`, «Motivo de la
  cancelación» y «Nota de la cancelación», y su explicación.
- **Un backend de antes** no manda `cancelDetails`. El front lo toma como `null`: sin motivo, igual que las
  canceladas de antes.

### Para las dos partes

- **Constitución 1.56.0**, igual en los dos repos:
  - en el principio III, el motivo: obligatorio para el equipo, opcional para el paciente, interno, con las listas
    fijas;
  - en el principio II, la nota no se copia a la actividad.
- **La beta:** no lo lleva.

## Comprobación contra la constitución

| Principio | ¿Cumple? | Cómo |
|---|---|---|
| I. Todo en español | Sí | Textos, mensajes de error, código y pruebas en español |
| II. Privacidad | Sí | El motivo no sale en emails, copias, avisos, invitaciones ni en lo que ve el super admin fuera del modo soporte. La nota no se copia a la actividad. «Tu cita» no devuelve el motivo |
| III. Decisiones de producto | Sí | Las tres recomendaciones aprobadas: obligatorio para el equipo, interno y opcional para el paciente. Las reglas de quién cancela y hasta cuándo no cambian |
| IV. Se comprueba en local | Sí | `dev:local`, la migración en local y el recorrido con Playwright; nada en Vercel ni contra producción |
| V. Código compartido | Sí | Listas, validaciones y tipos en el front, copiados con `sync:shared` |
| VI. Sencillo y barato | Sí | Cinco columnas y ninguna librería; todo pasa por `saveAppointment` |
| VII. Diseño | Sí | Geist Mono; radios nativos con foco visible; filas de 44 px; claro y oscuro; 390 px sin desplazamiento de lado |
| Auditar todo | Sí | Cada cancelación deja su motivo en la actividad, con su prueba |
| Velocidad (2026-11-15) | Sí | El diálogo tiene su alto desde que se abre; nada aparece al elegir |

## Pruebas

- **Backend:**
  - suite nueva `tests/cancel-reasons.test.ts` (CE-001):
    - las formas de cancelar del panel sin motivo, con un motivo de otra lista y con cada motivo;
    - la serie, con todas las citas con el mismo motivo;
    - la corrección a «Cancelada» con la nota;
    - crear y editar a «Cancelada», rechazados; editar una cancelada conserva su motivo;
    - «Tu cita» con motivo y sin motivo, y que su respuesta no lo trae;
    - volver a Confirmada deja vacías las columnas, y la actividad conserva el motivo sin la nota;
    - el motivo y la nota no aparecen en el email de cancelación, su copia, el aviso al celular ni la invitación;
    - el `check` de la base rechaza una cita no cancelada con motivo;
    - la descarga de datos los trae;
    - el rol Profesional no ve una cita de otra agenda;
  - las suites que hoy cancelan por la API mandan un motivo;
  - el typecheck, todas las suites y la migración 063 con `npm run db:migrate` contra la base de `dev:local`.
- **Front:**
  - build, lint y todos los `check:*`;
  - un `check:cancel-reasons` nuevo:
    - las validaciones: el motivo del equipo obligatorio, la nota de 300 y la vacía;
    - el motivo del paciente opcional;
    - la corrección a «Cancelada», que pide el motivo;
    - `cancelReasonLabel` y las columnas nuevas de `citas.xlsx`.
- **Recorrido en el navegador** (Playwright con `dev:local`). Chromium a 1440 px en claro y WebKit a 390 px en oscuro
  (CE-003):
  - cancelar con cada motivo, y probar sin motivo;
  - «Otro» sin nota y una nota de 300 caracteres;
  - la serie y la corrección;
  - el paciente con motivo y sin motivo;
  - la ficha, el historial, el formulario y «Por cerrar» con su motivo;
  - un panel viejo, simulado sin `cancel`, que recibe el mensaje;
  - todo con el teclado.

  En ninguna captura hay nada que se salga o se corte, ni errores en la consola. *(Al implementar: con la cuenta de
  Gmail en `.env`, `dev:local` envía los emails del recorrido, todos al buzón de pruebas del dueño.)*
- **CE-002:** se cuentan los toques de hoy y los nuevos para cancelar: uno más, elegir el motivo.
- **Las capturas** quedan en el scratchpad y no se suben al repo.

## Riesgos

- **Muchas suites cancelan citas por la API.** Si se escapa una, falla al correr `npm test`, que es lo que se busca.
  Se arreglan con la función común.
- **~~Ya no se puede crear una cita «Cancelada».~~** Se descartó al implementar: se puede, con su motivo (ver abajo).
- **El orden de publicación.** Si el backend se publica antes que el front, el panel no puede cancelar hasta que
  Vercel publique el front: muestra el mensaje de actualizar la página. Por eso el front va primero.
- **Los motivos son fijos.** Si el dueño quiere otro, se suma a la lista en una spec corta, con su migración (el
  `check`).

## Cambios al implementar (2026-12-09)

- **El formulario sigue ofreciendo «Cancelada» y pide el motivo ahí mismo.** Quitarlo chocaba con una decisión
  guardada del dueño (2026-10-17): una sesión que ya pasó se puede registrar creándola como Completada, No asistió o
  Cancelada. Por eso, al elegir «Cancelada» en «Nueva cita» o «Editar cita», debajo del estado salen los mismos
  motivos y la nota; sin motivo no se guarda («Elige el motivo de la cancelación.»). La API pide `cancel` igual que en
  la ficha. Editar una cita que ya está cancelada conserva su motivo y no lo vuelve a pedir.
- **«Por cerrar» es la sexta forma de cancelar.** Su botón «Cancelada» (en la lista y en la pantalla que bloquea el
  panel) abre el mismo diálogo del motivo. No estaba en la tabla porque usa la misma ruta que la ficha.
- **El historial del paciente en el computador** es una tabla: el motivo va bajo «Cancelada» en la columna «Estado»
  (en el celular, en la tarjeta). En los dos se ve entero, sin recortar.
- **Las suites que cancelan** mandan el motivo cada una; no hizo falta una función común en `tests/helpers`.
- **La migración 063 se aplicó con `npm run dev:local`**, que aplica las migraciones nuevas al arrancar, y no con
  `npm run db:migrate`, que lee la base del `.env`.

