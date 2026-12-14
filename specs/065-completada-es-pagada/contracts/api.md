# Contrato de la API: Completada es pagada

No hay rutas nuevas, y ninguna ruta cambia su forma de entrada.

## La cita (`Appointment`) en todas las respuestas del panel

Lleva un campo más:

```ts
paidOrigin: "completion" | "backfill" | null; // null: a mano, o sin pagar
```

## Respuestas que cambian de valor

| Ruta | Antes | Después |
|---|---|---|
| `PATCH /api/businesses/:id/appointments/:id/status` con `completed` | la cita completada, `paidAt: null` | `paidAt` con fecha y `paidOrigin: "completion"`. Si ya estaba pagada, se conserva |
| `POST /api/businesses/:id/appointments/close` (`closeAll`) | igual | cada cita queda pagada; `{ closed, skipped }` no cambia |
| `POST /api/businesses/:id/appointments` con `status: "completed"` | `paidAt: null` | pagada, `completion` |
| `PUT /api/businesses/:id/appointments/:id` que pasa a `completed` | sin pagar | pagada, `completion` |
| `POST /api/businesses/:id/appointments/:id/correct-status` | el pago se conservaba | con `completion` o `backfill` se quita; uno puesto a mano se conserva |
| `PATCH /api/businesses/:id/appointments/:id/paid` con `true` | `paid_at` se conservaba | también deja `paidOrigin: null` (pago confirmado) |
| `GET /api/public/payments/:token` | `paid: Boolean(paidAt)` | `paid: isPaymentConfirmed(cita)` |
| `GET /api/public/appointments/:token` («Tu cita») | `payment` sólo sin `paidAt` | `payment` también con un pago puesto al completar |

Las rutas exactas se toman de `src/modules/appointments/routes.ts` y `src/routes/business-routes.ts` al implementar.
Si alguna difiere, se corrige aquí. La foto de las rutas (`api-routes`) sólo cambia si cambia una ruta, y no debería.

## La actividad

| `action` | `entity_type` | Resumen |
|---|---|---|
| `appointment.paid` | `appointment` | «Marcó como pagada la cita de … al completarla» |
| `appointment.payment_cleared` | `appointment` | «Quitó el pago de la cita de … al cambiar su estado» |
| `appointment.paid_backfill` | `business` | «Marcó como pagadas N citas completadas de antes: desde ahora, completar una cita la deja pagada.» (autor «Agenda360») |
