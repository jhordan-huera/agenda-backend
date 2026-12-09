# Plan de implementación: La arquitectura por módulos

**Rama**: `dev` · **Fecha**: 2026-12-09 · **Spec**: [spec.md](./spec.md)

**Sin migración y sin dependencias nuevas.** Sólo se mueve código. No cambia lo que hace la app.
- **agenda-backend:**
  - `src/core` (la base común) y `src/modules/<módulo>`, cada módulo con su `index.ts` (la puerta pública);
  - las rutas de cada módulo en su carpeta, montadas en los mismos caminos de hoy;
  - `check:modules`, la prueba de la lista de rutas, `docs/arquitectura.md` y la constitución.
- **agenda-front:**
  - un `index.ts` por módulo (`src/features/<módulo>`);
  - los tipos por área (`src/types/<área>.ts`), las llamadas a la API y los hooks de consulta dentro de su módulo;
  - el mismo `check:modules`, su `docs/arquitectura.md` y la constitución.
- **Al publicar:** un PR `dev` → `main` por fase (ver «Fases»). Ninguna fase tiene migración ni cambia la API, así que
  el orden entre front y backend no importa. La fase 1 lleva también la spec 058: su migración 063 va primero, como
  paso aparte.

## Decisiones que salen del código

- **Hoy todo el backend es un solo nudo.** Con un script de prueba se leyeron los imports de `src` y se repartieron
  los archivos por área. Resultado: 11 áreas forman un único ciclo (citas, reserva, pagos, emails, avisos,
  fidelización, agendas, cuenta, facturación, inicio de sesión y la base), y la base depende de dos módulos. Con ese
  nudo, tocar cualquier área puede afectar a todas.
- **El nudo sale de unas pocas piezas pequeñas puestas en el lugar equivocado.** Con estos movimientos, el mismo
  script da 0 ciclos y la base no depende de ningún módulo:

  | Qué | Hoy en | Pasa a | Por qué |
  |---|---|---|---|
  | `appointmentClientIds`, `clientNamesOf` | `appointment-clients.ts` | `core/people.ts` | La auditoría (`describeAppointment`) los usa. Si se quedan en citas, la base depende de un módulo. También los usan los emails y la fidelización. |
  | `greetingName` | `public-booking-service.ts` | `core/people.ts` | Pagos lo toma de la reserva online. La reserva depende de citas y citas depende de pagos: ciclo. |
  | `web-push.ts` (el protocolo) | `services/` | `core/web-push.ts` | `config.ts` comprueba las claves VAPID al arrancar. No tiene reglas del negocio. |
  | `findSessionByToken`, `createSession`, `deleteExpiredSessions`, los plazos de la sesión, `DEVICE_COOKIE` | `auth-service.ts`, `trusted-device.ts` | `core/session-store.ts` | El middleware de sesión (`requireSignedIn`) lo usan las rutas de todos los módulos. Si viviera en el módulo de inicio de sesión, los avisos y el inicio de sesión se necesitarían entre sí (cerrar sesión pausa los avisos). |
  | `WITHOUT_NOTICE` | `booking-alerts.ts` | módulo de citas | Lo escribe el servicio de citas y lo lee el aviso de ntfy. |
  | `runPaymentReminderJob` | `notifications.ts` | módulo de pagos | Los emails no deben depender de pagos: pagos usa los emails. |
  | `loyalty-scan.ts` | junto a `loyalty.ts` | módulo propio, `scan` | «Escanear» cambia el estado de la cita y crea pacientes; las citas suman sellos. En un solo módulo, citas y fidelización se necesitarían entre sí. |
  | `findOwned` | `business-data-service.ts` | `core/db/find-owned.ts` | Es el aislamiento por negocio; lo usan pacientes, servicios, citas y horarios. |
  | `resolveAppointmentProfessional` | `business-data-service.ts` | `professional-service.ts` (las agendas) | Qué agenda toma una cita o un horario creado desde el panel. Lo usan citas y horarios, y citas usa `listSchedules`: en citas, los dos módulos se necesitarían entre sí. *(Se vio al implementar la fase 1.)* |

  `bank-accounts.ts` pasa a las agendas (es `professionals.bank_accounts`) e `image-service.ts` al módulo de
  archivos, por la misma razón: hoy obligan a pagos, la reserva y las agendas a depender de la cuenta.
