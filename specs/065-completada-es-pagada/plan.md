# Plan de implementación: Completada es pagada

**Rama**: `dev` · **Fecha**: 2026-12-14 · **Spec**: [spec.md](./spec.md) · **Investigación**: [research.md](./research.md)

**Con migración 066**:
- una columna nueva en `appointments`, `paid_origin`, que dice de dónde vino el pago;
- marca como pagadas las completadas de antes;
- deja una entrada por negocio en la actividad;
- borra las fotos de los meses afectados de la analítica, para que el cron las vuelva a preparar.

Lo que cambia en cada repo:

- **agenda-backend:**
  - una sola función del módulo de citas pone y quita el pago al entrar en Completada o salir de ella. Se llama desde
    los tres caminos que cambian el estado: el cambio de estado, la creación y la edición;
  - el paciente y la fidelización tratan como «sin pagar» el pago puesto al completar;
  - «Marcar como pagada» y «Marcar todas como pagadas» dejan el pago como puesto a mano;
  - las pruebas, la constitución y esta spec.
- **agenda-front:**
  - el tipo `Appointment` lleva `paidOrigin` y hay una regla compartida, `isPaymentConfirmed`, que se copia al
    backend con `npm run sync:shared`;
  - el tablero sabe que completar deja pagada la cita;
  - los textos de la ficha, el tablero, «Cerrar todas», el formulario y «Corregir estado»;
  - la ficha dice «Pagada al completarla»;
  - el aviso de WhatsApp, la marca del comprobante y el canje de premios siguen la regla del paciente.
- **Al publicar:**
  1. la migración 066, como paso aparte;
  2. el backend;
  3. el front.

## Decisiones que salen del código

- **Un solo lugar para la regla** (research §1). Todos los caminos que cambian el estado ya pasan por tres puntos:
  - `saveStatusChange`, en `src/modules/appointments/appointment-status.ts`. Lo usan la ficha, «Por cerrar» (una
    por una y «Cerrar todas»), «Corregir estado», «Escanear» de la fidelización y «✅ Confirmar» de Telegram;
  - `create`, en `appointment-service.ts`;
  - `update`, en `appointment-service.ts`.

  Los tres ya llaman a `onAppointmentStatus` de la fidelización por el mismo motivo. Al final de cada uno va
  `syncCompletionPayment(db, actor, before, appointment)`, en un archivo nuevo del módulo
  (`completion-payment.ts`), que devuelve la cita al día. Las series sólo nacen Pendientes o Confirmadas: no la
  necesitan.
- **De dónde vino el pago** (research §2). Es una columna de texto con dos valores:
  - `completion`: puesto al completar;
  - `backfill`: las completadas de antes.

  Vacía significa «a mano». Sólo cuenta si `paid_at` tiene fecha. No hay restricción que ate las dos columnas.
  Así, durante los minutos entre la migración y el código nuevo, el «Quitar el pago» del código viejo no falla.
- **Para el paciente, el pago puesto al completar no está confirmado** (decisión del dueño, opción A). La regla
  `isPaymentConfirmed(cita)` es «tiene fecha de pago y el origen está vacío». La usan:
  - la página de pago (`paid`);
  - «Tu cita» (`payment`);
  - los datos de pago de los correos;
  - el enlace de pago del aviso de WhatsApp («Gracias por la visita» lleva el enlace de pago);
  - la marca «Comprobante recibido»;
  - el canje de premios, que ajusta el precio si el pago no está confirmado.

  Las listas del negocio («Por cobrar», tablero, Reportes, analítica) siguen mirando `paid_at`: para el negocio, la
  cita está pagada.
- **Marcar pagada a mano confirma el pago.** `setPaid(true)` pone el origen a vacío. Si la cita tenía un pago puesto
  al completar, deja una entrada «Marcó como pagada…», porque ahora el paciente ve «Pago confirmado».
- **La actividad, después de la entrada del cambio de estado.** La entrada del pago va después, con el mismo autor:
  - «Marcó como pagada la cita de … al completarla» (`appointment.paid`);
  - «Quitó el pago de la cita de … al cambiar su estado» (`appointment.payment_cleared`).

  Si la cita ya estaba pagada, no se escribe nada.
