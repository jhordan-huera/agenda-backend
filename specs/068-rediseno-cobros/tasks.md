# Tareas: Rediseño de «Cobros» del super admin («Tablero compacto»)

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend. Sin migración. La beta no cambia.
Pruebas que pide el plan: `tests/billing.test.ts`, la nueva `check:billing-board` y el recorrido en local.

## Fase 1: La base (bloquea las historias)

- [X] T001 [P] back/.specify/memory/constitution.md y front/.specify/memory/constitution.md: versión 1.62.0 con las reglas de «Cobros» en el principio III (iguales en los dos).
- [X] T002 front/src/types/index.ts: `amounts` y `months` en `AdminBillingList` y `daysLate` en `AdminBillingCharge`; front/src/lib/validations/admin.ts: `adminBillingMonthSchema` («AAAA-MM», del 01 al 12). Después, `npm run sync:shared` en back.
- [X] T003 back/src/services/billing-service.ts: `list(ctx, query, at)` con `month` opcional, los montos por estado, los meses y `daysLate`, con las reglas de data-model.md («Qué entra en la vista de un mes»). Sin `month`, la respuesta de hoy.
- [X] T004 back/tests/billing.test.ts: montos iguales a la suma, mes actual con lo pendiente de antes, mes pasado sólo lo suyo, confirmado en otro mes y cerca de medianoche, `daysLate`, `months`, 400 con un mes mal escrito, 403 al propietario y sin `month` como hoy.
- [X] T005 [P] front/src/features/admin/billing/billing-board.ts (nuevo, sin React): cifras, grupos y orden, frase de cada fila, motivos de un toque (de 3 a 300 caracteres) y dirección `?estado=` y `?mes=`, según data-model.md.
- [X] T006 front/scripts/check-billing-board.ts y `check:billing-board` en front/package.json: todo lo de T005 con cobros de prueba y fecha fija.
- [X] T007 front/src/lib/data/repository.ts, front/src/lib/data/api-repository.ts, front/src/hooks/queries/use-admin.ts y query-keys.ts: `listBillingCharges(month)`, `useAdminBilling(month)` y `useBillingReceipt(chargeId, enabled)`.

## Fase 2: Historia 1, cuánto dinero hay en cada estado (P1)

**Prueba independiente:** las cuatro cifras coinciden con la suma y filtran al tocarlas.

- [X] T008 [US1] front/src/features/admin/figure-strip.tsx (nuevo): la celda y la rejilla de front/src/features/admin/analytics/analytics-kpis.tsx, que pasa a usarla sin cambiar a la vista; con `aria-pressed` cuando la celda filtra.
- [X] T009 [US1] front/src/pages/admin/admin-billing-page.tsx: la franja con «Por revisar», «Atrasado», «Por pagar» y «Cobrado», su filtro en `?estado=` y el esqueleto del mismo alto.

## Fase 3: Historia 2, una fila por cobro (P1)

**Prueba independiente:** cada dato de las tarjetas de hoy está en su fila o al abrirla.

- [X] T010 [P] [US2] front/src/features/admin/billing/charge-dialogs.tsx (nuevo): «Pagado sin comprobante» y «Anular», tal como están en la página.
- [X] T011 [US2] front/src/features/admin/billing/charge-list.tsx (nuevo): grupos, filas con «Revisar», «Opciones» o «Ver», la línea de anulados, la lista vacía y el aviso de más de 200.

## Fase 4: Historia 3, revisar y decidir en el mismo lugar (P1)

**Prueba independiente:** dos toques dejan un cobro pagado con el comprobante a la vista.

- [X] T012 [P] [US3] front/src/features/admin/billing/receipt-preview.tsx (nuevo): foto con enlace firmado y `referrerPolicy="no-referrer"`, aviso para PDF o foto que no se muestra, borrado a los 3 meses, y error con «Reintentar».
- [X] T013 [US3] front/src/features/admin/billing/charge-sheet.tsx (nuevo): decidir, rechazar en el mismo panel y sólo ver; el cobro ya resuelto por otra persona; el foco al cerrar.

## Fase 5: Historia 4, mirar un mes (P2)

**Prueba independiente:** el mes pasado muestra sólo lo suyo; el actual, todo lo pendiente.

- [X] T014 [US4] front/src/pages/admin/admin-billing-page.tsx: el selector con `months`, `?mes=` sólo si no es el actual y los enlaces de hoy funcionando.

## Fase 6: Historia 5, desde el celular (P2)

**Prueba independiente:** a 390 px se revisa y confirma sin que nada se corte.

- [X] T015 [US5] front/src/features/admin/billing/charge-list.tsx y charge-sheet.tsx: dos líneas por cobro, panel a lo ancho con los botones fijos abajo y zonas de toque de 40 px o más.

## Fase 7: Pulido y comprobación

- [X] T016 back: `npm run typecheck`, `npm run check:modules` y `npm test`. front: `npm run build`, `npm run lint` y todas las `check:*`.
- [X] T017 Recorrido según quickstart.md en puertos propios (1440 px claro en Chromium y 390 px oscuro en WebKit): CE-001 a CE-007, teclado y consola sin errores; la analítica, igual que antes.
- [X] T018 back/specs/068-rediseno-cobros/reporte.md con `/speckit-reporte` y el estado de la spec.

## Dependencias

- T002 va antes que T003, T005 y T007. T003 va antes que T004.
- T005 y T007 bloquean las historias. T008 va antes que T009.
- Las historias 1, 2 y 3 se juntan en la página: T009, T011 y T013. T014 y T015, después.
- T016 y T017 al final; T018 cierra.

## En paralelo

- T001, T003 y T005 (después de T002) tocan archivos distintos.
- T010 y T012 no dependen entre sí.

## Estrategia

Lo mínimo útil son las historias 1 a 3. Se publica todo junto: primero back y después front.