- **Lo demás ya va en un solo sentido.** La base no depende de nadie. Los módulos de más abajo (archivos, avisos del
  panel, avisos en el celular, fidelización, historia clínica, servicios y horarios) sólo dependen de la base. Los de
  más arriba (super admin, analítica, reserva online, lista de espera) usan a los de abajo y nunca al revés. El
  reparto del archivo grande (pacientes, servicios, citas y horarios) se comprueba al moverlo con `check:modules`.
- **La base común (`src/core`) sólo tiene lo que no es de ningún área:**
  - `config.ts`;
  - `db/`: `pool`, `tls`, `columns` (de filas a tipos) y `find-owned`;
  - `http/`: `errors`, `handlers`, `client-ip`, `captcha`, `no-store`, `rate-limit-store`, `secrets` y `session`;
  - `context`, `audit`, `audit-changes`, `error-reports`, `alerts` (ntfy desde la API), `masking`, `secret-box`,
    `file-storage`, `file-signature`, `platform-settings`, `web-push`, `people` y `session-store`;
  - `plan-limits` (los topes del plan) y `agenda-scope` (qué ve cada profesional). Son reglas que usan casi todos
    los módulos y sólo dependen de la base de datos.
- **Los puntos de entrada no se mueven.** Vercel busca `src/app.ts`; Lambda y `dev:local` arrancan `src/server.ts`;
  el cron de GitHub corre `scripts/cron.ts`, que usa `src/jobs/`; `npm run db:*` usa `src/db/*.ts`; las migraciones
  siguen en `src/db/migrations`. Estos archivos y `scripts/` pueden usar cualquier módulo, siempre por su `index.ts`.
- **Las pruebas quedan fuera de los módulos** (`tests/`) y pueden usar lo interno: es el RF-010. Sólo cambia de
  dónde importan: hoy 42 pruebas y 6 scripts importan de `src/services`, `src/db`, `src/http`, `src/jobs` o
  `src/config.ts`.
- **Las rutas no cambian de camino.** `app.ts` monta lo mismo que hoy (`/files`, `/public`, `/patient`, `/auth`,
  `/users`, `/images`, `/businesses`, `/admin`, `/push`), con los mismos middleware y en el mismo orden. Lo que
  cambia es de dónde salen:
  - cada módulo exporta sus routers: `routes` (bajo `/businesses`), `publicRoutes` (bajo `/public`) y
    `adminRoutes` (bajo `/admin`), con los caminos completos de hoy (por ejemplo, `/:businessId/clients/:clientId`);
  - un archivo nuevo, `src/routes.ts`, arma los tres routers de hoy a partir de los de cada módulo. Primero pone los
    middleware de hoy (`requireSuperAdminTwoFactor` en `/businesses` y en `/admin`). Después pone los routers de los
    módulos, en el orden en que hoy aparecen sus rutas. También es el mapa de qué módulo atiende cada camino;
  - cada ruta va al módulo del servicio que llama. Por ejemplo, `/admin/analytics` va a analítica y
    `/public/surveys` va a encuestas.
- **El archivo grande de las rutas del negocio** (`business-routes.ts`, 651 líneas) se reparte en unos 20 módulos. Las
  que más tiene son pacientes (16), citas (14) y fidelización (10). `platform-routes.ts` (495 líneas: `/public` y
  `/admin`) se reparte igual. Los dos archivos desaparecen.
- **Los archivos conservan su nombre y su historia.** Se mueven con `git mv` en un commit que sólo mueve y ajusta
  los imports. Si hay que partirlos, va en otro commit. Así git sigue la historia de cada archivo.
- **El código compartido con el front no es de ningún módulo** (`src/shared`): todos lo usan, como hoy. Para que
  `sync:shared` copie los tipos repartidos, primero se crean en el backend los archivos nuevos vacíos (la herramienta
  sólo actualiza los que ya existen y avisa si falta uno).

## Diseño

### Backend: los módulos

