# Especificación: Completada es pagada

**Carpeta**: `specs/065-completada-es-pagada` (rama de trabajo: `dev`) · **Creada**: 2026-12-14

**Estado**: Publicada (2026-12-14, PR back #97 y front #82)

**Repos**:
- **agenda-backend:**
  - completar una cita la marca como pagada, desde cualquier lugar;
  - se guarda de dónde vino el pago, para deshacerlo si la cita deja de estar completada;
  - las completadas de antes sin pagar pasan a pagadas de una vez (migración 066), con su entrada en la actividad;
  - las pruebas, esta spec y la constitución.
- **agenda-front:**
  - los textos que dicen que la cita queda pagada: al completarla, en el tablero y en «Cerrar todas»;
  - nada en lo que ve el paciente: con un pago puesto al completar, la página de pago y «Tu cita» siguen como hoy.
- **La beta:** no lo lleva por ahora.

**Depende de**:
- el pago por transferencia y el comprobante (specs 039 y 056);
- el tablero de las citas (spec 034);
- «Por cobrar» (spec 046);
- «Cerrar todas» las citas por cerrar.

Todas están publicadas.

## Pedido

El dueño del producto pidió, el 2026-12-14: «cuando una cita cambia de estado completa me puedes dar poniendo como si
se haya pagado?». Ante las preguntas, eligió:
- **Alcance:** «Todos los negocios, siempre». No hay interruptor.
- **Las citas de antes:** «Marcar también las de antes».

**Cómo es hoy:**
- el estado de la cita y la marca de pagada van por separado. Una cita Completada queda sin pagar hasta que alguien
  toca «Marcar como pagada», arrastra la tarjeta a «Pagadas» en el tablero o usa «Marcar todas como pagadas» en la
  ficha del paciente;
- las completadas sin pagar salen en «Por cobrar» (ficha del paciente, lista de pacientes e Inicio), en la columna
  «Atendidas» del tablero y en «Por cobrar» de Reportes;
- quien cobra en la misma sesión (efectivo, tarjeta, transferencia en el momento) tiene que marcar cada cita dos
  veces: completada y pagada. Si no lo hace, «Por cobrar» muestra como deuda lo que ya cobró.

**Para qué sirve:**
- un solo paso al cerrar la sesión: completarla basta;
- «Por cobrar» y «Atendidas» dejan de llenarse con citas ya cobradas;
- quien de verdad no cobró lo indica con «Quitar el pago», que sigue igual que hoy.

**Lo que cambia de una decisión anterior:** la spec 046 (constitución 1.45.0) pensaba en marcar el pago a mano. Con
esta spec, «Por cobrar» sólo lleva las completadas a las que alguien les quitó el pago.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Completar una cita la deja pagada (Prioridad: P1)

**Por qué esta prioridad:** es lo que pidió el dueño.

**Prueba independiente:** se completa una cita Confirmada con precio desde su ficha. La ficha la muestra Completada y
pagada, no sale en «Por cobrar» del paciente y la actividad registra las dos cosas.

**Escenarios de aceptación:**

1. **Dado** una cita Pendiente o Confirmada, **cuando** alguien del equipo la marca Completada desde su ficha,
   **entonces** la cita queda Completada y pagada, y el aviso de la pantalla lo dice («Cita completada y pagada»).
2. **Dado** el tablero, **cuando** se arrastra una cita de «Confirmadas» a «Atendidas», **entonces** la cita queda
   Completada y pagada y aparece en «Pagadas». La confirmación del tablero lo dice antes de moverla.
3. **Dado** varias citas por cerrar, **cuando** se usa «Cerrar todas» como completadas, **entonces** todas quedan
   pagadas, y el diálogo lo dice antes de cerrarlas.
4. **Dado** que se registra una cita que ya pasó directamente como Completada, **entonces** también queda pagada.
5. **Dado** una cita Completada y pagada al completarla, **cuando** alguien toca «Quitar el pago» o la arrastra de
   «Pagadas» a «Atendidas», **entonces** vuelve a estar sin pagar, sale en «Por cobrar» y en «Atendidas», como hoy.
6. **Dado** esa cita sin pagar, **cuando** se edita (otra nota, otra hora) sin cambiar su estado, **entonces** sigue
   sin pagar: sólo el paso a Completada pone el pago.
7. **Dado** cualquier cita completada así, **entonces** la actividad muestra el cambio de estado y una entrada
   «Marcó como pagada la cita de … al completarla», con quién lo hizo.

---

### Historia 2 - Si la cita deja de estar completada, el pago puesto al completarla se quita (Prioridad: P1)

**Por qué esta prioridad:** sin esto, corregir un error («No asistió» en lugar de «Completada») dejaría una cita
pagada que nadie pagó, y las cifras de lo cobrado mentirían.

**Prueba independiente:** se completa una cita (queda pagada) y luego se corrige a «No asistió». La cita queda sin
pagar. Con otra cita que ya estaba pagada a mano antes de completarla, la corrección no le quita el pago.

**Escenarios de aceptación:**

1. **Dado** una cita que quedó pagada al completarla, **cuando** se corrige su estado a cualquier otro (Pendiente,
   Confirmada, Cancelada o No asistió), **entonces** se quita el pago, y la actividad lo dice («… al cambiar su
   estado»).
2. **Dado** una cita que alguien marcó como pagada a mano (antes o después de completarla), **cuando** se corrige su
   estado, **entonces** el pago se conserva, como hoy.
3. **Dado** una cita que quedó pagada al completarla y a la que después se le subió el comprobante, **cuando** se
   corrige su estado, **entonces** se quita el pago igual: el comprobante queda guardado en la cita, como hoy.

---

### Historia 3 - Las completadas de antes quedan pagadas (Prioridad: P2)

**Por qué esta prioridad:** el dueño lo pidió, pero la regla nueva funciona sin esto.

**Prueba independiente:** antes de publicar hay completadas sin pagar en varios negocios. Después de publicar, todas
están pagadas, «Por cobrar» está vacío en esos negocios y la actividad de cada negocio tiene una entrada con la cifra.

**Escenarios de aceptación:**

1. **Dado** las citas Completadas sin pagar de todos los negocios, de cualquier fecha, **cuando** se publica esta
   spec, **entonces** todas quedan pagadas con la fecha de la cita, no con la del día en que se publica.
2. **Dado** cada negocio con citas marcadas así, **entonces** su actividad tiene una sola entrada del sistema:
   «Marcó como pagadas N citas completadas de antes (Agenda360, cambio del 2026-12-…)». Los negocios sin ninguna no
   tienen entrada.
3. **Dado** que hay que deshacerlo, **entonces** se sabe exactamente qué citas se marcaron así y se pueden dejar sin
   pagar de una vez, sin tocar las que se pagaron a mano.
4. **Dado** las cifras de meses pasados de la analítica del super admin, **entonces** reflejan lo marcado a más tardar
   al día siguiente de publicar.

---

### Historia 4 - Lo que ve el paciente (Prioridad: P2)

**Por qué esta prioridad:** marcar pagada una cita cambia la página de pago y «Tu cita» del paciente. Si nada cambia,
un paciente que paga por transferencia después de la sesión leería «Pago confirmado. El negocio ya confirmó tu
pago» sin haber pagado, y ya no vería las cuentas.

**Prueba independiente:** se completa una cita con precio de una agenda con cuentas. El paciente abre su página de
pago y «Tu cita» y ve lo que dice la respuesta a la pregunta de abajo.

**Escenarios de aceptación:**

1. **Dado** una cita pagada al completarla (o de las completadas de antes), **cuando** el paciente abre la página de
   pago o «Tu cita», **entonces** ve lo mismo que hoy en una cita sin pagar: las cuentas y el botón para subir el
   comprobante (decisión del dueño, 2026-12-14: «si la opcion A»).
2. **Dado** esa cita, **cuando** el paciente sube el comprobante, **entonces** se guarda y le llega el aviso al negocio
   como hoy, y la cita sigue pagada.
3. **Dado** una cita que alguien marcó como pagada a mano, **entonces** el paciente ve «Pago confirmado», como hoy.

---

### Casos límite

- **Precio 0 o sin precio:** también queda pagada al completarla. Así no se queda en «Atendidas» para siempre. Sigue
  sin salir en «Por cobrar», como hoy.
- **Cita con varios pacientes (specs 004 y 005):** el pago es de la cita, como hoy; queda pagada entera.
- **Cita ya pagada antes de completarla** (pagó por adelantado y el negocio lo marcó): al completarla se conserva su
  pago y su fecha; no se registra un segundo pago en la actividad.
- **Tarjeta de fidelización (spec 052):** al canjear un premio sobre una cita, hoy el precio sólo se ajusta si la cita
  no está pagada. Una cita pagada sólo por completarla se trata como sin pagar para esto: el premio sigue
  ajustando el precio, como hoy en una completada.
- **Los recordatorios del comprobante (spec 039)** sólo van a citas futuras Pendientes o Confirmadas: no cambian.
- **El correo «Gracias por tu visita»** no lleva datos de pago: no cambia.
- **«Por cobrar» y la columna «Atendidas»** siguen donde están. Sólo muestran las completadas a las que alguien les
  quitó el pago.
- **El rol Profesional** completa citas de su agenda y, con esto, también las deja pagadas. Hoy ya puede marcar el
  pago de su agenda, así que no gana permisos nuevos.
- **Completar de nuevo** una cita que pasó de Completada a otro estado y volvió: queda pagada otra vez, porque es otro
  paso a Completada.

## Requisitos *(obligatorio)*

### Requisitos funcionales

- **RF-001**: Toda cita que pasa a Completada, desde cualquier lugar del panel (ficha, tablero, «Corregir estado»,
  «Cerrar todas», al crearla o al editarla), DEBE quedar pagada si no lo estaba, en todos los negocios, sin
  interruptor.
- **RF-002**: Sólo el paso a Completada DEBE poner el pago. Guardar una cita que ya estaba Completada no lo hace.
- **RF-003**: Cada cita pagada DEBE guardar de dónde vino el pago: a mano, al completarla o de las completadas de
  antes.
- **RF-004**: Si una cita pagada al completarla (o de las de antes) deja de estar Completada, se DEBE quitar el pago.
  Un pago puesto a mano NO se quita al cambiar el estado.
- **RF-005**: «Quitar el pago» y el arrastre de «Pagadas» a «Atendidas» DEBEN seguir igual que hoy.
- **RF-006**: Cada pago puesto o quitado por esta regla DEBE quedar en la actividad, con quién cambió el estado y el
  motivo («al completarla», «al cambiar su estado»).
- **RF-007**: Los textos del panel que completan citas DEBEN decir que la cita queda pagada: el aviso al completar,
  la confirmación del tablero hacia «Atendidas» y el diálogo de «Cerrar todas».
- **RF-008**: Al publicar, todas las citas Completadas sin pagar de todos los negocios DEBEN quedar pagadas con la
  fecha de la cita, marcadas como «de las completadas de antes», con una entrada por negocio en la actividad.
- **RF-009**: Lo hecho por el RF-008 DEBE poder deshacerse de una vez sin tocar los pagos puestos a mano.
- **RF-010**: Las cifras de lo cobrado (Reportes, «Por cobrar», Inicio y la analítica del super admin, también la
  de meses pasados) DEBEN contar las citas pagadas por esta regla como cobradas.
- **RF-011**: Para el paciente, una cita pagada sólo por completarla (o de las de antes) DEBE seguir como sin pagar:
  la página de pago y «Tu cita» muestran las cuentas y dejan subir el comprobante. «Pago confirmado» sólo sale con un
  pago puesto a mano.
- **RF-012**: Canjear un premio de fidelización sobre una cita pagada sólo por completarla DEBE ajustar el precio como
  si no estuviera pagada.
- **RF-013**: La constitución DEBE decir la regla nueva en lugar de la de la spec 046.

### Entidades clave

- **Cita:** su estado y su marca de pagada siguen separados. Se añade de dónde vino el pago: a mano, al completarla o
  de las completadas de antes.
- **Entrada de la actividad:** una por cita al completarla o al quitarse el pago por cambio de estado; una por negocio
  para las de antes.

## Criterios de éxito *(obligatorio)*

### Resultados medibles

- **CE-001**: Completar una cita y dejarla pagada toma un solo paso, desde todos los lugares del panel donde se completa.
- **CE-002**: Después de publicar, «Por cobrar» está vacío en todos los negocios hasta que alguien quita un pago.
- **CE-003**: Ninguna cita queda pagada por esta regla sin estar Completada: corregir el estado lo deshace en el 100%
  de los casos probados.
- **CE-004**: Ningún pago puesto a mano se pierde por esta spec, ni al publicar ni al corregir estados.
- **CE-005**: Cada pago puesto o quitado por esta regla tiene su entrada en la actividad.
- **CE-006**: Lo marcado al publicar se puede deshacer de una vez y quedan las mismas citas sin pagar que antes.

## Supuestos

- «Todos los negocios, siempre» incluye las agendas que no reciben transferencias y las citas sin precio.
- La fecha del pago de las citas de antes es la de la cita. La de las nuevas es el momento en que se completan.
- «Por cobrar», la columna «Atendidas» y su texto se quedan como están. Si el dueño prefiere esconderlos, irá en otra
  spec.
- El aviso «Por cobrar» del día de publicación (`PENDING_PAYMENTS_SINCE`) no cambia.
- No se envía nada nuevo al paciente: ni correo ni WhatsApp por el pago puesto al completar.
- El número 064 queda reservado para el modal del bot en el super admin; por eso esta es la 065.
