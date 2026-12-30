# Plan: primeros pasos, pago en la consulta, Inicio y Reportes

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-30

## Constitución

- **II (privacidad):** el aviso al super admin lleva el negocio y los días; nada de pacientes. ✓
- **III (spec 039):** cambia una regla, aprobada por el dueño: el paciente detiene los recordatorios con «Pagaré en la consulta». Se añade. ✓
- **III (nada escribe solo a los negocios):** el WhatsApp lo envía el super admin. ✓
- **VI (costo):** una consulta corta en Inicio, sólo con la lista abierta; el aviso va en la pasada del cron. ✓
- **Pooler:** ningún `SET` de sesión: los tiempos máximos los pone el cliente de PostgreSQL. ✓

## Base de datos

Migración `077_primeros_pasos_y_pago_en_consulta.sql`:
- `businesses.first_steps_link_at` y `first_steps_closed_at`; los negocios con citas quedan cerrados.
- `businesses.payment_at_visit` (encendido) y `appointments.pay_at_visit_at`.
- `platform_settings.stalled_business_days` (3; 0 no avisa) y `businesses.stalled_notified_at`.
- `panel_notices` acepta `business_stalled`.

## Servidor

1. **Módulo `first-steps`:** `GET /businesses/:id/first-steps`, `POST …/link` y `POST …/close` (`business.manage`); los negocios parados, para el
   aviso y para la lista de /admin; `GET` y `PUT /admin/stalled-notice`.
2. **`payment-service.ts`:** `POST /public/payments/:token/at-visit`. El archivo del comprobante se revisa antes de la transacción.
3. **`notifications.ts`:** la consulta de los recordatorios salta las citas marcadas; el email ofrece «Pagaré en la consulta».
4. **`push-notices.ts`:** `queueStalledBusinessNotices`, una vez por negocio (`stalled_notified_at`).
5. **`pool.ts`:** 8 s para conectar y 15 s por consulta, sólo en Lambda y Vercel (Lambda corta a los 30). El cron no los lleva.

## Pantallas

- **Inicio:** `first-steps-card.tsx`, `today-card.tsx` con `today-todo.ts`, y `share-booking.ts`.
- **Reportes:** pestañas con `?ver=`.
- **Pago:** `pay-at-visit-card.tsx`; la marca, en `receipt-badge.tsx`.
- **/admin:** «Por resolver», la ficha del negocio, el interruptor del comprobante y Configuración → Avisos.

## Pruebas

- Servidor: `first-steps.test.ts`, `payment-reminders`, `payments` y `pool-errors`; después, todas.
- Navegador: `check:today` y `check:overview`; recorrido de 280 a 2560 px y a 1222 × 865.