| Módulo | Área | Archivos de hoy | Fase |
|---|---|---|---|
| `core` | La base común | ver arriba | 1 |
| `clients` | Pacientes | `business-data-service` (`clientService`, `insertClient`), `client-import-service` | 1 |
| `services` | Servicios | `business-data-service` (`serviceService`, `peopleFor`) | 1 |
| `schedules` | Horarios y bloqueos | `business-data-service` (`listSchedules`, `scheduleService`, `blockedTimeService`) | 1 |
| `appointments` | Citas | `business-data-service` (lo demás), `appointment-clients`, `appointment-series-service`, `appointments-to-close` | 1 |
| `auth` | Inicio de sesión, dos pasos, contraseña olvidada, dispositivo de confianza | `auth-service`, `two-factor`, `totp`, `trusted-device`, `session-security`, `password-recovery`, `accounts`, `account-alerts`, `auth-routes` | 2 |
| `accounts` | Perfil, equipo, el negocio y sus categorías | `account-service`, `business-factory`, `category-service` | 2 |
| `files` | Archivos e imágenes | `file-routes`, `image-service` | 2 |
| `professionals` | Agendas y sus cuentas bancarias | `professional-service`, `bank-accounts` | 2 |
| `booking` | Reserva online | `public-booking-service` | 2 |
| `appointment-page` | «Tu cita» | `appointment-page-service` | 2 |
| `payments` | Pagos de las citas | `payment-service`, `pending-payments`, `payment-reminder-rules` | 2 |
| `notifications` | Emails e invitaciones de calendario | `notifications`, `mailer`, `gmail-transport`, `email-limits`, `calendar-invites`, `calendar-invite-reset`, `reminder-rules` | 2 |
| `notices` | La campana del panel | `panel-notices` | 2 |
| `push` | Avisos en el celular | `push-notices`, `push-delivery`, `push-device-service`, `push-routes` | 2 |
| `owner-alerts` | Avisos por ntfy al dueño | `booking-alerts` | 2 |
| `loyalty` | Tarjeta de fidelización | `loyalty` | 2 |
| `scan` | «Escanear» | `loyalty-scan` | 2 |
| `patient-accounts` | Cuenta del paciente | `patient-accounts`, `patient-routes` | 2 |
| `clinical` | Historia clínica | `clinical-service`, `clinical-template-service`, `clinical-attachment-service` | 2 |
| `control-reminders` | Recordatorio de control | `control-reminders` | 2 |
| `surveys` | Encuesta | `surveys` | 2 |
| `waitlist` | Lista de espera | `waitlist-service`, `waitlist-offers` | 2 |
| `data-export` | Descarga de datos | `data-export-service` | 2 |
| `activity` | Actividad del negocio | `activity-service` | 2 |
| `billing` | Mensualidades y referidos | `billing-service`, `subscriptions`, `referral-service` | 2 |
| `analytics` | Analítica e informe mensual | `analytics-service`, `monthly-report` | 2 |
| `admin` | Panel del super admin | `admin-service`, `admin-calendar-service`, `database-stats-service` | 2 |

- **La forma de un módulo** (`src/modules/<módulo>/`):
  - `index.ts`: la puerta pública. Empieza con un comentario en español (qué hace, qué ofrece y de qué módulos
    depende) y exporta con nombre lo que ofrece (`export { … } from "./…"`), sin `export *`, para que se vea qué
    es público;
  - `routes.ts`: sus routers;
  - los archivos de hoy, con su nombre.

  Lo demás es interno. Un módulo usa lo suyo con rutas relativas (`./…`) y lo de otro sólo con
  `../<otro>/index.ts`.
- **El archivo grande** (`business-data-service.ts`, 1.521 líneas) se reparte así:
  - `core/db/find-owned.ts`: `findOwned`;
  - `clients/client-service.ts`: `clientService` e `insertClient` (unas 300 líneas);
  - `services/service-catalog.ts`: `serviceService` y `peopleFor` (unas 130);
  - `schedules/schedule-service.ts`: `listSchedules`, `scheduleService` y `blockedTimeService` (unas 150);
  - `appointments/`:
    - `appointment-service.ts`: `appointmentService` (unas 340);
    - `appointment-fields.ts`: cómo se arma y se guarda una cita (`buildAppointmentFields`, `saveAppointment`,
      `cancelDetailsFor`…);
    - `appointment-status.ts`: los cambios de estado (`assertStatusChange`, `changeAppointmentStatus`,
      `cancelFromPatientLink`, `setAppointmentArrival`, `PATIENT_LINK_ACTOR`).
- **Los otros archivos de más de 800 líneas** se parten por tema en la fase 2, cada parte por debajo de 800:
  - `admin-service` (1.431);
  - `analytics-service` (1.241);
  - `billing-service` (1.150);
  - `notifications` (1.006);
  - `booking-alerts` (986);
  - `push-notices` (836);
  - `loyalty` (804).

  El corte de cada uno va en las tareas. `db/seed-data.ts` (1.080, los datos de la demo) queda como excepción
  nombrada en el mapa.