- **Las de antes, en la migración** (research §3):
  - `paid_at` se pone al final de la cita, en la zona horaria del negocio;
  - la actividad lleva una entrada del sistema por negocio («Agenda360»), con la cifra;
  - se borran las fotos de los meses de la analítica que tocan esas citas, y el cron las prepara la mañana
    siguiente (hasta 24 meses por pasada; el producto tiene 3);
  - se puede repetir sin efecto: sólo toca completadas sin pagar;
  - para deshacerla basta un `update` con `paid_origin = 'backfill'` (en el reporte, sin ejecutarlo).
- **El tablero no envía `paid: true` al atender.**
  - Al pasar una cita abierta a «Atendidas» o «Pagadas», sólo cambia el estado: el servidor pone el pago.
  - La predicción de la columna (`lands`) dice «Pagadas» en los dos casos.
  - El menú «Mover a…» de una cita abierta deja de ofrecer «Atendidas»: quedaría en «Pagadas», como hoy pasa con
    una confirmada que ya se pagó.
  - De «Pagadas» a «Atendidas» sigue siendo «Quitar el pago».

## Diseño

### Base de datos: `db/migrations/066_completada_es_pagada.sql`

Detalle en [data-model.md](./data-model.md).

### Backend

| Archivo | Cambio |
|---|---|
| `src/modules/appointments/completion-payment.ts` (nuevo) | `syncCompletionPayment`: pone el pago al entrar en Completada sin pagar y lo quita al salir si el origen no está vacío, con su entrada en la actividad |
| `src/modules/appointments/appointment-status.ts` | `saveStatusChange` la llama después de su `logAudit` y devuelve la cita al día |
| `src/modules/appointments/appointment-service.ts` | `create` y `update`, igual |
| `src/core/db/columns.ts` | `paidOrigin: "paid_origin"` |
| `src/shared/…` (copia) | `Appointment.paidOrigin` e `isPaymentConfirmed`, con `npm run sync:shared` |
| `src/services/payment-service.ts` | `paid: isPaymentConfirmed(…)` en la página pública; `setPaid` deja el origen vacío y registra la confirmación de un pago puesto al completar |
| `src/services/pending-payments.ts` | «Marcar todas como pagadas» deja el origen vacío |
| `src/services/appointment-page-service.ts` y `src/services/notifications.ts` | los datos de pago, con `!isPaymentConfirmed` |
| `src/services/loyalty.ts` | el precio se ajusta si el pago no está confirmado (dos condiciones; el archivo ya está en las excepciones de tamaño y no crece) |

### Front (`agenda-front`, rama `dev`)

| Archivo | Cambio |
|---|---|
| `src/types/index.ts` | `paidOrigin: PaidOrigin \| null` en `Appointment` |
| `src/lib/constants/payment.ts` (nuevo, compartido) | `PaidOrigin`, `PAID_ORIGIN_LABELS` («al completarla», «de las completadas de antes») e `isPaymentConfirmed` |
| `src/features/calendar/board-columns.ts` | al completar, `lands` es «Pagadas» y la acción no lleva `paid` |
| `src/features/calendar/board-view.tsx` | el texto de la confirmación y del aviso («Cita atendida y pagada»); «Comprobante recibido» con la regla del paciente |
| `src/features/appointments/appointment-details-sheet.tsx` | el aviso al completar: «Cita completada y pagada» |
| `src/features/appointments/appointment-payment.tsx` | «Pagada al completarla» o «Pagada (de las completadas de antes)» bajo «Pagada» |
| `src/features/appointments/to-close/to-close-list.tsx` | el diálogo y el aviso de «Cerrar todas» dicen que quedan pagadas |
| el formulario de la cita (crear y editar) | al elegir «Completada»: «Al guardarla, queda pagada.» |
| `src/features/appointments/appointment-correction-dialog.tsx` | si el pago vino de completarla: «Se le quitará el pago puesto al completarla.» |
| `src/features/appointments/whatsapp-notice.tsx`, `receipt-badge.tsx`, `src/features/loyalty/redeem-reward-dialog.tsx` | la regla del paciente en lugar de `paidAt` |

Los textos se cierran en [contracts/textos.md](./contracts/textos.md).

## Comprobación contra la constitución

