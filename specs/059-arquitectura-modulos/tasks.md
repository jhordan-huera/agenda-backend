# Tareas: La arquitectura por módulos

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend. Sin migración y sin dependencias nuevas. La beta no cambia.

Historias:
- US1: cada área en su módulo, en el backend;
- US2: GitHub avisa si se rompe un límite;
- US3: nadie nota nada;
- US4: código que se entiende;
- US5: el front, con la misma regla.

Cada paso es un commit propio en `dev`. Los que mueven archivos sólo mueven (`git mv`) y ajustan imports; partir un
archivo va en otro commit. Ninguno mezcla funciones nuevas (RF-021).

## Fase 1: Backend, parte 1

### Antes de mover nada

- [X] T001 [US3] back/tests/api-routes.test.ts: carga `src/app.ts` con un registro en `Router.prototype.route` y `Router.prototype.use` del paquete `router` (el de Express 5). Anota cada ruta (método y camino completo desde la raíz, siguiendo los routers montados) y compara la lista ordenada con back/tests/fixtures/api-routes.txt. También falla si en un mismo router un camino con `:parámetro` registrado antes tapa un camino fijo del mismo método registrado después (sólo entre rutas de módulos distintos; mientras no haya módulos, entre routers distintos). Con `UPDATE_ROUTES=1` reescribe la foto.
- [X] T002 [US3] back/tests/fixtures/api-routes.txt: la foto, sacada del código de hoy con T001. Se revisa a mano que tenga las rutas de `/public`, `/patient`, `/auth`, `/users`, `/images`, `/businesses`, `/admin`, `/push`, `/files` y `/health`.
- [X] T003 [US3] La línea base, en el scratchpad (no en el repo):
  - el tiempo de cargar `src/app.ts` en un proceso nuevo, con las variables de `dev:local`: la mediana de 10;
  - el recorrido de humo con Playwright: iniciar sesión, crear y cancelar una cita con motivo, reservar online, «Tu cita» y el panel del super admin, en Chromium a 1440 px y WebKit a 390 px. Sin errores en la consola; capturas en el scratchpad.

### La comprobación de límites

- [X] T004 [US2] back/scripts/check-modules.ts (sin dependencias; `MODE = "informe"`): lee `src/**/*.ts` y `scripts/**/*.ts` (no `tests/`, no `src/shared`, no `.d.ts`), saca los imports relativos estáticos y los `import()`, y clasifica cada archivo en `core` (`src/core`), módulo (`src/modules/<m>`), entrada (`src/app.ts`, `src/server.ts`, `src/routes.ts`, `src/jobs`, `src/db`, `scripts`) o sin módulo todavía (lo demás). Lista, con archivo y línea:
  1. lo interno de un módulo usado desde fuera de él, con «Usa src/modules/<m>/index.ts»;
  2. la base que usa un módulo, una entrada o código sin módulo;
  3. los ciclos entre módulos (Tarjan), salvo los de `ALLOWED_CYCLES` (hoy vacía, con un comentario que remite al mapa);
  4. los archivos de más de 800 líneas, salvo `SIZE_EXCEPTIONS` (`src/db/seed-data.ts`);
  5. el código sin módulo, como pendiente (sólo un número por carpeta).

  Al inicio corre un caso de prueba en memoria (un módulo que usa lo interno de otro, una base que usa un módulo y un ciclo) y se detiene con error si no encuentra los tres. En modo informe termina con 0; en modo obligatorio, con 1 si hay algo de 1 a 4. Mensajes en español.
- [X] T005 [US2] back/package.json: `"check:modules": "node scripts/check-modules.ts"`; back/.github/workflows/pruebas.yml: paso «Límites entre módulos» (`npm run check:modules`) en el trabajo «Comprobar», después del chequeo de tipos. Se anota la primera lista (el punto de partida) en el reporte.

### La base común (`src/core`)

- [X] T006 [US1] Mover con `git mv`, ajustando todos los imports (src, tests, scripts):
  - `src/config.ts` → `src/core/config.ts`;
  - `src/db/{pool,tls,columns}.ts` → `src/core/db/`;
  - `src/http/{errors,handlers,client-ip,captcha,no-store,rate-limit-store,secrets,session}.ts` → `src/core/http/`;
  - `src/services/{context,audit,audit-changes,agenda-scope,plan-limits,masking,error-reports,alerts,secret-box,file-storage,file-signature,platform-settings,web-push}.ts` → `src/core/`.

  `src/db` queda con las migraciones y los scripts de `npm run db:*`. Los comentarios que nombran rutas viejas se actualizan.