- **Al terminar la fase 2 desaparecen** `src/services`, `src/routes` y `src/http`. `src/db` queda con las
  migraciones y los scripts de `npm run db:*`.

### Front

- **La base común** del front: `src/lib`, `src/components/ui`, `src/components/shared`, los hooks generales de
  `src/hooks` y `src/types`. No usa ningún módulo. Hoy hay cinco excepciones, que se arreglan:
  - `lib/brand-theme.ts`;
  - `lib/auth/api-auth-service.ts`;
  - `components/shared/map-base.ts`;
  - `hooks/use-error-toast.ts`;
  - los hooks de `hooks/queries`, que pasan a sus módulos.
- **Los puntos de entrada:** `src/app`, `src/pages`, `src/components/layout`, `main.tsx` y `sw.ts`. Usan los
  módulos sólo por su `index.ts`.
- **Hoy el front también tiene un nudo:** 19 de los 31 módulos están en un mismo ciclo. Casi siempre es por una
  pieza de pantalla general que vive dentro de un módulo y la usan otros:
  - `SwitchField`, `SettingsSection`, `useSettingsForm` e `ImageUploadField`, en ajustes;
  - `MetricStrip`, en el inicio;
  - los colores de las gráficas, en reportes;
  - `useCaptcha`, en la reserva.

  Esas piezas pasan a la base (`components/shared` o `lib`). Lo que es de un área se usa por su `index.ts`.
  `check:modules` dice qué queda.
- **Los tipos** (`types/index.ts`, 2.826 líneas) se reparten en un archivo por área (`types/appointments.ts`,
  `types/clients.ts`, `types/admin.ts`…). `types/index.ts` queda sólo con `export type * from "./<área>"`, así los
  316 `from "@/types"` de hoy siguen funcionando. En el backend se crean primero los archivos vacíos y después
  `npm run sync:shared` los llena.
- **Las llamadas a la API:** hoy están en `lib/data/repository.ts` (la interfaz, 809 líneas) y
  `lib/data/api-repository.ts` (474). Pasan a un `api.ts` por módulo (por ejemplo, `features/clients/api.ts` con
  `clientsApi`), con la interfaz y la llamada juntas y los mismos nombres de método. `data.listClients(…)` pasa a
  `clientsApi.listClients(…)`. En la base quedan `lib/api/client.ts` (el cliente HTTP) y `lib/data/errors.ts`
  (`DataError`, `getErrorMessage`).
- **Los hooks de consulta** (`hooks/queries/use-*.ts`, 25 archivos) pasan a su módulo. `query-keys.ts` queda en la
  base (`lib/query-keys.ts`): son las claves con que un módulo refresca lo de otro (cancelar una cita refresca el
  paciente) y no tienen lógica.
- **Los imports de un módulo a otro** (hoy 553 entre módulos y páginas) pasan a `@/features/<módulo>`. Se cambian
  con un script de una sola vez, que no se guarda en el repo.

### Las dos partes

- **`check:modules`** (`scripts/check-modules.ts`): un script propio en cada repo, sin dependencias. Lee los
  imports de `src` y de `scripts` (los estáticos y los `import()`), sin `tests/`, y lista:
  1. un archivo de fuera de un módulo que usa un archivo interno del módulo. Ejemplo: «src/modules/payments/payment-service.ts:12
     usa lo interno de appointments (appointment-fields.ts). Usa src/modules/appointments/index.ts»;
  2. la base que usa un módulo o código sin módulo todavía;
  3. los ciclos entre módulos, salvo los justificados en el mapa (la lista va también en el script, y hoy está
     vacía);
  4. los archivos de más de 800 líneas, salvo las excepciones del mapa;
  5. mientras dura la reorganización, el código que todavía no tiene módulo (`src/services`…), como pendiente.

  Cada regla se comprueba con un caso de prueba al inicio del script. Por ejemplo, un módulo que usa lo interno de
  otro, una base que usa un módulo y un ciclo. Si el script no encuentra los tres, se detiene con error.
  - **Modo informe:** muestra la lista y termina bien;
  - **Modo obligatorio:** falla si encuentra algo. Pasa a obligatorio al terminar la fase 2 en el backend y la
    fase 3 en el front;
  - **En GitHub:** en el backend, un paso nuevo «Límites entre módulos» en el trabajo «Comprobar» de
    `pruebas.yml`. En el front lo toma solo el paso de `check:*`. Como `main` ya exige «Comprobar», el modo
    obligatorio basta para que `main` rechace un PR que rompa un límite.
