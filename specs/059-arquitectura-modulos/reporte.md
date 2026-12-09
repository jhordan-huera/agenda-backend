# Reporte: La arquitectura por módulos

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Fase 1 implementada en dev (falta la aprobación del dueño del producto); fases 2 y 3 sin empezar ·
**Fecha**: 2026-12-09

**Repos**: agenda-backend (y la constitución en agenda-front) · **Migración**: No

Un reporte para toda la spec, con una sección por fase.

## Fase 1: Backend, parte 1

### Resumen

El backend empieza a estar ordenado por áreas. Lo común a todas (la base de datos, la sesión, los errores, la
actividad, los permisos) está en `src/core`. Pacientes, servicios, horarios y citas son módulos propios, cada uno con
una sola puerta de entrada. El archivo de 1.514 líneas que mezclaba esas cuatro áreas ya no existe. Una comprobación
nueva, `npm run check:modules`, avisa en cada PR si alguien se salta un límite. Para el equipo y los pacientes no
cambia nada: las mismas rutas, las mismas respuestas y la misma base de datos.

### Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – Cada área en su módulo, en el backend | P1 | Parcial (lo de la fase 1) | La base común y los módulos `clients`, `services`, `schedules` y `appointments`. Los otros 23, en la fase 2. |
| H2 – GitHub avisa si se rompe un límite | P1 | Parcial | `check:modules` corre en «Comprobar» en modo informe. Pasa a obligatorio al terminar la fase 2. |
| H3 – Nadie nota nada | P1 | Hecha para esta fase | Lista de rutas igual, 84 de 84 suites y el recorrido de humo igual que antes. |
| H4 – Código que se entiende | P2 | Hecha para esta fase | `index.ts` con su comentario en cada módulo, el mapa `docs/arquitectura.md` y la constitución 1.57.0. |
| H5 – El front, con la misma regla | P2 | Fase 3 | Sólo la constitución, que es igual en los dos repos. |

### Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Base común y un módulo por área | Cumple en lo de esta fase | `src/core` con lo común; cuatro módulos en `src/modules`. Lo que sigue en `src/services` y `src/routes` (57 archivos) sale en `check:modules` como «pendiente» y es de la fase 2. |
| RF-002 – Puerta pública en cada módulo | Cumple | Los cuatro tienen `index.ts`, que exporta con nombre; `check:modules` da «puerta 0». |
| RF-003 – Sólo por la puerta; la base no depende de módulos | Cumple | `check:modules`: interno 0, base 0, entrada 0, ciclo 0. |
| RF-004 – Las rutas de cada área en su módulo | Cumple en lo de esta fase | Un `routes.ts` por módulo; las demás siguen en `business-routes.ts` hasta la fase 2. |
| RF-005 – Repartir el archivo que mezclaba cinco áreas | Cumple | `business-data-service.ts` (1.514 líneas) pasó a seis archivos, el mayor de 443 líneas. |
| RF-006 – El front por módulos | Fase 3 | — |
| RF-007 – Ningún archivo de más de 800 líneas | Fase 2 | Eran 8 y ahora son 7, todos en `src/services`, y se parten en la fase 2. Ninguno de los módulos nuevos pasa de 800. |
| RF-008 – La comprobación lista lo interno, la base y los ciclos, con archivo, línea y uso correcto | Cumple | Cambio de prueba (T024): `payment-service.ts` importa `appointments/appointment-fields.ts`. Salida: «src/services/payment-service.ts:1 usa lo interno de appointments (appointment-fields.ts). Usa src/modules/appointments/index.ts…». El script también se prueba a sí mismo con un caso en memoria. |
| RF-009 – Corre en GitHub; obligatoria al terminar | En parte | El paso «Límites entre módulos» está en `pruebas.yml`; se verá en GitHub al subir los commits. Con `MODE = "obligatoria"`, el cambio de prueba termina con código 1. Se deja obligatoria en la fase 2. |
| RF-010 – Las pruebas no cuentan | Cumple | `check:modules` sólo lee `src` y `scripts`. |
| RF-011 – No cambia lo que hace la app | Cumple | Sin migración. La lista de rutas, las pruebas y el recorrido de humo, sin diferencias. |
| RF-012 – Las pruebas pasan sin cambiar lo que comprueban | Cumple | 84 de 84 suites. En las pruebas sólo cambió una ruta de import (`close-appointments`) y un comentario (`clinical-support`). |
| RF-013 – Lista de rutas idéntica, comprobada sola | Cumple | `tests/api-routes.test.ts`: 226 rutas, iguales a la foto sacada antes de mover nada; ninguna tapa a otra. |
| RF-014 – Lambda, Vercel, el cron y los scripts siguen funcionando | Cumple (en local) | Lambda copia `src` entero, y `release.txt` sigue donde lo busca `core/config.ts`. Vercel compila desde `app.ts` siguiendo los imports; el typecheck pasa. `dev:local` se recargó solo con el código nuevo y sirvió el recorrido. Las pruebas del cron y de los avisos pasan. No se probó en Vercel ni en Lambda. |
| RF-015 – El código compartido, una sola fuente | Cumple | `src/shared` y `sync:shared` no se tocaron. |
| RF-016 – Cada módulo empieza con su comentario | Cumple | Los cuatro `index.ts` dicen qué hace el módulo, qué ofrece y de qué depende. Cada archivo nuevo tiene también una línea que dice qué contiene. |
| RF-017 – El mapa de módulos | Cumple para esta fase | `docs/arquitectura.md`: las capas, los 4 módulos hechos, los 23 de la fase 2 con sus archivos de hoy, las reglas, cómo agregar un módulo y las excepciones. |
| RF-018 – Se conservan los comentarios que explican por qué | Cumple | El código se movió con sus comentarios. Sólo se quitó uno que había quedado suelto y no describía nada («El servicio con el nombre de su formato de historia clínica.»). Se corrigieron los que nombraban archivos viejos (README, `app.ts` y una prueba). |
| RF-019 – La constitución recoge la regla | Cumple | 1.57.0 en los dos repos (son iguales): el principio «VIII. Módulos con límites» y `check:modules` en el IV. |
| RF-020 – Por fases, cada una con todo en verde | Cumple para la fase 1 | Typecheck, 84 suites, `check:modules`, la lista de rutas y el recorrido de humo, en verde. |
| RF-021 – Sin funciones nuevas mezcladas | Cumple | Los 8 commits de la fase 1 sólo reorganizan. Uno sólo mueve con `git mv` y el siguiente reparte. |
| CE-001 – 0 usos internos, 0 dependencias de la base, 0 ciclos | Cumple hoy (se confirma al final) | `check:modules`: interno 0 · base 0 · entrada 0 · ciclo 0 · puerta 0. |
| CE-002 – El 100 % de las pruebas | Cumple | `npm run typecheck` sin errores; `npm test` 84 de 84 (83 de antes más la lista de rutas). |
| CE-003 – 0 diferencias en la lista de rutas | Cumple | 226 y 226. |
| CE-004 – 0 archivos de más de 800 líneas al terminar | Fase 2 | Hoy son 7 (eran 8). |
| CE-005 – Arranque con no más de un 10 % de diferencia | Cumple (medido) | Mediana de 10 cargas de `src/app.ts`: 186,6 ms antes y 194,2 y 195,7 ms en dos tandas después (+4,1 % y +4,8 %). El front no cambió en esta fase. |
| CE-006 – El recorrido da lo mismo | Cumple | 12 de 12 antes y 12 de 12 después, en Chromium a 1440 px y WebKit a 390 px: reserva online, «Tu cita», iniciar sesión, cancelar con motivo desde la ficha y el panel del super admin, sin errores en la consola. |
| CE-007 – El mapa lleva a cada área | Cumple | Un script comprobó los 59 archivos que nombra el mapa: todos existen y no queda ningún archivo de `src/services` sin su fila. |
| CE-008 – El dueño aprueba cada fase | Pendiente | Falta la aprobación de la fase 1. |

**Pruebas automáticas**: `npm run typecheck` sin errores; `npm test` 84 de 84 suites; `npm run check:modules`:
interno 0 · base 0 · entrada 0 · ciclo 0 · puerta 0 · tamaño 7 · pendiente 2 (modo informe). En el front sólo cambió
la constitución: no hizo falta compilarlo de nuevo.

### Cambios respecto al plan

