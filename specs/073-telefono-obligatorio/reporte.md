# Reporte final: el teléfono obligatorio en las cuentas y los negocios

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-23, PR backend #110 y front #104) · **Fecha**: 2026-12-22

**Repos**: los dos · **Migración**: No

## Resumen

El teléfono ahora es obligatorio en el registro, el perfil, el onboarding, los datos del negocio y las altas del super
admin (negocio, propietario, miembro y super admin). Lo exigen el formulario y la API.

Quien entra sin teléfono ve sólo «Agrega tu teléfono» hasta guardarlo. Al propietario con el negocio sin teléfono
también se le pide ese, en la misma pantalla. Pasa en el panel, en /admin y en el onboarding, después de la contraseña
temporal; en el modo soporte no aparece.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – Nadie entra sin su teléfono | P1 | Hecha | El propietario, también el del negocio |
| H2 – Las cuentas y los negocios nacen con teléfono | P1 | Hecha | Formularios y API |
| H3 – No se puede borrar | P2 | Hecha | Ya no dice «opcional» |

- **agenda-backend:**
  - en la sesión, `phoneRequired` y `businessPhoneRequired`;
  - `PUT /auth/required-phones` (`authService.completePhones`);
  - las altas guardan el teléfono;
  - `assignBusinessOwner` se lo pone a una cuenta existente sólo si no tenía.
- **agenda-front:**
  - `required-phone-screen.tsx`, que sale en `dashboard-layout`, `admin-layout` y `onboarding-page`;
  - el campo en el registro y en las altas del super admin;
  - sin «opcional» en el perfil, el negocio, el onboarding y el alta de un negocio.
- **Esquemas compartidos:** `requiredPhoneField` en todos, con el mensaje «El teléfono es obligatorio» también si falta el
  campo, y `requiredPhonesSchema`.
- **Constitución:** 1.66.0 en los dos repos.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Las altas y ediciones lo exigen | Cumple | `required-phone.test.ts`: miembro, super admin, negocio, registro y propietario sin teléfono dan 400 «El teléfono es obligatorio»; el perfil y el negocio no se vacían; otro dato del negocio se cambia sin mandarlo |
| RF-002 – Las marcas de la sesión | Cumple | El propietario ve las dos; la recepción y el super admin, sólo la suya |
| RF-003 – La pantalla, después de la contraseña temporal | Cumple | Recorrido en local, y la API responde `password_change_required` a quien tiene la temporal |
| RF-004 – Guarda sólo los que faltan, sin pisar | Cumple | Con uno solo de los dos: 400 y no guarda nada a medias; otra vez con otros números: no cambia nada |
| RF-005 – La actividad | Cumple | «Agregó su teléfono» (`user.phone_added`) y «Agregó el teléfono del negocio» (`business.updated`); el del super admin va sin negocio |
| RF-006 – El modo soporte no lo pide | Cumple | El panel no la muestra con `session.support`; la sesión del super admin nunca trae la marca del negocio |
| El propietario que se asigna | Cumple | A una cuenta sin teléfono se le pone el escrito; a la que tenía, se le conserva |

**Recorrido en local:** base desechable, API en 4110 y el front compilado en 5283, con Playwright en Chromium.
- El propietario sin teléfonos ve los dos campos y no ve el menú. Vacío, marca los dos; al guardar, entra al panel, y
  la vez siguiente entra directo.
- La recepción, a 390 × 844 en oscuro, sólo ve el suyo.
- El super admin lo agrega y sigue a /admin.
- El registro pide el teléfono.
- Las capturas quedaron fuera del repo.

**Pruebas automáticas:**
- **Backend:**
  - `typecheck` y `check:modules`, sin nada nuevo;
  - `api-routes`, con la ruta nueva;
  - las 16 suites que creaban cuentas o negocios sin teléfono, ya ajustadas;
  - la suite completa: 92 de 93. La que falló, `patient-accounts`, falla igual con el código ya publicado: inventaba un
    teléfono con la hora y a ratos salía «00…», que no es válido. Se corrigió la prueba y pasa.
- **Front:** `tsc -b`, oxlint, las 23 `check:*` y el build.

## Cambios respecto al plan

- **El teléfono no puede empezar con paréntesis.** Es la regla de siempre: «(02) 234-5678» no vale, «02 234 5678» sí.
  La spec ya lo dice así.
- **Un formulario viejo sin el campo** recibe «El teléfono es obligatorio», no el mensaje técnico de zod.

## Pendientes y riesgos

- La API no bloquea las demás rutas a quien no tiene teléfono: la pantalla está en el panel (fuera de alcance en la
  spec).
- **Publicar el backend y el front juntos:** el front publicado hoy no manda el teléfono en el registro ni en las
  altas, así que con el backend nuevo y el front viejo esas pantallas responderían «El teléfono es obligatorio».

## Commits

| Repo | Mensaje |
|---|---|
| agenda-backend | Spec 073: el teléfono obligatorio en las cuentas y los negocios. |
| agenda-front | Spec 073: el teléfono obligatorio y la pantalla «Agrega tu teléfono». |

## Cómo publicarlo

1. No lleva migración propia. Sale con la 071, que necesita la 068.
2. Fusionar primero el PR del backend y en seguida el del front.
3. Para probarlo, entrar con una cuenta sin teléfono: aparece «Agrega tu teléfono».

## Texto para el PR

Spec 073: el teléfono es obligatorio en las cuentas y los negocios; quien entra sin el suyo lo agrega en «Agrega tu
teléfono» (y el propietario, también el del negocio). Reporte: `specs/073-telefono-obligatorio/reporte.md`.
