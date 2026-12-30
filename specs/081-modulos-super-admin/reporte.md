# Reporte: los módulos del super admin

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Parte 1, publicada (2026-12-29, PR back #132, front #129). Parte 2, publicada (2026-12-29, PR back #133, front #130). Parte 3,
publicada (2026-12-29, PR back #134, front #131) · **Repos**: los dos · **Migración**: sólo la
parte 2, `076_cuentas_por_dia.sql`

## Parte 1

Negocios, Cobros, Prospectos y Analítica siguen el estilo del Resumen: las cifras con su mini gráfica, las gráficas y la lista.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Las mensualidades | Cumple | `admin-overview.test.ts`: las mismas de los próximos cobros; `check:businesses` |
| RF-002, RF-003 – Lo cobrado y quién paga a tiempo | Cumple | `billing-month.test.ts`, con la fecha fija |
| RF-004, RF-005 – Las citas por día | Cumple | `analytics.test.ts` y `analytics-months.test.ts`: suman lo mismo y, en un mes ya preparado, nada más cambia |
| RF-006 – Estados de los prospectos | Cumple | `check:prospects`, con los de siempre y con otros |
| RF-007 – Colores | Cumple | Recorrido en claro y en oscuro |
| RF-008 – De 280 a 2560 px | Cumple | Las cuatro páginas en 10 anchos, también a 1222 × 865 |
| RF-009 – Sin datos de pacientes | Cumple | `analytics.test.ts`: la foto entera no los tiene |
| CE-001 – Las cifras y una gráfica en la primera pantalla | Cumple | Capturas a 1222 × 865 |
| CE-002 – Nada se pierde | Cumple | 28 casos en local: filtros, panel del comprobante, meses, configuración, API anterior y fallas |

Pasan todas las suites del backend y las 26 comprobaciones del front.

## Cambios respecto a la propuesta

- **Negocios:** «Mensualidades», «Cerca del límite» y «Sin uso» llevan una barra con su parte: no se guarda su historia.
- **Cobros:** los filtros son por revisar, atrasado, por pagar y cobrado, los mismos de antes.
- **Prospectos:** las barras del embudo son proporcionales. La lista conserva sus grupos; se escribe desde la ficha o la lista de hoy.
- **Analítica:** los ingresos y las citas sin cerrar pasan de la franja a las tarjetas de abajo. «Cómo terminaron» sale de «Uso», porque ya
  está arriba en todas las pestañas.

## Publicación

1. PR `dev` → `main` del backend y, cuando esté arriba, el del front: la API de antes no acepta «Significa que respondió». Sin migración ni
   variables.
2. Las gráficas por día salen cuando el cron vuelve a preparar la foto, en su próxima pasada después de las 06:00.

## Parte 2

Calendario, Planes, Usuarios y Categorías, en el mismo estilo.

| Requisito | Resultado | Cómo se comprobó |
|---|---|---|
| RF-008 – De 280 a 2560 px | Cumple | Las cuatro páginas en 10 anchos, también a 1222 × 865, y en oscuro |
| RF-010 – Cuántas cuentas entran cada día | Cumple | `account-days.test.ts`: cada una una vez, sin el super admin, en la hora de Ecuador y sin guardar quiénes |
| RF-011 – El ingreso por plan | Cumple | `check:admin-modules` |
| CE-002 – Nada se pierde | Cumple | 16 casos en local: paneles, precios, solicitudes, exportar, API anterior y fallas |

Pasan todas las suites del backend y las 27 comprobaciones del front.

**Cambios respecto a la propuesta**

- **Planes:** la tarjeta grande es la del plan de pago con más negocios.
- **Usuarios:** «Entraron esta semana» y «Sin negocio» llevan una barra con su parte: no se guarda su historia.
- **Categorías:** conserva editar y eliminar en cada fila.

**Publicación:** primero la migración 076, después el PR del backend y, cuando esté arriba, el del front. Sin variables. La gráfica de cada día
empieza el día en que se publique y sale con 3 días.

## Parte 3

Actividad, WhatsApp, Configuración y Base de datos, en el mismo estilo, y los filtros de todas las listas en una línea.

| Requisito | Resultado | Cómo se comprobó |
|---|---|---|
| RF-008 – De 280 a 2560 px | Cumple | Las cuatro páginas en 8 anchos, también a 1222 × 865, y en oscuro |
| RF-012 – Sólo cantidades por día | Cumple | `admin-days.test.ts` |
| RF-013 – El estado de la plataforma | Cumple | `check:admin-modules` |
| CE-002 – Nada se pierde | Cumple | 19 casos en local: pestañas, filtros, partes, chat en el celular, detalle técnico, API anterior y fallas |

Pasan todas las suites del backend y las 27 comprobaciones del front.

**Cambios respecto a la propuesta**

- **Base de datos:** lo técnico (tablas, consultas y archivos) queda en «Ver el detalle técnico», entero.
- **Configuración:** en el celular, las partes se eligen con un selector.
- **Actividad:** la parte 3 salió con la lista de antes y el dueño lo notó. La línea de tiempo aprobada se publicó aparte, sólo en el front:
  10 casos en local, 8 anchos y `check:admin-activity`. Las copias de seguridad no salen en ella: siguen en el Resumen.

**Publicación:** el PR del backend y, cuando esté arriba, el del front. Sin migración ni variables.
