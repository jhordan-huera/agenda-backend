# Modelo de datos: «Cobros» al día y los próximos cobros

Sin tablas ni columnas nuevas. Un tipo nuevo en la respuesta.

## `AdminUpcomingCharge` (se calcula, no se guarda)

| Campo | Tipo | De dónde sale |
|---|---|---|
| `business` | `{ id, name }` | el negocio |
| `dueDate` | `ISODate` | su próximo día de pago sin cobro creado, en su zona (`nextDueFrom`) |
| `baseAmount` | `number` | la mensualidad de hoy (`effectiveMonthlyFee`) |
| `referralDiscount` | `number` | lo que restan sus recomendaciones libres, sin pasar de la mensualidad |
| `referralCount` | `number` | cuántas recomendaciones usaría |
| `amount` | `number` | `baseAmount − referralDiscount`, nunca negativo |

**Quiénes:** los negocios de `BILLABLE_SQL` (activos, con propietario, de pago, sin cortesía, con día de pago y primer
cobro) cuya mensualidad de hoy es mayor que 0.

**Orden:** `dueDate` y después el nombre.

## `AdminBillingList`

Suma `upcoming: AdminUpcomingCharge[]`: la lista con el mes actual y vacía con cualquier otro mes o sin mes.
