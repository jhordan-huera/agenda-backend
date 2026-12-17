# Datos: Rediseño de la analítica del super admin

**No hay datos nuevos.** La página lee la misma foto que hoy (`AnalyticsSnapshot`, specs 016 y 057) y la serie de
meses (`/admin/analytics/months`). No cambia la API, ni el cron, ni la base.

Lo nuevo son vistas calculadas en el navegador, sin React, en `src/features/admin/analytics/analytics-view.ts`, para
poder comprobarlas con `check:analytics-view`:

## Las cifras de la franja (`platformKpis(snapshot)`)

| Cifra | De dónde sale |
|---|---|
| Citas y antes | Suma de `appointments` y `previousAppointments` de los negocios activos (como hoy el resumen sin filtros) |
| Cambio | `(citas − antes) / antes`; «nuevo» si antes 0 y ahora no; nada si las dos son 0 |
| Ingresos estimados y cobrado | Suma de `estimatedRevenue` y `collected`; con varias monedas, «Varias monedas» y la lista |
| Reservas online | `platform.rates.onlineRate`, con `platform.online` de `platform.booked` |
| Sin cerrar | Suma de `unclosed` y cuántos negocios tienen alguna |
| Salud | Cuántos `healthy` de cuántos activos y cuántos en `risk` o `critical`; no sale con un mes |

## La fila de totales de «Comparar» (`compareTotals(rows)`)

Las mismas sumas, con los negocios que dejan ver los filtros y la búsqueda; sólo cuando son menos que todos.

## Lo que más les resta (`reasonTally(businesses, 3)`)

Los textos de `health.reasons` de los negocios activos, contados: `{ reason, businesses }[]`, de más a menos, los 3
primeros.

## Las frases para ventas (`salesLines(platform, period)`)

Las de hoy, con su cifra; se quitan las que dan 0. Lista vacía si todas son 0.

## Cada tipo de negocio (`typeRows(snapshot)`)

Por tipo: nombre, citas (suma de sus negocios activos), negocios activos, con 10 o más (`withData`), `fewData`, los
valores típicos (`medians`, `averageTicket`, `appointmentsPerAgenda`), `topDays` y `topHours` (los dos primeros en la
fila, los tres al abrirla) y sus negocios ordenados por citas. Orden de las filas: por citas, de más a menos.
