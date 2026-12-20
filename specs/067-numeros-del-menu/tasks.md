# Tareas: Números de lo pendiente en el menú del super admin

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend.

- [X] T001 front/src/types/index.ts: `AdminPending`, y `npm run sync:shared` en el backend.
- [X] T002 back/src/services/referral-service.ts y admin-service.ts: `pendingRewardsCount` y `getPending`.
- [X] T003 back/src/routes/platform-routes.ts: `GET /admin/pending`, y la foto de rutas de tests/fixtures.
- [X] T004 back/tests/admin-pending.test.ts: cada número, cuándo baja y los permisos.
- [X] T005 front/src/components/shared/count-badge.tsx, y la campana lo usa.
- [X] T006 front: `getPending` en el repositorio, la clave y `useAdminPending`.
- [X] T007 front/src/components/layout: `admin-nav-pending.ts`, `sidebar-nav.tsx` y `admin-sidebar.tsx`.
- [X] T008 front/src/pages/admin/admin-plans-page.tsx: las solicitudes sin responder.
- [X] T009 Constitución 1.61.0 en los dos repos y la tabla de rutas del README del backend.
- [X] T010 Recorrido en local (computador, menú oculto y celular en oscuro) y reporte.