- **La lista de rutas** (`tests/api-routes.test.ts` y la foto `tests/fixtures/api-routes.txt`): la prueba carga
  `src/app.ts` con un registro en el `Router` de Express (`route` y `use` del paquete `router`). Así anota cada ruta
  con su método y su camino completo, y compara la lista ordenada con la foto. La foto se saca del código de hoy,
  antes de mover nada. La prueba también falla si un camino con `:parámetro` de un módulo tapa un camino fijo de
  otro: es lo único que podría cambiar al repartir los routers.
- **El mapa** (`docs/arquitectura.md` en cada repo) explica:
  - las capas;
  - una tabla con cada área, su módulo, lo que ofrece y de qué depende;
  - las reglas y cómo agregar un módulo;
  - cómo correr `check:modules`;
  - las excepciones (los archivos de más de 800 líneas y, si los hubiera, los ciclos justificados).
- **Los comentarios:**
  - cada `index.ts` lleva su comentario de cabecera;
  - los comentarios que explican por qué se mueven con su código;
  - se actualizan los que nombran rutas de archivos viejas (por ejemplo, «ver services/web-push.ts» en `config.ts`);
  - no se agregan comentarios que repitan el código.
- **La constitución 1.57.0** (MENOR, en los dos repos):
  - un principio nuevo, «VIII. Módulos con límites», con las reglas de arriba (la base no usa módulos, cada módulo
    con su puerta pública, sin ciclos, archivos de hasta 800 líneas, el código nuevo va en su módulo y
    `check:modules` obligatorio);
  - el principio IV suma `check:modules`;
  - el V aclara que los tipos van por área.

## Fases

Cada fase termina con todo en verde, su recorrido y la aprobación del dueño del producto (CE-008). Después, cuando
el dueño lo pida, va un PR `dev` → `main`. Cada paso es un commit propio. Ninguno mezcla funciones nuevas con la
reorganización (RF-021).

1. **Backend, parte 1:**
   1. la foto de las rutas y su prueba, con el código de hoy;
   2. `check:modules` en modo informe y su paso en GitHub. Su primera lista es el punto de partida;
   3. `src/core`, con los movimientos de la tabla de «Decisiones»;
   4. los módulos `clients`, `services`, `schedules` y `appointments`, con sus rutas fuera de `business-routes.ts` y
      `src/routes.ts`;
   5. el mapa (lo que ya está movido) y la constitución 1.57.0;
   6. al terminar, `check:modules` da 0 en lo movido, y lo que queda en `src/services` sale como pendiente.
2. **Backend, parte 2:**
   1. los otros 23 módulos, de abajo hacia arriba (primero los que sólo usan la base);
   2. partir los siete archivos de más de 800 líneas;
   3. borrar `src/services`, `src/routes` y `src/http`;
   4. el mapa completo;
   5. `check:modules` en modo obligatorio.
3. **Front:**
   1. `check:modules` en modo informe;
   2. las piezas generales a la base;
   3. los tipos por área, con los archivos vacíos primero en el backend y `sync:shared`;
   4. `api.ts` y los hooks de cada módulo;
   5. el `index.ts` de cada módulo y los imports por su puerta pública;
   6. el mapa;
   7. `check:modules` en modo obligatorio.

El reporte (`reporte.md`) es uno para la spec, con una sección por fase.

## Comprobación contra la constitución

- **I. Todo en español:**
  - los comentarios, el mapa, los mensajes de `check:modules` y este plan van en español;
  - los nombres de carpetas siguen en inglés, como hoy.
- **II. Privacidad:** no cambia qué datos se guardan, se muestran ni se envían. Los recorridos usan los datos demo
  locales.
- **III. Decisiones de producto:** ninguna cambia. Las rutas, los textos y las respuestas son los mismos, y lo
  comprueba la prueba de la lista de rutas.
- **IV. Se comprueba en local:**
  - todo en local (`dev:local`, el front compilado);
  - GitHub corre lo de siempre y además `check:modules`.
- **V. Una sola fuente:** los tipos siguen saliendo del front y se copian con `sync:shared`. Sólo se reparten en
  más archivos.