| Regla | Cómo se cumple |
|---|---|
| III. Las decisiones de producto se respetan | **Cambio de decisión** pedido por el dueño: «Por cobrar» (spec 046) deja de ser el camino normal. Se actualiza la constitución (1.59.0). «Quitar el pago», «Por cobrar» y la regla de `PENDING_PAYMENTS_SINCE` no cambian |
| II. Privacidad de los pacientes | La entrada de la migración sólo lleva la cifra por negocio, sin nombres. Las demás usan `describeAppointment`, como hoy |
| Auditar cada acción nueva que cambia datos | Pago puesto, pago quitado, confirmación a mano y la migración tienen su entrada y su prueba |
| IV. Se comprueba en local | Pruebas con la base temporal y recorrido local. Producción no se lee: las cifras de la migración las ve el dueño en la actividad |
| V. Una sola fuente para lo compartido | El tipo y la regla se editan en el front y se copian con `npm run sync:shared` |
| VI. Sencillo y barato | Una columna y una función. Sin dependencias, tablas ni cron nuevos |
| VII. Diseño coherente | Sólo textos y una línea en la ficha, con los componentes de hoy |
| VIII. Módulos con límites | La regla vive en `src/modules/appointments`. `payment-service` y `loyalty` usan la regla compartida, no el módulo. Ningún archivo nuevo pasa de 800 líneas |

## Pruebas

- **`tests/completion-payment.test.ts`** (nuevo), con la base de pruebas:
  - **Completar pone el pago** desde la ficha, «Cerrar todas», la creación ya completada y la edición a
    Completada:
    - la cita queda con `paidOrigin: "completion"`;
    - hay una entrada `appointment.paid` «… al completarla» después de la del estado;
    - con precio 0 también.
  - **Una cita ya pagada a mano** conserva su fecha y su origen, sin una segunda entrada.
  - **«Quitar el pago»** después de completar: queda sin pagar y editar la nota no lo vuelve a poner.
  - **«Corregir estado»:**
    - quita un pago puesto al completar y deja «… al cambiar su estado»;
    - no toca uno puesto a mano;
    - completar de nuevo vuelve a pagarla.
  - **El paciente:**
    - con un pago puesto al completar, la página de pago da `paid: false` y deja subir el comprobante, y «Tu
      cita» trae `payment`;
    - con uno puesto a mano, `paid: true`.
  - **`setPaid(true)`** sobre un pago puesto al completar: el origen queda vacío y deja su entrada.
  - **«Por cobrar»:** vacío después de completar; con la cita después de quitar el pago.
  - **La migración**, repitiendo su SQL como en `booking-limits.test.ts`:
    - marca las completadas sin pagar con la fecha de la cita;
    - una entrada por negocio con la cifra, y ninguna en los negocios sin citas así;
    - no toca las pagadas a mano;
    - borra sólo las fotos de esos meses;
    - repetirla no cambia nada;
    - el `update` para deshacerla deja las mismas citas sin pagar.
- **`tests/loyalty.test.ts`:** canjear sobre una cita pagada al completarla ajusta el precio.
- **Las pruebas que hoy completan y esperan «sin pagar»** (`pending-payments`, `close-appointments`,
  `completed-appointments`, `admin-calendar`, `analytics`, `payments`, `loyalty`) se ajustan a la regla nueva. Cada
  cambio va con su motivo en el commit.
- **La foto de las rutas:** `UPDATE_ROUTES=1 npm test -- api-routes`, si cambia la forma de la cita.
- **Comprobación:**
  - en el backend: `npm run typecheck`, `npm test` (todas las suites) y `npm run check:modules`;
  - en el front: `npm run build`, `npm run lint` y los `check`.
- **Recorrido en local** (guía en [quickstart.md](./quickstart.md)) con pacientes inventados (`@agenda360.invalid`,
  cédula `PRUEBA…`). Las capturas van al scratchpad.

## Al publicar

1. **Migración 066** (`npm run db:migrate`), como paso aparte, antes del código. Después, el dueño mira la actividad
   de un negocio: la entrada «Marcó como pagadas N citas completadas de antes».
2. **PR del backend** `dev` → `main`; al terminar «Publicar en AWS Lambda», **el del front**.
3. **Después:**
   - completar una cita de prueba y ver que queda en «Pagadas»;
   - abrir su página de pago: siguen las cuentas;
   - comprobar que la ruta del calendario da 404 y no 500 (la lección de la 065);
   - a la mañana siguiente, «Mes a mes» de la analítica con los meses preparados.

## Riesgos

- **Entre la migración y el código nuevo** (unos minutos), lo que se complete queda sin pagar, como hoy. Si pasa,
  sale en «Por cobrar» y se marca a mano.
- **Hasta la mañana siguiente**, «Mes a mes» de la analítica no tiene los meses borrados. Para no esperar: GitHub →
  Actions → «Run workflow» del cron.
- **El paciente sigue viendo las cuentas** después de una sesión pagada en efectivo, como hoy. Es lo que eligió el
  dueño.
