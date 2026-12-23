# Tareas: configurar los prospectos

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Rama**: `dev` en los dos repos

`back/` = agenda-backend · `front/` = agenda-front

- [X] T001 Tipos en front/src/types/index.ts, copiados a back/src/shared/types/index.ts.
- [X] T002 [US1] Migración back/db/migrations/073_opciones_prospectos.sql, con «No respondió».
- [X] T003 [US2] back/src/modules/prospects/options.ts y sus rutas.
- [X] T004 [US3] Versión 2 en back/src/modules/prospects/google-script.ts; google-sheet.ts y sheet-connection.ts.
- [X] T005 back/tests/prospects-options.test.ts y la hoja falsa de tests/helpers/fake-google-sheet.ts.
- [X] T006 [US1] [US2] front/src/features/admin/prospects/prospects.ts, priority.ts y workbook.ts con las opciones.
- [X] T007 [US2] front/src/features/admin/prospects/options-draft.ts y prospect-options-dialog.tsx.
- [X] T008 [US3] front/src/features/admin/prospects/update-sheet-dialog.tsx y sheet-code.tsx.
- [X] T009 [US2] La plantilla plantilla-prospectos.xlsx sin listas.
- [X] T010 front/scripts/check-prospects.ts.
- [X] T011 Constitución 1.77.0 en los dos repos.
- [X] T012 Suites, comprobaciones, build y recorrido con capturas fuera del repo.
- [X] T013 Reporte.

Dependencias: T001 → T002 → T003 → T004 → T005; T001 → T006 → T007 → T008 → T009 → T010 → T012 → T013.
