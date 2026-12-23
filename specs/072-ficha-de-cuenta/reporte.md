# Reporte final: la ficha de cada cuenta en /admin → Usuarios

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-23, PR backend #110 y front #104) · **Fecha**: 2026-12-22

**Repos**: los dos · **Migración**: No

## Resumen

En /admin → Usuarios, tocar una cuenta abre su ficha en una ventana centrada con el fondo difuminado. Muestra:
- el nombre, el email y el teléfono completos, con «Copiar»;
- sus negocios con el rol;
- cómo entra: último acceso, sesiones abiertas, verificación en dos pasos y contraseña temporal pendiente;
- sus 5 acciones más recientes.

Desde la ficha también se cambia la contraseña y se desactiva o reactiva el acceso.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – Ver los datos completos | P1 | Hecha | Se abre desde la tarjeta, «Ver ficha» del menú «…» o la fila de «Lista» |
| H2 – Cómo usa su cuenta | P1 | Hecha | |
| H3 – Actuar desde la ficha | P2 | Hecha | Con las mismas confirmaciones de la página |

- **agenda-backend:** `GET /admin/users/:userId` (`adminService.getUser`). El cálculo del último acceso ahora es
  compartido con el equipo de la plataforma (`LAST_SIGN_IN_SQL`).
- **agenda-front:**
  - `user-detail-dialog.tsx`;
  - `DialogContent` acepta `overlayClassName`;
  - la tarjeta, el menú y la tabla abren la ficha;
  - `useAdminUser`.
- **Constitución:** 1.65.0 en los dos repos.

## Comprobación

En local, con una base desechable y la demo: API en 4100 y el front compilado en 5273. Recorrido con Playwright en
Chromium: 1440 × 900 en claro y en oscuro, y 390 × 844 en oscuro. Las capturas se revisaron y quedaron fuera del repo.

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Sólo el super admin; 404 si no existe | Cumple | `admin-user-detail.test.ts`: 403 al propietario, 404 con un id inexistente y con uno que no es uuid |
| RF-002 – Lo que trae la ficha | Cumple | La prueba: email y teléfono, negocio y rol, último acceso, sesiones, dos pasos y la contraseña temporal |
| RF-003 – Sin inicios de sesión ni historia clínica | Cumple | De 8 acciones, salen las 5 más recientes sin la de sesión ni la clínica |
| RF-004 – Verla no va a la actividad | Cumple | La actividad queda igual tras abrir dos fichas |
| RF-005 – Ventana centrada con el fondo difuminado | Cumple | Capturas: el fondo difuminado y más oscuro, y en el celular casi a todo el ancho |
| RF-006 – Sin botones en las cuentas de super admin | Cumple | El recorrido abre la ficha de «Admin Agenda360» y no hay botones |
| H1 – Se abre desde tarjeta, menú y lista; se cierra con Escape | Cumple | El recorrido. El enlace del negocio en la tarjeta lleva al negocio sin abrir la ficha |
| H3 – Desactivar desde la ficha | Cumple | La confirmación sale encima y la ficha pasa a «Desactivado» con «Reactivar acceso», sin recargar |
| CE-001 a CE-003 | Cumple | Un toque desde la lista; el email y el teléfono se leen enteros y se copian |

**Pruebas automáticas:**
- **Backend:** pasaron `typecheck`, `admin-user-detail` (prueba nueva), `platform-team`, `passwords`, `security` y
  `api-routes`, que suma la ruta nueva.
- `check:modules` no muestra nada nuevo. `admin-service.ts` ya pasaba de las 800 líneas.
- **Front:** pasaron `tsc -b`, oxlint, las 23 `check:*` y el build.

## Cambios respecto al plan

- **Los botones de abajo quedan fijos:** en una pantalla baja, la ficha se desplaza y los botones siguen a la vista.
- **En el celular, los valores de «Acceso» no se parten:** antes «No activada» salía en dos renglones.
- **La prueba crea una cuenta nueva por la API.** La actividad no se puede borrar (`protect_audit_log`), así que una
  cuenta de la demo no sirve para «nunca entró».

## Commits

| Repo | Mensaje |
|---|---|
| agenda-backend | Spec 072: la ficha de cada cuenta en /admin → Usuarios. |
| agenda-front | Spec 072: la ficha de cada cuenta en una ventana centrada. |

## Cómo publicarlo

1. No lleva migración ni variables nuevas.
2. Abrir el PR `dev` → `main`, primero en agenda-backend y después en agenda-front.
3. Para probarlo: en /admin → Usuarios, tocar una tarjeta.

## Texto para el PR

Spec 072: en /admin → Usuarios, tocar una cuenta abre su ficha en una ventana centrada con el fondo difuminado. Muestra
el email y el teléfono completos, sus negocios, cómo entra y sus últimas acciones, y permite cambiar la contraseña o
desactivar el acceso. Sin migración; primero el backend. Reporte: `specs/072-ficha-de-cuenta/reporte.md`.
