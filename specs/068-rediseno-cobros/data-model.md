# Datos: Rediseño de «Cobros» del super admin

Sin tablas, columnas ni índices nuevos. Cambian una respuesta de la API y lo que la página calcula con ella.

## `GET /api/admin/billing`

Sólo el super admin; los demás, 403.

| Parámetro | Valores | Sin él |
|---|---|---|
| `status` | `in_review`, `due`, `overdue`, `paid`, `rejected`, `void` | Con `month`, todos los estados; sin `month`, `in_review` (como hoy) |
| `month` (nuevo) | `AAAA-MM` | Sin límite de mes (como hoy) |

Respuesta (`AdminBillingList`):

| Campo | Qué es |
|---|---|
| `charges` | Los cobros de la vista, hasta 200. Cada uno como hoy (`AdminBillingCharge`), más `daysLate` |
| `counts` | Cuántos hay en cada estado de la vista |
| `amounts` (nuevo) | La suma de `amount` en cada estado de la vista, en dólares |
| `months` (nuevo) | Los meses con algún cobro, más el actual, del más nuevo al más antiguo |

`counts` y `amounts` respetan el mes, pero no `status`, y suman todos los cobros aunque `charges` llegue al tope.

## Qué entra en la vista de un mes

El mes actual es el de la plataforma (`DEFAULT_TIMEZONE`). Las fechas de cada cobro, las de la zona de su negocio.

| Estado | Mes actual | Mes pasado |
|---|---|---|
| `in_review`, `due`, `rejected` | Todos | Los de `due_date` en ese mes |
| `paid` | `paid_at` en el mes | Igual |
| `void` | `updated_at` en el mes | Igual |

**Orden de `charges`:** en revisión, atrasados, por pagar y rechazados, del día de pago más antiguo al más nuevo;
después los pagados y los anulados, del último al primero.

## Lo que calcula la página (`billing-board.ts`)

**Las cifras**

| Cifra | Monto y cantidad | `?estado=` |
|---|---|---|
| Por revisar | `in_review` | `en-revision` |
| Atrasado | `overdue` | `atrasados` |
| Por pagar | `due` + `rejected` | `por-pagar` (y `rechazados`, de antes) |
| Cobrado | `paid` | `pagados` |

`?estado=anulados` abre la línea de anulados. Sin `?estado=`, la lista completa. `?mes=AAAA-MM` sólo si no es el actual;
un mes que no está en `months` se ignora.

**Los grupos**

| Grupo | Estados |
|---|---|
| Necesitan tu revisión | `in_review` |
| Esperando el pago | `overdue`, y luego `due` y `rejected` juntos por día de pago |
| Cobrado en {mes} | `paid` |
| {N} anulados en {mes}, al pie | `void` |

**La frase de cada fila**

| Caso | Texto | Debajo |
|---|---|---|
| En revisión | Comprobante de hoy, de ayer o del 12 dic | El descuento, o «Lo rechazaste antes» |
| Atrasado | 11 días de atraso | |
| Por pagar | Por pagar | Atrasado mañana, o en 3 días |
| Rechazado | Rechazado | Espera otro comprobante |
| Pagado | Pagado el 20 dic | Por transferencia, o sin comprobante y su nota |
| Anulado | Anulado el 10 dic | El motivo |

Los días de atraso se cuentan desde el día de pago, en la zona del negocio. La API ya sabe ese número (`daysSince`) y hoy
sólo lo usa para `overdueInDays`: se añade a cada cobro como **`daysLate`** (0 si no está por pagar), para no calcular
fechas de otra zona en el navegador.

## Estados de un cobro

No cambian: `due` → `in_review` → `paid` o `rejected`; `rejected` → `in_review`; `due` o `rejected` → `paid` sin
comprobante; y cualquiera sin pagar → `void`.
