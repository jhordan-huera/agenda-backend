# Plan: «Cobros» al día y los próximos cobros

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-22

## Resumen

Cuando no hay nada pendiente, /admin → Cobros cambia la franja de cuatro cifras por una tarjeta «Todo al día». En el
mes actual suma «Próximos cobros»: cada negocio que se cobra, con su próximo día de pago y el monto esperado. La API
añade la lista `upcoming` a `GET /admin/billing`, calculada con las mismas funciones que el cobro y el email de aviso,
en un número fijo de consultas. Sin migración.

## Contexto técnico

- **Backend:** Express 5 y PostgreSQL. Lo de esta spec vive en `src/services/billing-service.ts`, que ya tiene
  `adminBillingService.list` (spec 068), `feeOf`, `chargeAmounts`, `nextDueFrom`, `todayIn`, `TARGET_SQL` y
  `BILLABLE_SQL`, y en `src/services/referral-service.ts` (`availableRewardIds`).
- **Front:** React 19 y TanStack Query. La página es `src/pages/admin/admin-billing-page.tsx`, con
  `src/features/admin/billing/` (`billing-board.ts`, `charge-list.tsx`) y `src/features/admin/figure-strip.tsx`.
- **Código compartido:** los tipos se editan en el front y se copian con `npm run sync:shared`.
- **Pruebas:** `tests/billing-month.test.ts` (fecha fija) y `scripts/check-billing-board.ts`.

## Constitución

- **I (SDD):** spec, plan y tareas antes del código; reporte al final. ✓
- **III (UI):** la regla de «Cobros» de la spec 068 se amplía con la tarjeta «Todo al día» y «Próximos cobros».
  Versión 1.63.0, igual en los dos repos. Sin colores nuevos: el verde de «confirmado» que ya existe (`--confirmed`)
  para el visto bueno. ✓
- **Seguridad:** sólo el super admin (`authorizeSuperAdmin`, como hoy); no se exponen precios de planes, sólo montos. ✓
- **Auditoría:** sólo lectura; no va a la actividad. ✓
- **Puertos de prueba:** 4100 y 5273; los del dueño no se tocan. ✓

## Diseño

### Backend

1. **Tipo nuevo** (front `src/types/index.ts`, luego `sync:shared`): `AdminUpcomingCharge` con
   `business {id, name}`, `dueDate`, `baseAmount`, `referralDiscount`, `referralCount` y `amount`.
   `AdminBillingList.upcoming: AdminUpcomingCharge[]`.
2. **`upcomingCharges(db, at)`** en `billing-service.ts`, en 4 consultas sin importar cuántos negocios haya:
   - los negocios que se cobran: `TARGET_SQL` con `BILLABLE_SQL`, más sus agendas activas contadas en la misma
     consulta para el plan Business sin tope (la condición de `countActiveProfessionals`);
   - los precios de los planes (`getPlanPrices`), una vez;
   - sus cobros desde ayer en adelante, para saltar el día de pago que ya tiene cobro (como `nextUnbilledDue`);
   - sus recomendaciones libres, agrupadas: `availableRewardIdsByReferrer(db, ids)` en `referral-service.ts`, con el
     mismo SQL que `availableRewardIds`, que pasa a usarla.
   Después, en memoria y por negocio: su fecha con `nextDueFrom` en su zona, la mensualidad con
   `effectiveMonthlyFee` y el monto con la misma cuenta de `chargeAmounts`, que se parte en una función pura para
   que el cobro, el aviso y esta lista usen la misma. Los de mensualidad 0 no salen. Orden: fecha y nombre.
3. **`list`:** con el mes actual añade `upcoming`; con otro mes, o sin mes (la respuesta de antes), `upcoming: []`.

### Front

1. **`billing-board.ts`:**
   - `isSettled(list)`: sin nada por revisar, atrasado ni por pagar (incluye los rechazados);
   - `upcomingText(dueDate, today)`: «7 ene · en 16 días», «mañana», «hoy»;
   - `statusLine` de un pagado por transferencia, sin «Por transferencia».
2. **`settled-card.tsx` (nuevo):** «Todo al día» o «Todo cobrado en (mes)», la línea «Nadie debe nada. El próximo
   cobro es el …», lo cobrado (o «Todavía nada») y la línea pequeña de los tres en cero. Ícono de visto bueno de
   `@/components/icons`.
3. **`upcoming-list.tsx` (nuevo):** «Próximos cobros», 5 filas y «Ver los N», el total y «Con las mensualidades de
   hoy». Nombre con enlace a la ficha, como en la lista.
4. **`figure-strip.tsx`:** `FigureCell` con `empty`, que pinta «Nada» en gris y sin negrita. La analítica no lo usa y
   queda igual.
5. **`charge-list.tsx`:** `compact`, que usa en cualquier ancho la fila de dos líneas del celular, para la columna
   «Cobrado» cuando va al lado de «Próximos cobros».
6. **`admin-billing-page.tsx`:**
   - al día: tarjeta y, en el mes actual, dos columnas en `lg` (Próximos | Cobrado), una debajo de la otra antes;
   - con algo pendiente: la franja (con `empty` en las cifras en cero), la lista y «Próximos cobros» debajo;
   - al día, un `?estado=` de algo pendiente se ignora; «anulados» sigue abriendo su línea.

## Pruebas

- **Backend** (`tests/billing-month.test.ts`, fecha fija):
  - quién sale: activo con día de pago sí; suspendido, gratis, cortesía y sin día de pago no;
  - la fecha: con el cobro del mes ya creado, el del mes siguiente; un día de pago que es hoy sin cobro, hoy;
  - el monto: con una recomendación libre, igual al cobro que `ensureCharge` crea ese día (CE-003);
  - sólo con el mes actual; 403 al propietario.
- **Front** (`check:billing-board`): `isSettled`, `upcomingText` y la línea de un pagado.
- **Recorrido en local** con los cobros de producción (2 negocios pagados) y con uno por revisar: computador a
  1440 × 900 en claro y celular a 390 × 844 en oscuro; contraste AA y nada cortado.
- **Lo de siempre:** `typecheck`, `check:modules` y `npm test` por tandas en el backend; `tsc`, lint, build y las
  `check:*` en el front.

## Publicación

Sin migración. Primero el backend (el front de hoy ignora `upcoming`) y después el front.