- **VI. Sencillo y barato:**
  - sin dependencias ni servicios nuevos;
  - el arranque en frío se mide antes y después (CE-005). Hoy `app.ts` ya carga todas las rutas al arrancar, así
    que repartir en más archivos sólo suma la lectura de esos archivos.
- **VII. Diseño:** no cambia ninguna pantalla.
- **Restricciones técnicas:**
  - Vercel compila con `@vercel/express` y los errores de tipos son fatales: `npm run typecheck` en cada paso, y
    `src/app.ts` sigue en su lugar;
  - el paquete de Lambda lleva `src/` entera, sin cambios;
  - las migraciones siguen en `src/db/migrations`.
- **Flujo:** spec, plan, tareas, implementación y reporte. Un PR por fase, sólo cuando el dueño lo pide, y sin
  firma de herramientas de IA.

## Pruebas

- **En cada paso:**
  - backend: `npm run typecheck`, `npm test` (83 suites más la de la lista de rutas) y `npm run check:modules`;
  - front: `npm run build`, `npm run lint` y los `check:*` (17 más `check:modules`).
- **La lista de rutas:** 0 diferencias con la foto en cada fase (CE-003).
- **`check:modules`:**
  - su caso de prueba al inicio;
  - al final de la fase 2 (backend) y de la fase 3 (front): 0 usos de lo interno de otro módulo, 0 dependencias de
    la base hacia un módulo, 0 ciclos sin justificar y 0 archivos de más de 800 líneas fuera de las excepciones
    (CE-001, CE-004);
  - un cambio de prueba, que no se guarda, en el que pagos usa un archivo interno de citas: la comprobación lo
    señala y falla (Historia 2).
- **El arranque:** el tiempo de cargar `src/app.ts` en un proceso nuevo, con las variables de `dev:local`. Se toma
  la mediana de 10, antes y después de cada fase del backend, y no debe crecer más de un 10 % (CE-005).
- **El front compilado:** la suma de `dist/assets/*.js` comprimida y el archivo de entrada, antes y después de la
  fase 3. No debe crecer más de un 1 % (CE-005).
- **El recorrido de humo:** antes y después de cada fase, en local, con Playwright:
  - iniciar sesión;
  - crear una cita y cancelarla con su motivo;
  - reservar online;
  - abrir «Tu cita»;
  - abrir el panel del super admin.

  Se hace en Chromium a 1440 px y en WebKit a 390 px, sin errores en la consola, y se comparan las capturas
  (CE-006). Manda pocos emails al buzón de pruebas (la cita, la cancelación y la reserva). Las capturas van al
  scratchpad, nunca al repo.
- **El mapa:** se eligen 10 áreas al azar y se comprueba que cada una lleva a su módulo y a sus archivos (CE-007).

## Riesgos

- **Choques con otros cambios** (Dependabot, un arreglo urgente):
  - cada fase es corta y mientras dura no se empiezan funciones nuevas;
  - los movimientos van en commits aparte, así un conflicto se resuelve rehaciendo el movimiento.
- **El orden en que se cargan los archivos:** al cortar ciclos cambia qué archivo se carga primero. Si algún archivo
  hace algo al cargarse (crear el pool, leer la configuración), podría usar algo que todavía no está listo. Lo
  detectan las pruebas, el arranque y el recorrido. Hoy esos archivos son pocos y están en la base.
- **Una ruta tapada al repartir los routers:** lo detecta la prueba de la lista de rutas.
- **El front compilado crece por los `index.ts`:** Vite quita lo que no se usa, pero un archivo que hace algo al
  cargarse se incluye entero. Se mide (CE-005). Si crece, se marca en `package.json` qué archivos no hacen nada al
  cargarse (`sideEffects`), o la página lo importa del archivo directo con su excepción en el mapa.
- **`sync:shared` con los tipos nuevos:** si falta un archivo en el backend, la herramienta se detiene y lo dice.
  Por eso los archivos vacíos se crean primero.
- **Las pilas de errores en Sentry** cambian de nombre de archivo. Es aceptable (spec, casos límite).
- **El nudo del front es grande (19 módulos):** si una dependencia no se puede cortar sin cambiar lo que hace la
  app, queda justificada en el mapa y en la lista del script, en lugar de forzar el corte.
- **El cron de GitHub corre el código de `main`:** `scripts/cron.ts` y `src/jobs/` no cambian de lugar, así que
  sigue funcionando antes y después de cada PR.
