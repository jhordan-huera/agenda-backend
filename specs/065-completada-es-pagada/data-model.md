# Modelo de datos: Completada es pagada

## `appointments`: columna nueva

| Columna | Tipo | Regla |
|---|---|---|
| `paid_origin` | `text`, puede estar vacía | `check (paid_origin in ('completion', 'backfill'))`. Vacía significa «a mano». Sólo cuenta si `paid_at` tiene fecha |

En el tipo compartido es `Appointment.paidOrigin: PaidOrigin | null`, con `PaidOrigin = "completion" | "backfill"`.

## Estados del pago de una cita

| Estado | `paid_at` | `paid_origin` | Para el negocio | Para el paciente |
|---|---|---|---|---|
| Sin pagar | vacío | (no cuenta) | sin pagar | sin pagar |
| Pagada a mano | fecha | vacío | pagada | «Pago confirmado» |
| Pagada al completarla | fecha | `completion` | pagada | sin pagar: cuentas y comprobante |
| Pagada de las de antes | fecha | `backfill` | pagada | sin pagar: cuentas y comprobante |

## Transiciones

| Cuándo | Antes | Después | Entrada en la actividad |
|---|---|---|---|
| La cita entra en Completada (crear, editar, cambio de estado) | sin pagar | `paid_at = now()`, `completion` | `appointment.paid`: «Marcó como pagada la cita de … al completarla» |
| La cita entra en Completada | pagada (cualquier origen) | igual | ninguna |
| La cita sale de Completada («Corregir estado») | `completion` o `backfill` | sin pagar, origen vacío | `appointment.payment_cleared`: «Quitó el pago de la cita de … al cambiar su estado» |
| La cita sale de Completada | a mano | igual | ninguna |
| «Marcar como pagada» (`setPaid(true)`) | sin pagar | `paid_at = now()`, origen vacío | `appointment.paid`, como hoy |
| «Marcar como pagada» | `completion` o `backfill` | misma fecha, origen vacío | `appointment.paid`: «Marcó como pagada la cita de …» (el paciente ya ve «Pago confirmado») |
| «Quitar el pago» (`setPaid(false)` o tablero) | pagada | sin pagar, origen vacío | `appointment.payment_cleared`, como hoy |
| «Marcar todas como pagadas» | sin pagar | `paid_at = now()`, origen vacío | una por cita, como hoy |
| Editar una cita Completada sin cambiar el estado | cualquiera | igual | la de la edición, como hoy |

El autor de las entradas nuevas es quien hizo el cambio de estado.

## Migración `066_completada_es_pagada.sql`

Se puede repetir sin efecto:

1. `alter table appointments add column if not exists paid_origin text check (…)`.
2. Las de antes, en una sola sentencia con CTE:
   - `update appointments a set paid_at = (a.date + a.end_time) at time zone b.timezone, paid_origin = 'backfill'
     from businesses b where b.id = a.business_id and a.status = 'completed' and a.paid_at is null returning
     a.business_id, a.date`;
   - `insert into audit_logs (business_id, actor_id, actor_name, action, entity_type, entity_id, summary)`: una
     fila por negocio con `null`, `'Agenda360'`, `'appointment.paid_backfill'`, `'business'`, el id del negocio y
     «Marcó como pagadas N citas completadas de antes: desde ahora, completar una cita la deja pagada.» (con
     «1 cita completada» en singular);
   - `delete from analytics_month_snapshots where month in (meses de esas citas)`.
3. No toca `updated_at`: para el paciente y el calendario la cita no cambió.

**Para deshacerla** (sólo si el dueño lo pide; va en el reporte, no se ejecuta):

```sql
update appointments set paid_at = null, paid_origin = null where paid_origin = 'backfill'
```

Después hay que volver a preparar los meses, como en el paso 2.
