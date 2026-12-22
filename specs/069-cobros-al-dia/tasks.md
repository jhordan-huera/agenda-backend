# Tareas: «Cobros» al día y los próximos cobros

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Rama**: `dev` en los dos repos

`back/` = agenda-backend · `front/` = agenda-front

## Fase 1: Preparación

- [X] T001 Marcar la spec como aprobada en back/specs/069-cobros-al-dia/spec.md y subir la constitución a 1.63.0 en
  back/.specify/memory/constitution.md y front/.specify/memory/constitution.md (regla de «Cobros»: «Todo al día» y
  «Próximos cobros»).

## Fase 2: Base (bloquea las historias)

- [X] T002 Tipo `AdminUpcomingCharge` y `AdminBillingList.upcoming` en front/src/types/index.ts; copiar con
  `npm run sync:shared` a back/src/shared.
- [X] T003 `availableRewardIdsByReferrer(db, ids)` en back/src/services/referral-service.ts, con el SQL de
  `availableRewardIds`, que pasa a usarla.
- [X] T004 Partir la cuenta de `chargeAmounts` en una función pura en back/src/services/billing-service.ts, usada por
  el cobro, el aviso y la lista nueva.

## Fase 3: Historia 2 - Próximos cobros (P1)

- [X] T005 [US2] `upcomingCharges(db, at)` en back/src/services/billing-service.ts: 4 consultas (negocios que se
  cobran con sus agendas activas, precios, cobros desde ayer y recomendaciones libres) y el cálculo en memoria; sin
  los de mensualidad 0; orden por fecha y nombre.
- [X] T006 [US2] `adminBillingService.list` devuelve `upcoming` con el mes actual y `[]` con otro mes o sin mes.
- [X] T007 [US2] Pruebas en back/tests/billing-month.test.ts: quién sale, la fecha (cobro ya creado, día de pago hoy),
  el monto igual al cobro de `ensureCharge` con una recomendación, sólo el mes actual y 403 al propietario.
- [X] T008 [P] [US2] `upcomingText` en front/src/features/admin/billing/billing-board.ts y
  front/src/features/admin/billing/upcoming-list.tsx: 5 filas, «Ver los N», total y «Con las mensualidades de hoy».

## Fase 4: Historia 1 - Todo al día (P1)

- [X] T009 [US1] `isSettled` en billing-board.ts y front/src/features/admin/billing/settled-card.tsx: «Todo al día» o
  «Todo cobrado en (mes)», la línea del próximo cobro, lo cobrado o «Todavía nada», y la línea de los tres en cero.
- [X] T010 [US1] `compact` en front/src/features/admin/billing/charge-list.tsx (filas de dos líneas a cualquier ancho).
- [X] T011 [US1] front/src/pages/admin/admin-billing-page.tsx: al día, tarjeta y dos columnas (Próximos | Cobrado) en
  el mes actual; un `?estado=` de algo pendiente se ignora y «anulados» sigue funcionando.

## Fase 5: Historia 3 - Con algo pendiente (P2)

- [X] T012 [US3] `empty` en `FigureCell` (front/src/features/admin/figure-strip.tsx): «Nada» en gris; la franja de
  Cobros lo usa en las cifras en cero y «Próximos cobros» va debajo de la lista.

## Fase 6: Historia 4 - Filas de cobrado (P3)

- [X] T013 [US4] `statusLine` de un pagado por transferencia, sin «Por transferencia».

## Fase 7: Cierre

- [X] T014 Casos nuevos en front/scripts/check-billing-board.ts (`isSettled`, `upcomingText`, la línea de un pagado).
- [X] T015 Comprobaciones: back `typecheck`, `check:modules` y `npm test` por tandas; front `tsc`, lint, build y las
  `check:*`.
- [X] T016 Recorrido en local (4100 y 5273) con los cobros de producción y con uno por revisar: 1440 × 900 en claro,
  390 × 844 en oscuro, contraste AA; capturas fuera del repo.
- [X] T017 back/specs/069-cobros-al-dia/reporte.md, estado de la spec y commits locales en `dev`.

## Dependencias

T002–T004 antes de todo. T005 → T006 → T007. T008 y T009–T013 del front después de T002. T014–T017 al final.
