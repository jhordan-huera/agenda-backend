# Tareas: avisos por WhatsApp a los profesionales

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

## Fase 1: Preparación

- [X] T001 Migración `db/migrations/068_whatsapp_equipo.sql`:
  - `whatsapp_device` (una fila, `id = 1`);
  - `businesses.whatsapp_team boolean not null default false`;
  - `whatsapp_team_opt_outs`;
  - `whatsapp_team_messages`, con su índice de pendientes;
  - todas con RLS.
- [X] T002 Añadir `baileys` 7.2.3, fijado y sin `^`, a `package.json`, instalado con `--ignore-scripts`.
- [X] T003 Añadir a `src/core/config.ts`:
  - `WHATSAPP_SESSION_KEY` (mínimo 32 caracteres) y `WHATSAPP_TEAM_FAKE_DIR` (solo con base local);
  - `config.whatsappTeam = { key, fakeDir, redirectTo } | null`.
  - Fuera de producción, el transporte real solo envía a `WHATSAPP_REDIRECT_TO`.

## Fase 2: Base común

- [X] T004 Exportar `noticeStateFor`, `noticeText`, `agendaMessage` y `outsideAgendaWindow` en
  `src/modules/telegram/index.ts`, junto con los tipos `NoticeKind` y `NoticeData`.
- [X] T005 [P] `src/modules/whatsapp-team/team-phone.ts`: normalizar el número (`09…` → `5939…`) y enmascararlo.
- [X] T006 [P] `src/modules/whatsapp-team/team-session.ts`:
  - cifrar y descifrar con `WHATSAPP_SESSION_KEY`;
  - el estado de autenticación de Baileys en un JSON;
  - el cerrojo `lease_until`.
- [X] T007 [P] `src/modules/whatsapp-team/team-transport.ts`: la interfaz y el transporte falso por archivos.
  El real con Baileys se importa con `await import("baileys")`.

## Fase 3: Historia 1, vincular desde el panel (P1)

- [X] T008 [US1] `src/modules/whatsapp-team/team-link.ts`:
  - pedir el código y guardarlo;
  - esperar `open`, reconectar con 515 y quedarse 25 s;
  - guardar `linked` y escribir la actividad;
  - si el código vence, `codigo_vencido`.
- [X] T009 [US1] `src/modules/whatsapp-team/team-admin.ts`:
  - `GET /admin/whatsapp-team`;
  - `POST /admin/whatsapp-team/link {phone}`;
  - `POST /admin/whatsapp-team/unlink`;
  - solo el super admin, con la actividad.
- [X] T010 [US1] Front: la tarjeta «WhatsApp del equipo» (`src/features/admin/whatsapp-team-card.tsx`) en
  /admin → Configuración, con sus hooks y tipos.

## Fase 4: Historia 2, avisos al profesional (P1)

- [X] T011 [US2] `src/modules/whatsapp-team/team-queue.ts`:
  - `queueTeamNotice`, que llama a Telegram y pone en cola el de WhatsApp;
  - `queueTeamAgendas`;
  - `queueTeamReminders`, 1 hora antes.
- [X] T012 [US2] Cambiar los 6 llamados a `queueTelegramNotice` por `queueTeamNotice`:
  - `appointment-status.ts`;
  - `appointment-series-service.ts`;
  - `appointment-service.ts`;
  - `appointment-page-service.ts`;
  - `payment-service.ts`;
  - `public-booking-service.ts`.
- [X] T013 [US2] `src/modules/whatsapp-team/team-text.ts`: el paso del HTML de Telegram a WhatsApp, la línea de
  pendiente y el recordatorio.
- [X] T014 [US2] `src/modules/whatsapp-team/team-pass.ts`, `runWhatsAppTeamPass`:
  - enviar con topes y espaciado, descartar lo vencido y lo de negocios apagados;
  - con `loggedOut`, aviso por ntfy;
  - borrar a los 30 días.
- [X] T015 [US2] El cron: llamarla en `src/jobs/scheduled-tasks.ts`, ponerla en el informe y el aviso de
  `scripts/cron.ts`, y pasar `WHATSAPP_SESSION_KEY` en `.github/workflows/cron.yml`.

## Fase 5: Historia 3, BAJA y ALTA (P2)

- [X] T016 [US3] En la pasada, leer lo recibido:
  - BAJA y ALTA, con respuesta y actividad;
  - cualquier otro mensaje recibe la respuesta automática una vez al día por número (desde el 2026-12-23, sólo
    si es de un profesional de un negocio habilitado).

## Fase 6: Historia 4, habilitar el negocio (P1)

- [X] T017 [US4] `PUT /admin/businesses/:id/whatsapp-team {enabled}`, con la actividad y `whatsappTeam` en el negocio.
- [X] T018 [US4] Front: el interruptor «Avisos por WhatsApp al equipo» en la ficha del negocio.

## Fase 7: Pruebas y cierre

- [X] T019 `tests/whatsapp-team.test.ts`, con el transporte falso y el cron de verdad, para las historias 1 a 4,
  los permisos y la actividad.
- [X] T020 Comprobar:
  - backend: typecheck, `check:modules` y las suites de citas, Telegram, cron y WhatsApp;
  - front: `check:*` y build;
  - la suite entera.
- [X] T021 Una pasada real en local con la sesión del prototipo: un mensaje de prueba al celular del dueño.
- [X] T022 Pasar la constitución a 1.64.0 en los dos repos. Actualizar el README: el secreto, la vinculación y cómo
  quitarla.
- [X] T023 `reporte.md`, los commits en `dev` y los PR. Los pasos del dueño: la migración, el secreto y vincular.
