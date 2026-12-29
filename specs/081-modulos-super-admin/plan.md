# Plan: los módulos del super admin

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-29

## Constitución

- **II (privacidad):** sólo cifras, nombres de negocios y lo que ya estaba en la hoja de prospectos. ✓
- **III (Cobros y analítica, «Tablero compacto»):** se suman las gráficas; la franja pasa a tarjetas y nada de lo que filtraba se pierde. Se
  actualiza el texto en los dos repos. ✓
- **Costo:** las citas por día van en la foto que prepara el cron, no en la página. ✓
- **Sin animaciones** fuera de la analítica. ✓

## Servidor

1. **Negocios:** `GET /admin/businesses` suma `monthlyFee` (la cuenta de los próximos cobros, `monthlyFees` en `billing-service.ts`) y
   `recent` (citas de los últimos 30 días, en 10 tramos de 3).
2. **Cobros:** `GET /admin/billing?month=` suma `paid` (`paidMonths`, que también usa el Resumen) y `onTime`.
3. **Analítica:** `analytics-daily.ts`. Cada negocio de la foto lleva `daily`: por día, sus citas, las online, las atendidas, las inasistencias
   y los ingresos, del periodo y del anterior. Versión 3 de la foto; `fillMonthDays` completa los meses ya preparados.

## Pantallas

1. **Piezas comunes** en `features/admin/`: `figure-card.tsx`, `month-columns.tsx` y `split-bar.tsx`; `Panel` y `Sparkline`, del Resumen.
2. **Negocios:** `features/admin/businesses/`, con sus cálculos en `businesses.ts`.
3. **Cobros:** la tarjeta grande y la del mes, en `features/admin/billing/`.
4. **Prospectos:** `prospect-figures.ts` y sus tres tarjetas. `replied`, opcional, en cada estado configurado.
5. **Analítica:** `analytics-days.ts`, las tarjetas de cifras, la tarjeta grande y «Cómo terminaron».

## Pruebas

- Servidor: `admin-overview`, `billing-month`, `analytics`, `analytics-months` y `prospects-options`.
- Reglas del navegador: `check:businesses`, `check:billing-board`, `check:prospects` y `check:analytics-view`.
- Recorrido de 280 a 2560 px y a 1222 × 865, en claro y en oscuro, y con la API anterior.

## Parte 2

- **Servidor:** migración `076_cuentas_por_dia.sql` (`daily_active_accounts`); `account-days.ts` anota la cifra en cada pasada del cron y la da en
  `GET /admin/users/days`. `GET /admin/users` suma `lastSignInAt`.
- **Pantallas:** `calendar/` (cifras, tarjeta del día y por día de la semana), `plans/`, `users/` y `categories/`.
- **Pruebas:** `account-days.test.ts`, `check:admin-modules`, `check:admin-calendar` y el recorrido de 280 a 2560 px.

## Parte 3

- **Servidor:** `GET /admin/activity/days` (14 días) y `GET /admin/whatsapp-team/days` (el mes), sólo para el super admin; `health.prospectsKey` en
  `GET /admin/stats`. Sin migración: salen de lo que ya se guarda.
- **Pantallas:** `activity/`, `whatsapp-chat/month-figures.tsx`, `settings/` y `database/`. Los filtros, en `filter-select.tsx`.
- **Pruebas:** `admin-days.test.ts`, `check:admin-modules` y el recorrido de 280 a 2560 px.
