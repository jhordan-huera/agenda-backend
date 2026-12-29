# Reporte: los módulos del super admin, parte 1

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Parte 1 en `dev`, sin publicar · **Fecha**: 2026-12-29 · **Repos**: los dos · **Migración**: ninguna

## Resumen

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