- **`resolveAppointmentProfessional`** (qué agenda toma una cita o un horario creado desde el panel) pasó a
  `professional-service.ts`, las agendas, y no a `appointment-fields.ts`. Lo usan también los horarios, y las citas
  usan `listSchedules`: si se quedaba en citas, horarios y citas se necesitarían entre sí. Está anotado en el plan, en
  las tareas y en el mapa.
- **`WITHOUT_NOTICE`** quedó en `appointment-status.ts`, junto a los cambios de estado que lo escriben, y no en un
  archivo aparte.
- **La ruta del horario de una agenda** (`PUT /:businessId/professionals/:professionalId/schedule`) va con los
  horarios: la atiende `scheduleService`.
- **`src/routes.ts`** reexporta todos los routers, no sólo los cuatro del plan, para que `app.ts` los tome de un solo
  lugar. Las rutas de los módulos van juntas detrás de las que siguen en `business-routes.ts`. La prueba de la lista
  de rutas confirma que ninguna tapa a otra.
- **El principio V** de la constitución (los tipos por área) se cambia en la fase 3, cuando se repartan los tipos.
  Hoy describiría algo que aún no es así.
- **`deleteExpiredSessions`** se quedó en el inicio de sesión (T008), porque también borra los códigos de acceso y las
  contraseñas temporales.

### Pendientes y riesgos

- **Las fases 2 y 3** (T026 en adelante) no se empiezan hasta que el dueño del producto apruebe esta (CE-008).
- **`check:modules` está en modo informe.** Hasta la fase 2 no frena un PR que rompa un límite: sólo lo lista.
- **Riesgo bajo:** el orden de las rutas dentro de /api/businesses cambió (las de los cuatro módulos van al final). La
  prueba de la lista de rutas comprueba que ningún camino con `:parámetro` tapa uno fijo, que es lo único que ese
  orden podría cambiar.
- **En la base local quedaron citas «Humo» de prueba** de los recorridos (el 21 y el 22 de diciembre). Son datos
  locales y no afectan a producción.

### Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-backend | 4f224ef | Spec, plan y tareas de la 059 |
| agenda-backend | 2eee840 | T001-T002: la lista de rutas de la API como prueba |
| agenda-backend | 86cfb3f | T004-T005: `npm run check:modules` y su paso en GitHub |
| agenda-backend | b184c88 | T006: la base común pasa a `src/core` (sólo mover) |
| agenda-backend | 05ec1f0 | T007-T010: la base común ya no depende de ningún área |
| agenda-backend | cc06044 | T012-T015: los archivos de pacientes y citas a `src/modules` (sólo mover) |
| agenda-backend | 89eaf70 | T011-T018: los módulos de pacientes, servicios, horarios y citas |
| agenda-backend | 6728692 | T019-T020: el mapa y la constitución 1.57.0 |
| agenda-backend | c1cea34 | T021-T025: la comprobación y el reporte de la fase 1 |
| agenda-front | 87d5d91 | La constitución 1.57.0 |

Los commits son locales: no se subió nada.

### Cómo publicarlo

Esta fase no tiene migración. Pero `dev` también tiene la **spec 058** (el motivo de la cancelación), que todavía no
está publicada y sí tiene migración. Los PR `dev` → `main` llevan las dos, en este orden:

1. El dueño del producto aplica la migración **063** de la 058 con `npm run db:migrate` en agenda-backend.
2. El PR del **front** (`dev` → `main`): la 058 y la constitución 1.57.0.
3. El PR del **backend** (`dev` → `main`): la 058 y esta fase de la 059.
4. Después, sólo mirando: que «Comprobar» pase en GitHub con su paso nuevo «Límites entre módulos», que el despliegue
   a Lambda termine bien y que el panel abra e inicie sesión como siempre.

### Texto para el PR

La spec 059 (la arquitectura por módulos), fase 1: el backend se ordena en una base común (`src/core`) y en módulos
con su puerta pública (pacientes, servicios, horarios y citas). El archivo de 1.514 líneas que mezclaba esas áreas se
reparte, y `npm run check:modules` vigila los límites en «Comprobar» (por ahora sólo informa). No cambia nada para el
equipo ni para los pacientes: las mismas 226 rutas y 84 de 84 suites. Esta fase no tiene migración (la 063 es de la
058). Reporte: https://github.com/jhordan-huera/agenda-backend/blob/main/specs/059-arquitectura-modulos/reporte.md
