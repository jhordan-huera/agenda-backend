# Reporte final: Números de lo pendiente en el menú del super admin

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-20, PR backend #105 y front #99) · **Fecha**: 2026-12-20

**Repos**: los dos · **Migración**: No

## Resumen

El menú de /admin muestra un globito rojo con el número de cosas por resolver en «Cobros», «Planes» y «Resumen». Baja al
resolverlas y, sin nada pendiente, no sale. Las solicitudes de cambio de plan ahora también se responden en «Planes».

## Comprobación

Todo en local: base desechable con la demo, la API y el front compilado, con Playwright en Chromium (1440 px) y en WebKit
(390 px, oscuro). Las capturas se revisaron y quedaron fuera del repo.

| Requisito | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Globito al lado del nombre, «9+» con más de 9 | Cumple | Resumen 1, Cobros 3, Planes 1; con 12 pendientes, «9+» |
| RF-002 – Sin nada pendiente, sin número | Cumple | Con todo en 0 no sale ningún globito |
| RF-003 – Baja al resolver, no al ver | Cumple | Abrir Cobros no lo cambia; aprobar la solicitud en Planes lo quita. `admin-pending.test.ts` |
| RF-004 – Sin las mensualidades en plazo, y las mismas cifras que cada página | Cumple | `admin-pending.test.ts`: iguales al Resumen, a las solicitudes y a los descuentos |
| RF-005 – Menú oculto y celular | Cumple | En la esquina del ícono, sin cortarse y con su ayuda; en el menú del celular |
| RF-006 – Se pone al día solo | Cumple en parte | Comprobado al abrir y al resolver. Los 3 minutos y la vuelta a la pestaña usan la misma configuración que la campana y no se esperaron |
| RF-007 – Las solicitudes, también en Planes | Cumple | Aprobada desde Planes; la tarjeta desaparece |
| RF-008 – Sólo el super admin, sólo cifras | Cumple | Un propietario, 403; sin sesión, 401 |
| RF-009 – Sin la ruta, sin números y sin error | Cumple | Con un 404: una sola petición y ningún error |
| RF-010 – Lector de pantalla | Cumple | «Cobros, 2 comprobantes por revisar y 1 mensualidad atrasada» |

Además: 89 de 89 suites del backend, `typecheck`, lint, compilación y las 21 comprobaciones `check:*` del front.

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-front | b4d4a98 | Spec 067: el menú del super admin dice cuánto hay pendiente en Cobros, Planes y Resumen. |
| agenda-backend | el de este reporte | Spec 067: la API cuenta lo pendiente para el menú del super admin. |

## Cómo publicarlo

1. Sin migración ni variables nuevas: no hay pasos previos del dueño del producto.
2. PR `dev` → `main` en agenda-backend y, cuando esté publicado, en agenda-front. Si el front sale antes, el menú queda
   sin números hasta que la API tenga la ruta.

## Texto para el PR

Spec 067: el menú del super admin dice cuánto hay pendiente en Cobros, Planes y Resumen. Las solicitudes de cambio de plan
también se responden en Planes. Sin migración. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/067-numeros-del-menu/reporte.md
