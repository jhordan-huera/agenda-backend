# Tareas: la ficha de cada cuenta en /admin → Usuarios

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Rama**: `dev` en los dos repos

`back/` = agenda-backend · `front/` = agenda-front

## Fase 1: Preparación

- [X] T001 Subir la constitución a 1.65.0 en back/.specify/memory/constitution.md y
  front/.specify/memory/constitution.md (la ficha de la cuenta en una ventana centrada con el fondo difuminado).

## Fase 2: Base (bloquea las historias)

- [X] T002 Tipo `AdminUserDetail` en front/src/types/index.ts; copiar con `npm run sync:shared` a back/src/shared.
- [X] T003 `adminService.getUser` en back/src/services/admin-service.ts (cuenta, negocios, acceso y 5 acciones) y la
  expresión del último acceso compartida con `listPlatformAdmins`.
- [X] T004 Ruta `GET /admin/users/:userId` en back/src/routes/platform-routes.ts y en
  back/tests/fixtures/api-routes.txt.

## Fase 3: Historias 1 y 2 - Ver la ficha (P1)

- [X] T005 [US1] `getAdminUser` en front/src/lib/data/repository.ts y api-repository.ts, `admin.user` en
  query-keys.ts y `useAdminUser` en front/src/hooks/queries/use-admin.ts.
- [X] T006 [US1] `overlayClassName` en `DialogContent` de front/src/components/ui/dialog.tsx.
- [X] T007 [US1] [US2] La ventana en front/src/features/admin/user-detail-dialog.tsx.
- [X] T008 [US1] Abrirla desde la tarjeta, el menú «…» y la fila de la lista: front/src/features/admin/user-card.tsx,
  user-parts.tsx, users-table.tsx y front/src/pages/admin/admin-users-page.tsx.

## Fase 4: Historia 3 - Actuar desde la ficha (P2)

- [X] T009 [US3] «Cambiar contraseña» y «Desactivar/Reactivar acceso» en la ficha con las confirmaciones de la
  página; `useSetUserActive` invalida la ficha.

## Fase 5: Cierre

- [X] T010 Prueba back/tests/admin-user-detail.test.ts (ver plan) y las suites relacionadas.
- [X] T011 `typecheck`, `check:modules` y, en el front, `tsc -b`, `check:*`, oxlint y build.
- [X] T012 Recorrido en local con capturas en el scratchpad; reporte en back/specs/072-ficha-de-cuenta/reporte.md.

## Dependencias

T002 → T003 → T004 → T005 → T007 → T008 → T009. T006 en paralelo con T003–T005. T010 tras T004.
