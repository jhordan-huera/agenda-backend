# Reporte: primeros pasos, pago en la consulta, Inicio y Reportes

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Fecha**: 2026-12-30 · **Estado**: Terminada y publicada (2026-12-30, PR back #135, front #133)

## Qué se entregó

- **Primeros pasos:** la lista en Inicio de un negocio nuevo, el aviso al super admin (una vez por negocio), «Negocios sin empezar» en «Por
  resolver», los pasos y «Escribirle por WhatsApp» en su ficha, y los días en Configuración → Avisos.
- **Pago en la consulta:** el botón en el enlace de pago y en el email, la marca «Paga en la consulta» en la agenda, el tablero y la cita, y su
  interruptor en /admin.
- **Inicio:** la tarjeta «Hoy» con la siguiente cita y lo que pide atención. «Por cobrar» pasó a ser una de sus filas; «Por confirmar» sale sólo
  si hay alguna y ahora dice cuántas son en total.
- **Reportes:** Resumen, Demanda, Pacientes y Equipo.
- **Compartir por WhatsApp:** en Inicio, en «Primeros pasos» y en Configuración.
- **Tiempos máximos hacia la base** en la API publicada, y el archivo del comprobante se revisa fuera de la transacción.
- **La animación de la analítica** en las tarjetas de todo /admin.

## Cómo se comprobó

| Requisito | Prueba |
|---|---|
| RF-001 | `first-steps.test.ts` y `payment-reminders.test.ts`: cada cambio con su entrada, y repetirlo no deja otra. |
| RF-002 | `first-steps.test.ts`: el texto exacto del aviso. |
| RF-003 | `first-steps.test.ts`: 403 para Recepción y el rol Profesional. |
| RF-004 | `payment-reminders.test.ts`: ni cambia el estado ni confirma que va. |
| RF-005 | `check:today`; sin los datos nuevos no sale nada. |
| CE-001 | `payment-reminders.test.ts`: con la marca, ninguno más; al quitarla, vuelven. |
| CE-002 | `first-steps.test.ts`: una sola vez, aunque la campana ya lo haya borrado. |
| CE-003 | `pool-errors.test.ts`: la consulta se corta, la conexión se cierra y no queda nada guardado. En producción, 8 s + 15 s. |
| CE-004 | Recorrido de 280 a 2560 px y a 1222 × 865, en claro y en oscuro. |

La animación se midió en la página: las tarjetas entran, las barras llegan a su tamaño, las cifras cuentan, y al buscar no se mueve nada.

## Cambios respecto al plan

- Los primeros pasos son un módulo (`src/modules/first-steps`), como pide el principio VIII.
- Que el aviso salga una sola vez se guarda en el negocio (`stalled_notified_at`), no en la campana, que se vacía a los 30 días.
- Se corrigió la página de pago, que en el celular se salía de la pantalla por el nombre largo del negocio.

## Cómo publicarla

1. La migración `077_primeros_pasos_y_pago_en_consulta.sql`, antes de publicar.
2. El backend y, cuando esté arriba, el front.

Al publicarla, los negocios nuevos que ya llevan 3 días sin citas generan su aviso en la primera pasada del cron.
