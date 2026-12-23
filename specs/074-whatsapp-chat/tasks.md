# Tareas: los mensajes del WhatsApp del equipo, como un chat

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Rama**: `dev` en los dos repos

`back/` = agenda-backend · `front/` = agenda-front

- [X] T001 Constitución 1.67.0 en los dos repos.
- [X] T002 Migración back/db/migrations/069_whatsapp_chat.sql.
- [X] T003 Tipos en front/src/types/index.ts y `npm run sync:shared`.
- [X] T004 [US1] El texto guardado al enviar en back/src/modules/whatsapp-team/team-pass.ts.
- [X] T005 [US2] Las respuestas guardadas en team-transport.ts y team-pass.ts.
- [X] T006 [US1] back/src/modules/whatsapp-team/team-chats.ts y sus rutas; tests/fixtures/api-routes.txt.
- [X] T007 Pruebas en back/tests/whatsapp-team.test.ts.
- [X] T008 [US1] Llamadas, claves y hooks en front/src/lib/data y front/src/hooks/queries.
- [X] T009 [US1] [US2] front/src/features/admin/whatsapp-chat/ y scripts/check-whatsapp-chat.ts.
- [X] T010 [US1] [US3] Página, ruta, menú y enlace desde Configuración.
- [X] T011 Suites, chequeos, build y recorrido con capturas fuera del repo.
- [X] T012 Reporte; marcar las specs 071, 072 y 073 como publicadas.

Dependencias: T002 → T004 → T005 → T006 → T007; T003 → T008 → T009 → T010 → T011 → T012.
