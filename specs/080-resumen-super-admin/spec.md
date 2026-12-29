# Especificación: el Resumen del super admin, como centro de control

**Carpeta**: `specs/080-resumen-super-admin` (rama de trabajo: `dev`) · **Creada**: 2026-12-29

**Estado**: Aprobada por el dueño del producto (2026-12-29); publicada el 2026-12-29 (PR back #131, front #127 y #128)

**Repos**:
- **agenda-front:** la pantalla nueva de `/admin`.
- **agenda-backend:** las cifras de los cobros en `GET /admin/stats`. Sin migración.
- **La beta:** no lo lleva.

**Depende de**: el Resumen (spec 006), sus detalles (042), los cobros (029, 068 y 069) y la lista del día (079).

## Pedido

El dueño, el 2026-12-29: «mejoremos el dashboard de super admin para que se vea mejor, más presentable, profesional y adecuado, con
gráficas». Hoy mide casi tres pantallas en el computador y cinco en el celular, no muestra dinero y lo pendiente no resalta.

Vio dos propuestas y eligió la **A, «Centro de control»**, con la **tarjeta grande de color de la B** para el día a día: «me gusta la A
pero con como se maneja B en esta parte».

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Saber qué resolver al entrar (Prioridad: P1)

1. **Dado** comprobantes, atrasos, solicitudes de plan o descuentos sin aplicar, **entonces** «Por resolver» sale arriba con cuántos hay,
   de quién es el más antiguo y un enlace a donde se resuelve.
2. **Dado** un problema del sistema (en rojo), **entonces** también sale ahí.
3. **Dado** que no hay nada, **entonces** dice «Todo al día» en una línea.

### Historia 2 - Ver cómo va el mes (Prioridad: P1)

1. **Entonces** ve lo cobrado, los negocios activos, las reservas online y los pacientes nuevos, cada uno con su cambio y su mini gráfica.
2. **Entonces** la tarjeta grande muestra las citas del mes frente al mes pasado; puede cambiar a reservas o pacientes.
3. **Cuando** toca una cifra, **entonces** ve de qué negocios es, como hasta ahora.
4. **Entonces** ve lo cobrado en los últimos seis meses y el próximo cobro.

### Historia 3 - Saber a quién ofrecerle (Prioridad: P2)

1. **Entonces** ve las citas por negocio, los negocios por plan y las oportunidades, con lo que conviene hacer con cada una.
2. **Entonces** ve cuántos prospectos le toca escribir hoy y abre la lista.

### Casos límite

- **La API anterior** (en la ventana de publicación): lo que no trae no se muestra; el resto funciona.
- **Sin cobros todavía:** la gráfica dice que aparecerán ahí.
- **La hoja de los prospectos tarda o falla:** el Resumen no espera por ella; el enlace sale igual, sin el número.
- **Nombres largos:** se cortan con puntos suspensivos, sin salirse.

## Requisitos *(obligatorio)*

- **RF-001:** «Cobrado» se cuenta como en Cobros: por el día en que se confirmó el pago, en la zona del negocio.
- **RF-002:** el cambio de lo cobrado compara los mismos días del mes pasado, como las demás cifras.
- **RF-003:** «Por resolver» cuenta lo mismo que los números del menú.
- **RF-004:** la salud del sistema va en una sola tarjeta, con sus seis estados; cada uno con ícono y texto, no sólo color.
- **RF-005:** el gráfico de emails de 14 días sale del Resumen; queda en pequeño dentro de «Emails de hoy». Los emails siguen en Actividad.
- **RF-006:** los colores salen de la paleta del panel, en claro y en oscuro.
- **RF-007:** en el celular todo va en tarjetas y nada se sale, de 320 a 1440 px.
- **RF-008:** sólo cifras y nombres de negocios: ningún dato de pacientes.

## Criterios de éxito *(obligatorio)*

- **CE-001:** en el computador (1440 px), la página baja de 2.700 px a menos de 1.400 px de alto.
- **CE-002:** en el celular (390 px), de 4.200 px a menos de 3.000 px.
- **CE-003:** lo pendiente y lo cobrado se ven sin deslizar en el computador.
