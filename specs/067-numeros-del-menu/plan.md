# Plan de implementación: Números de lo pendiente en el menú del super admin

**Rama**: `dev` · **Fecha**: 2026-12-20 · **Spec**: [spec.md](./spec.md)

**Sin migración, sin variables nuevas y sin dependencias nuevas.** Al publicar, primero el backend y después el front; si
el front sale antes, el menú queda sin números hasta que la API tenga la ruta.

## agenda-backend

- `GET /admin/pending` en `src/routes/platform-routes.ts` → `adminService.getPending`.
- Reutiliza `billingCounts`, la cuenta del Resumen, y suma `pendingRewardsCount` en `referral-service.ts`, con las
  mismas condiciones que `listRewards`. Las solicitudes usan el índice por estado que ya existe.
- Ruta aparte y no `/admin/stats`: se pide cada 3 minutos, y el Resumen calcula mucho más.
- No escribe nada: no va a la actividad.

## agenda-front

- `AdminPending` en `src/types/index.ts` (compartido con `sync:shared`), `getPending` en el repositorio y
  `useAdminPending`, con los mismos tiempos que la campana. Cuelga de la clave "admin": cualquier cambio del panel lo
  pone al día.
- `components/shared/count-badge.tsx`: el globito, que ahora también usa la campana.
- `components/layout/admin-nav-pending.ts`: qué cuenta cada página. `sidebar-nav.tsx` lo muestra.
- `admin-plans-page.tsx`: la tarjeta de solicitudes, sólo si hay alguna sin responder.

## Comprobación contra la constitución

Cumple: sólo cifras (II), tiempos de la campana para no gastar CPU, sin migración, todo en español, probado en local.
La decisión se añade al principio III (versión 1.61.0, en los dos repos).
