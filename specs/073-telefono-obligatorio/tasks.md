# Tareas: el teléfono obligatorio en las cuentas y los negocios

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Rama**: `dev` en los dos repos

`back/` = agenda-backend · `front/` = agenda-front

## Fase 1: Preparación

- [X] T001 Constitución 1.66.0 en back/.specify/memory/constitution.md y front/.specify/memory/constitution.md (el
  teléfono obligatorio y la pantalla al entrar).

## Fase 2: Base (bloquea las historias)

- [X] T002 `requiredPhoneField` en los esquemas de front/src/lib/validations/ (auth, business, admin, team) y
  `requiredPhonesSchema`; `Session.phoneRequired` y `businessPhoneRequired` en front/src/lib/auth/types.ts y en
  front/src/types; copiar con `npm run sync:shared`.

## Fase 3: Historia 2 - Las cuentas y los negocios nuevos nacen con teléfono (P1)

- [X] T003 [US2] `createUserAccount` (back/src/services/accounts.ts), `signUp` y `assignBusinessOwner` guardan el
  teléfono.
- [X] T004 [US2] Los campos de teléfono en front/src/features/auth/register-form.tsx, add-owner-dialog.tsx,
  add-member-dialog.tsx y platform-team-card.tsx; sin «opcional» en profile-settings-form.tsx,
  business-settings-form.tsx, onboarding-steps.tsx y create-business-dialog.tsx.

## Fase 4: Historia 1 - Nadie entra sin su teléfono (P1)

- [X] T005 [US1] Las marcas de la sesión en `resolveSession` y `authService.completePhones` en
  back/src/services/auth-service.ts; ruta `PUT /auth/required-phones` en back/src/routes/auth-routes.ts y en
  tests/fixtures/api-routes.txt.
- [X] T006 [US1] `completePhones` en front/src/lib/auth/ (contrato y API) y la pantalla
  front/src/features/auth/required-phone-screen.tsx.
- [X] T007 [US1] La pantalla en dashboard-layout.tsx (sin modo soporte), admin-layout.tsx y onboarding-page.tsx.

## Fase 5: Cierre

- [X] T008 Ayudantes y suites del backend con teléfono; prueba back/tests/required-phone.test.ts; `npm test` completo.
- [X] T009 `typecheck`, `check:modules`; front `tsc -b`, `check:*`, oxlint y build.
- [X] T010 Recorrido en local con capturas fuera del repo; reporte back/specs/073-telefono-obligatorio/reporte.md.

## Dependencias

T002 → T003 → T005 → T006 → T007. T004 tras T002. T008 tras T005.
