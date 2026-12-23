# Tareas: el cierre del día por WhatsApp

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Rama**: `dev` en los dos repos

`back/` = agenda-backend · `front/` = agenda-front

- [X] T001 Prueba de los botones en el celular del dueño, fuera de los repos.
- [X] T002 Migración back/db/migrations/071_cierre_whatsapp.sql.
- [X] T003 [US1] Botones y mensajes citados en back/src/modules/whatsapp-team/team-transport.ts.
- [X] T004 [US1] Textos y respuestas en back/src/modules/whatsapp-team/team-text.ts.
- [X] T005 [US1] [US2] back/src/modules/whatsapp-team/team-closing.ts: cuándo sale, qué dice y qué hace cada respuesta.
- [X] T006 [US1] «Asistió, no pagó» en appointment-status.ts y completion-payment.ts.
- [X] T007 [US1] La pasada y la espera conectada en team-pass.ts, scripts/whatsapp-cierre.ts y .github/workflows/cron.yml.
- [X] T008 [US3] Los botones en team-chats.ts y en los tipos de los dos repos.
- [X] T009 back/tests/whatsapp-cierre.test.ts.
- [X] T010 [US3] El chat y la tarjeta del negocio en front/src/features/admin; scripts/check-whatsapp-chat.ts.
- [X] T011 Constitución 1.75.0 en los dos repos, README y docs/arquitectura.md.
- [X] T012 Suites, comprobaciones, build y recorrido con capturas fuera del repo.
- [X] T013 Reporte; marcar las specs 071, 074 y 076 como publicadas.

Dependencias: T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009; T008 → T010 → T012 → T013.