- [X] T007 [US1] back/src/core/people.ts (nuevo, con su comentario): `appointmentClientIds` y `clientNamesOf` (desde `services/appointment-clients.ts`) y `greetingName` (desde `services/public-booking-service.ts`). Quien los usaba los importa de aquí.
- [X] T008 [US1] back/src/core/session-store.ts (nuevo, con su comentario): los plazos de la sesión (`REMEMBER_DAYS`, `REMEMBER_MAX_DAYS`, `SUPER_ADMIN_REMEMBER_DAYS`, `IDLE_HOURS`, `MAX_SESSION_HOURS`, `RENEW_EVERY_MINUTES`), `createSession`, `findSessionByToken` y sus tipos (`IssuedSession`, `FoundSession`), desde `services/auth-service.ts`; `DEVICE_COOKIE` desde `services/trusted-device.ts` (pasa a `core/http/session.ts`, junto a la cookie de la sesión). `core/http/session.ts` deja de importar de `services/`. *(Cambió al implementar: `deleteExpiredSessions` se queda en el inicio de sesión, porque también borra los códigos de acceso y las contraseñas temporales.)*
- [X] T009 [US1] back/src/core/db/find-owned.ts (nuevo): `findOwned`, desde `services/business-data-service.ts`.
- [X] T010 [US1] Comprobar: `check:modules` no da nada de la regla 2 (la base no usa nada de fuera); typecheck, `npm test` y la lista de rutas en verde.

### Los módulos de la fase 1

- [X] T011 [US1] back/src/modules/appointments/booking-notice.ts (o dentro del módulo): `WITHOUT_NOTICE` sale de `services/booking-alerts.ts`, que lo importa de `src/modules/appointments/index.ts`. *(Quedó en `appointment-status.ts`, junto a los cambios de estado que lo escriben.)*
- [X] T012 [US1] back/src/modules/clients/: `client-service.ts` (`clientService`, `insertClient`, desde `business-data-service.ts`), `client-import-service.ts` (con `git mv`), `routes.ts` (las rutas `/:businessId/clients…` de `business-routes.ts`, en el mismo orden) e `index.ts` con su comentario de cabecera.
- [X] T013 [P] [US1] back/src/modules/services/: `service-catalog.ts` (`serviceService`, `peopleFor`), `routes.ts` (`/:businessId/services…`) e `index.ts`.
- [X] T014 [P] [US1] back/src/modules/schedules/: `schedule-service.ts` (`listSchedules`, `scheduleService`, `blockedTimeService`), `routes.ts` (`/:businessId/schedules…` y `/:businessId/blocked-times…`) e `index.ts`. *(También `PUT /:businessId/professionals/:professionalId/schedule`, que guarda el horario de una agenda con `scheduleService`.)*
- [X] T015 [US1] back/src/modules/appointments/:
  - `appointment-fields.ts`: `resolveAppointmentProfessional`, `assertOffersService`, `buildAppointmentFields`, `homeVisitJson`, `saveAppointment`, `cancelDetailsFor` y lo que sólo ellas usan;
  - `appointment-status.ts`: `assertStatusChange`, `changeAppointmentStatus`, `PATIENT_LINK_ACTOR`, `cancelFromPatientLink`, `setAppointmentArrival`;
  - `appointment-service.ts`: `appointmentService` y `AppointmentFilters`;
  - con `git mv`: `appointment-clients.ts` (sin lo que pasó a `core/people.ts`), `appointment-series-service.ts`, `appointments-to-close.ts`;
  - `routes.ts`: `/:businessId/appointments…`, `/:businessId/appointment-series…` y lo de «Por cerrar», en el mismo orden;
  - `index.ts` con su comentario.

  `business-data-service.ts` desaparece. Ningún archivo del módulo pasa de 800 líneas.

  *(Cambió al implementar: `resolveAppointmentProfessional` pasó a `services/professional-service.ts`, las agendas, y no a `appointment-fields.ts`. Lo usan también los horarios, y las citas usan `listSchedules`: en citas, horarios y citas se necesitarían entre sí. Primero un commit que sólo mueve con `git mv` (el archivo grande pasa a `appointment-service.ts`, para conservar su historia) y después el que lo reparte.)*
