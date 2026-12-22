# Reporte final: «Cobros» al día y los próximos cobros

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-22, PR backend #108 y front #102) · **Fecha**: 2026-12-22

**Repos**: los dos · **Migración**: No

## Resumen

Cuando no hay nada pendiente, /admin → Cobros ya no muestra tres «$0,00» en grande. En su lugar sale una tarjeta «Todo al
día» con lo cobrado en el mes y la fecha del próximo cobro. En el mes actual aparece «Próximos cobros»: cada negocio que
se cobra, cuándo paga y cuánto se espera, con el total. Si algo queda pendiente vuelve la franja de la spec 068, con las
cifras en cero en gris («Nada»).

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – Todo al día | P1 | Hecha | |
| H2 – Próximos cobros | P1 | Hecha | |
| H3 – Con algo pendiente | P2 | Hecha | |
| H4 – Filas de cobrado | P3 | Hecha | |

## Comprobación

En local, con una base desechable y los mismos cobros que hay en producción: 2 negocios activos que pagan el 7 y el 20,
todo pagado en noviembre y diciembre, y 2 anulados de negocios suspendidos. Después, un tercer negocio con un comprobante
por revisar. API en 4100 y front compilado en 5273. Recorrido con Playwright: Chromium a 1440 × 900 en claro y WebKit a
390 × 844 en oscuro. Las capturas se revisaron y quedaron fuera del repo.

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Tarjeta en lugar de la franja | Cumple | Diciembre: «Todo al día»; noviembre: «Todo cobrado en noviembre» |
| RF-002 – Lo cobrado como cifra principal; los ceros en una línea | Cumple | $29,98 en grande y «Por revisar: nada · Atrasado: nada · Por pagar: nada», que no filtra |
| RF-003 – La fecha del próximo cobro | Cumple | «Nadie debe nada. El próximo cobro es el 7 ene.»; `check:billing-board`, con hoy y mañana |
| RF-004 – Vuelve la franja, con «Nada» en gris | Cumple | Con un comprobante, «Por revisar $9,99» y dos cifras en «Nada»; al confirmarlo, vuelve «Todo al día» sin recargar |
| RF-005 – Cada negocio, su fecha, cuánto falta y el monto | Cumple | «7 ene · en 16 días $14,99» y «20 ene · en 29 días $14,99» |
| RF-006 – La cuenta del cobro y del aviso | Cumple | `billing-month.test.ts`: con una recomendación, $18,50, igual al cobro que se crea ese día |
| RF-007 – El total y la aclaración | Cumple | «Total esperado, con las mensualidades de hoy $29,98»; el total sin arrastrar decimales |
| RF-008 – 5 a la vista y «Ver los N» | Cumple | Con `UPCOMING_VISIBLE` y su botón con `aria-expanded` |
| RF-009 – Sólo los que se cobran | Cumple | La prueba deja fuera la cortesía, el suspendido y el gratuito |
| RF-010 – Sin «Por transferencia» | Cumple | El recorrido y `check:billing-board`; los pagados sin comprobante siguen con su nota |
| RF-011 – Sólo el super admin | Cumple | Un propietario recibe 403, sin los próximos cobros |
| RF-012 – Lo de la spec 068, igual | Cumple | Las pruebas de la 068 pasan; con algo pendiente, la misma franja, lista y panel |
| RF-013 – 390 px, claro y oscuro, teclado y lector | Cumple | Nada se sale de lado; la tarjeta es una sección con su título; las cantidades se leen con su palabra |
| CE-001 – Ningún «$0,00» en grande | Cumple (medido: 0; antes, 3) | El recorrido busca «$0,00» de 18 px o más |
| CE-002 – Todo a la vista a 1440 × 900 | Cumple | Las dos secciones terminan antes de los 900 px |
| CE-003 – El monto, al centavo con el cobro | Cumple | `billing-month.test.ts` |
| CE-004 – A 390 × 844, la tarjeta y el primer próximo cobro sin bajar | Cumple | El primer próximo cobro termina antes de los 844 px |
| CE-005 – Con algo pendiente, lo de la 068 | Cumple | La lista de pendientes empieza donde antes; confirmar sigue en 2 toques |
| CE-006 – Contraste AA | Cumple | 33 textos al día y 44 con algo pendiente, en claro y en oscuro |

**Pruebas automáticas**: backend, `typecheck`, `check:modules` (informe, sin avisos nuevos) y `npm test`: pasan las 90 suites en una sola corrida, sin fallos.
Front, `tsc`, lint, build y las 22 `check:*`, con los casos nuevos de `check:billing-board`.

## Cambios respecto al plan

- **Sin la opción `compact` en la lista:** las filas se adaptan al ancho de su columna (consultas de contenedor) y no al
  de la pantalla. Así, «Cobrado» al lado de «Próximos cobros» usa la fila de dos líneas sin una opción aparte.
- **Las fechas de los próximos cobros van sin el año** («7 ene», no «7 ene 2027»): caen siempre en el mes siguiente.
- **Las cifras en cero no dicen «Ninguno» debajo:** «Nada» en gris ya lo dice.
- **La línea de los ceros se parte por estado** en el celular, sin cortar «Por pagar» en dos renglones.

## Pendientes y riesgos

- **El monto esperado es un cálculo:** si cambia el plan, el precio o una recomendación antes del día de pago, el cobro
  lleva lo que valga ese día, como hoy. La página lo aclara junto al total.

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-front | 53aa996 | Spec 069: «Cobros» al día y los próximos cobros. |
| agenda-backend | el de este reporte | Spec 069: la API de «Cobros» devuelve los próximos cobros. |

## Cómo publicarlo

1. Sin migración ni variables nuevas.
2. PR `dev` → `main` primero en agenda-backend (el front de hoy no usa el dato nuevo); cuando la API esté publicada, en
   agenda-front.
3. Después: abrir /admin → Cobros y ver «Todo al día» con los próximos cobros de los 2 negocios.

## Texto para el PR

Spec 069: «Cobros» del super admin sin «$0,00» repetidos cuando todo está pagado: tarjeta «Todo al día» y los próximos
cobros de cada negocio, con el monto que se espera. Sin migración; primero el backend. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/069-cobros-al-dia/reporte.md
