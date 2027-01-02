# Especificación: primeros pasos, pago en la consulta, Inicio y Reportes

**Carpeta**: `specs/082-primeros-pasos-y-pago-en-consulta` (rama de trabajo: `dev`) · **Creada**: 2026-12-30

**Estado**: Aprobada por el dueño del producto (2026-12-30: «crea el plan y procede por favor»); publicada (2026-12-30, PR back #135, front #133)

**Repos**:
- **agenda-backend:** la migración 077, los primeros pasos, el pago en la consulta y los tiempos máximos hacia la base.
- **agenda-front:** Inicio, Reportes, la página de pago y /admin.

**Cambia**: los recordatorios del comprobante (spec 039) y el orden de Inicio y Reportes.

## Pedido

Del análisis del 2026-12-30, el dueño eligió la 2 (primeros pasos), la 4 (menos correos de pago), todo lo visual y el límite de espera con la
base. La verificación en dos pasos de la otra cuenta de super admin no se toca: esa cuenta nunca ha iniciado sesión.

**De dónde sale:** los dos negocios de diciembre no tienen ninguna cita y no volvieron a entrar; en diciembre salieron 74 recordatorios de pago
y llegaron 11 comprobantes.

## Escenarios *(obligatorio)*

### Historia 1 - Primeros pasos de un negocio nuevo (Prioridad: P1)

1. **Dado** un negocio sin citas, **cuando** el propietario o un administrador abre Inicio, **entonces** ve «Primeros pasos» con cuatro: poner el
   logo, poner precio a un servicio, compartir el enlace y agendar la primera cita. Cada uno se marca solo y lleva a donde se hace.
2. **Cuando** completa los cuatro o toca «Ocultar», **entonces** la lista desaparece para todo el negocio.
3. **Entonces** los negocios que ya tienen citas nunca la ven.
4. **Dado** un negocio activo que pasó los días elegidos sin ninguna cita, **entonces** al super admin le llega un solo aviso, en la campana y en
   el celular, y el negocio sale en «Por resolver» hasta que tenga una cita.
5. **Cuando** abre su ficha, **entonces** ve qué pasos le faltan y puede escribirle por WhatsApp, con el mensaje ya escrito. Lo envía él.
6. **Entonces** elige los días, o que no avise, en Configuración → Avisos. Al empezar, 3.

### Historia 2 - Pago en la consulta (Prioridad: P1)

1. **Dado** un negocio con «Pedir el comprobante de pago», **cuando** el paciente abre su enlace de pago antes de la cita, **entonces** puede
   tocar «Pagaré en la consulta». El email del recordatorio también lo ofrece.
2. **Entonces** no le llega ningún recordatorio más de esa cita, y el negocio ve «Paga en la consulta» en vez de «Sin comprobante».
3. **Entonces** puede cambiar de opinión, y si sube el comprobante la marca se quita sola.
4. **Entonces** abrir el enlace no marca nada: hace falta tocar el botón (los correos abren los enlaces para revisarlos).
5. **Entonces** el super admin lo puede apagar en un negocio que exija el pago antes. Al empezar, encendido.

### Historia 3 - Inicio con «Hoy» (Prioridad: P2)

1. **Entonces** lo primero es «Hoy»: la siguiente cita y, debajo, lo que pide atención: citas por cerrar, comprobantes por revisar, citas por
   confirmar, citas de hoy y mañana sin comprobante y lo que hay por cobrar. Sin nada, «Todo al día».
2. **Entonces** cada una lleva a donde se resuelve.

### Historia 4 - Reportes en pestañas (Prioridad: P2)

1. **Entonces** ve Resumen, Demanda, Pacientes y, con varias agendas, Equipo. La pestaña va en la dirección.
2. **Entonces** el periodo y el profesional valen para todas, y la hoja que se imprime sigue completa.

### Historia 5 - Compartir la página de reservas (Prioridad: P2)

1. **Entonces**, en Inicio y en Configuración, «Compartir por WhatsApp» abre WhatsApp con el enlace y un mensaje; se elige a quién.

### Historia 6 - La base lenta no deja la página colgada (Prioridad: P1)

1. **Dado** que la base no contesta, **entonces** la API responde «El servicio no está disponible» antes de que Lambda la corte.
2. **Entonces** la conexión que falló no se vuelve a usar.
3. **Entonces** revisar el archivo de un comprobante no ocupa una conexión con la cita bloqueada.

### Historia 7 - Las tarjetas del super admin entran con movimiento (Prioridad: P3)

Pedido el 2026-12-30: «me gusta la animación de las tarjetas de cuando se abre la página, ¿podemos implementarla en todas las tarjetas del panel
de super admin?».

1. **Entonces**, al abrir cualquier página de /admin, las tarjetas entran con un fundido, las cifras cuentan hasta su valor y las barras crecen,
   como en la analítica.
2. **Entonces** nada se mueve al buscar, filtrar u ordenar, ni con «reducir movimiento».

## Requisitos

- **RF-001:** «Pagaré en la consulta» y quitarlo, compartir el enlace por primera vez, ocultar la lista y los ajustes del super admin van a la
  actividad. Lo que el sistema marca solo, no.
- **RF-002:** en el aviso al super admin, sólo el nombre del negocio y los días.
- **RF-003:** el rol Profesional y Recepción no ven «Primeros pasos».
- **RF-004:** «Pagaré en la consulta» no confirma que va ni cambia el estado de la cita.
- **RF-005:** el front funciona con la API anterior: sin los datos nuevos, no muestra lo nuevo.

## Criterios de éxito

- **CE-001:** una cita marcada «Paga en la consulta» no recibe recordatorios.
- **CE-002:** un negocio sin citas genera un aviso, y sólo uno.
- **CE-003:** con la base parada, la respuesta llega en menos de 30 segundos.
- **CE-004:** Inicio, Reportes, la página de pago y /admin se ven bien de 280 a 2560 px, en claro y en oscuro.