- [X] T016 [US1] back/src/routes.ts (nuevo, con su comentario): arma `businessRoutes` (`requireSuperAdminTwoFactor` primero, después lo que queda en `routes/business-routes.ts` y los routers de los cuatro módulos, en el orden de hoy), y reexporta `userRoutes`, `imageRoutes`, `publicRoutes`, `adminRoutes`. `src/app.ts` los importa de aquí y monta lo mismo que hoy. *(Reexporta todos los routers, también los de archivos, el acceso, el paciente y los avisos del celular, para que `app.ts` los tome de un solo lugar. Las rutas de cada módulo van juntas detrás de las que siguen en `business-routes.ts`; la prueba de la lista de rutas confirma que ninguna tapa a otra.)*
- [X] T017 [US1] Los demás archivos de `src/services`, `src/routes`, `src/jobs`, `scripts` y `tests` usan los cuatro módulos sólo por su `index.ts`.
- [X] T018 [US2] Comprobar: `check:modules` da 0 en las reglas 1 a 4 para `core` y los cuatro módulos; lo que queda en `src/services` y `src/routes` sale como pendiente.

### El mapa y la constitución

- [X] T019 [P] [US4] back/docs/arquitectura.md: las capas, la tabla de módulos (los de la fase 1 hechos y los de la fase 2 como pendientes, con sus archivos de hoy), las reglas, cómo agregar un módulo, cómo correr `check:modules` y las excepciones (`src/db/seed-data.ts`).
- [X] T020 [P] [US4] back/.specify/memory/constitution.md y front/.specify/memory/constitution.md (iguales), versión 1.57.0: el principio «VIII. Módulos con límites»; el IV suma `check:modules`; el V aclara que los tipos van por área (en la fase 3). *(El V se cambia en la fase 3, cuando los tipos se repartan: hoy diría algo que aún no es así.)*

### Comprobación de la fase 1

- [ ] T021 [US3] back: `npm run typecheck`, `npm test` (84 suites, con la de las rutas) y `npm run check:modules`.
- [ ] T022 [US3] El arranque (mediana de 10) contra T003: no más de un 10 % de diferencia.
- [ ] T023 [US3] El recorrido de humo de T003 otra vez: lo mismo, sin errores en la consola.
- [ ] T024 [US2] Un cambio de prueba, que no se guarda: `src/services/payment-service.ts` importa `src/modules/appointments/appointment-fields.ts`. `check:modules` lo señala con el archivo, la línea y el uso correcto. Con `MODE = "obligatoria"`, falla.
- [ ] T025 back/specs/059-arquitectura-modulos/reporte.md: la sección de la fase 1 (requisitos, medidas, commits, cómo publicar con la 058 y su migración 063 primero).

## Fase 2: Backend, parte 2

