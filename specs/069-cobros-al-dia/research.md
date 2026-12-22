# Investigación: «Cobros» al día y los próximos cobros

## El monto esperado

- **Decisión:** la mensualidad de hoy (`effectiveMonthlyFee`, con los precios de los planes y las agendas de hoy) menos
  las recomendaciones libres, con la cuenta de `chargeAmounts`, que se vuelve una función pura compartida.
- **Por qué:** es lo que hacen el email de aviso (`queueBillingReminder`) y el cobro (`ensureCharge`). Así los tres
  dicen lo mismo y la prueba lo compara al centavo.
- **Descartado:** el último cobro de cada negocio, que no refleja un cambio de plan ni las recomendaciones nuevas.

## Cuántas consultas

- **Decisión:** 4 consultas para todos los negocios, y el resto en memoria.
- **Por qué:** `feeOf`, `nextUnbilledDue` y `availableRewardIds` hacen una consulta por negocio cada una. Con 200
  negocios serían unas 800 por cada carga de la página desde Lambda.
- **Descartado:** llamar a esas funciones por negocio (lento al crecer) y calcularlo todo en SQL (duplicaría la regla
  del precio, que vive en el código compartido).

## Dónde va en la API

- **Decisión:** en la misma respuesta de `GET /admin/billing`, sólo con el mes actual.
- **Por qué:** la página ya pide esa ruta al abrir y al cambiar de mes; una sola petición y un solo estado de carga.
- **Descartado:** una ruta aparte, que sumaría otra petición y otro esqueleto para una lista corta.

## «Todo al día»

- **Decisión:** se decide con las cifras que ya trae la respuesta (`counts`): nada por revisar, atrasado ni por pagar.
- **Por qué:** son las mismas que alimentan la franja y el número del menú; no hay una segunda regla.