- [ ] T026 [US1] Los módulos que sólo usan la base: `files` (`file-routes`, `image-service`), `notices` (`panel-notices`), `push` (`push-notices`, `push-delivery`, `push-device-service`, `push-routes`), `loyalty` (`loyalty`), `clinical` (los tres de la historia clínica), cada uno con `routes.ts`, `index.ts` y sus rutas fuera de `business-routes.ts` y `platform-routes.ts`.
- [ ] T027 [US1] `notifications` (`notifications`, `mailer`, `gmail-transport`, `email-limits`, `calendar-invites`, `calendar-invite-reset`, `reminder-rules`); `runPaymentReminderJob` pasa a pagos.
- [ ] T028 [US1] `auth` (`auth-service`, `two-factor`, `totp`, `trusted-device`, `session-security`, `password-recovery`, `accounts`, `account-alerts`, `auth-routes`) y `accounts` (`account-service`, `business-factory`, `category-service`).
- [ ] T029 [US1] `professionals` (`professional-service`, `bank-accounts`), `payments` (`payment-service`, `pending-payments`, `payment-reminder-rules`), `owner-alerts` (`booking-alerts`).
- [ ] T030 [US1] `booking`, `appointment-page`, `scan` (`loyalty-scan`), `patient-accounts` (con `patient-routes`), `control-reminders`, `surveys`, `waitlist` (`waitlist-service`, `waitlist-offers`), `data-export`, `activity`.
- [ ] T031 [US1] `billing` (`billing-service`, `subscriptions`, `referral-service`), `analytics` (`analytics-service`, `monthly-report`), `admin` (`admin-service`, `admin-calendar-service`, `database-stats-service`).
- [ ] T032 [US1] Partir por tema, cada parte por debajo de 800 líneas: `admin-service` (1.431), `analytics-service` (1.241), `billing-service` (1.150), `notifications` (1.006), `booking-alerts` (986), `push-notices` (836) y `loyalty` (804).
- [ ] T033 [US1] Borrar `src/services`, `src/routes` (con `business-routes.ts` y `platform-routes.ts` ya vacíos) y `src/http`. `src/routes.ts` arma `/businesses`, `/public` y `/admin` sólo con routers de los módulos.
- [ ] T034 [US4] back/docs/arquitectura.md completo.
- [ ] T035 [US2] back/scripts/check-modules.ts: `MODE = "obligatoria"`; 0 en todas las reglas.
- [ ] T036 [US3] Comprobación de la fase 2: typecheck, `npm test`, `check:modules`, la lista de rutas, el arranque y el recorrido de humo; su sección en el reporte.

## Fase 3: Front

- [ ] T037 [US5] front/scripts/check-modules.ts en modo informe (las mismas reglas; base = `src/lib`, `src/components/ui`, `src/components/shared`, `src/hooks`, `src/types`; entradas = `src/app`, `src/pages`, `src/components/layout`, `src/main.tsx`, `src/sw.ts`; módulos = `src/features/*`; imports `@/…` y relativos) y `"check:modules"` en front/package.json. La línea base del tamaño de `dist/assets/*.js` comprimido.
- [ ] T038 [US5] Las piezas generales a la base: `SwitchField`, `SettingsSection`, `useSettingsForm`, `ImageUploadField`, `MetricStrip`, los colores de las gráficas, `useCaptcha` y lo que haga falta de `brand-boot`; arreglar `lib/brand-theme.ts`, `lib/auth/api-auth-service.ts`, `components/shared/map-base.ts` y `hooks/use-error-toast.ts`.
- [ ] T039 [US5] Los tipos por área: front/src/types/<área>.ts y `types/index.ts` sólo con `export type * from "./<área>"`; en back/src/shared/types, los archivos vacíos primero y después `npm run sync:shared`; back `npm run typecheck`.
- [ ] T040 [US5] `api.ts` por módulo (interfaz y llamada juntas, los mismos nombres de método), sin `lib/data/repository.ts` ni `api-repository.ts`; `lib/data` queda con `errors.ts`.
- [ ] T041 [US5] Los hooks de `hooks/queries` a su módulo; `query-keys.ts` pasa a `lib/query-keys.ts`.
- [ ] T042 [US5] Un `index.ts` con su comentario en cada módulo de `src/features`, y los imports entre módulos y desde las páginas por `@/features/<módulo>` (script de una sola vez en el scratchpad).
- [ ] T043 [US4] front/docs/arquitectura.md.
- [ ] T044 [US5] front/scripts/check-modules.ts en modo obligatorio; 0 en todas las reglas.
- [ ] T045 [US3] Comprobación de la fase 3: build, lint, los `check:*`, el tamaño del front (no más de un 1 %) y el recorrido de humo; su sección en el reporte.

## Dependencias

- T001 y T002 van antes de mover nada; T003 también (es la línea base).
- T004 y T005 antes de T006, para ver cómo baja la lista.
- T006 a T010 (la base) antes de los módulos.
- T011 a T015: `clients`, `services` y `schedules` antes de `appointments`, que los usa. T013 y T014 se pueden hacer a la vez.
- T016 y T017 después de los módulos; T018 a T025 al final de la fase.
- La fase 2 empieza cuando la fase 1 está aprobada; la fase 3, cuando la 2 está aprobada.

## Estrategia

La fase 1 es el primer paso que se puede publicar sola: la base común, la comprobación y las cuatro áreas que más se
tocan. La aprueba el dueño del producto y va en su PR (con la 058 y su migración 063 primero). Las fases 2 y 3
siguen el mismo patrón.
