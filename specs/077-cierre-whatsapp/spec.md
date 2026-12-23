# Especificación: el cierre del día por WhatsApp

**Carpeta**: `specs/077-cierre-whatsapp` (rama de trabajo: `dev`) · **Creada**: 2026-12-23

**Estado**: Aprobada por el dueño del producto (2026-12-23); publicación autorizada el 2026-12-23

**Repos**:
- **agenda-backend:** el envío, las respuestas y el cambio en la agenda. Migración 071.
- **agenda-front:** el chat de /admin → WhatsApp muestra los botones.
- **La beta:** no lo lleva.

**Depende de**: el WhatsApp del equipo (specs 071 y 074), publicado, y «completada es pagada» (spec 065).

## Pedido

El dueño del producto, el 2026-12-23:

> quiero que al final cuando cierre el consultorio osea la ultima hora se le envie las citas con un boton de asistio o no
> asistio y con ese se le confirme inmediato en la agenda para no esperar que el profecional ingrese al portal

Se le probó en su celular, con citas inventadas:

1. **Un enlace a una página con los botones.** No: «pero quiero que se envie eso a whatsap osea con botones dentrro de whatsap
   no que me dirija a la pagina».
2. **Una encuesta de WhatsApp.** No: «me aprece como encuensta y no quiero asi».
3. **Botones dentro del chat, uno debajo del otro.** Los tocó y la respuesta llegó en segundos. Aprobó el plan con tres
   botones: «si asi me gusta esta bien».

**Cómo es hoy:** las citas pasadas sin marcar esperan en «Por cerrar» hasta que alguien entra al panel.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Marcar las citas del día sin entrar al panel (Prioridad: P1)

**Prueba independiente:** con dos citas de hoy sin marcar, al pasar la hora de cierre llegan al celular del profesional; al
tocar un botón, la cita cambia en la agenda y le contesta cómo quedó.

1. **Dado** un profesional de un negocio con los avisos por WhatsApp encendidos y citas de hoy sin marcar, **cuando** llega
   su hora de cierre, **entonces** le llega un mensaje de entrada («Tienes 3 citas de hoy sin marcar») y uno por cita, en
   orden, con la hora, el paciente a medias y el servicio.
2. **Entonces** cada cita lleva los botones «✅ Asistió», «💵 Asistió, no pagó» y «❌ No asistió». Una sin precio o ya pagada
   lleva sólo el primero y el último.
3. **Cuando** toca «Asistió», **entonces** la cita queda completada y pagada, como en el panel.
4. **Cuando** toca «Asistió, no pagó», **entonces** queda completada, con el pago pendiente.
5. **Cuando** toca «No asistió», **entonces** queda en «No asistió».
6. **Entonces** el chip le contesta cómo quedó. Con la última, «Listo, cerraste tu día 👏».
7. **Dado** un día sin citas por marcar, **entonces** no le llega nada.

### Historia 2 - Si los botones no se ven (Prioridad: P1)

WhatsApp no ofrece estos botones a un chip vinculado como dispositivo: pueden dejar de verse sin aviso.

1. **Dado** un mensaje del cierre, **cuando** responde «sí», «no pagó» o «no» citándolo, **entonces** vale como el botón.
2. **Cuando** lo escribe sin citar y le queda una sola cita, **entonces** vale por esa.
3. **Cuando** lo escribe sin citar y le quedan varias, **entonces** se le pide que responda al mensaje de la cita, y no cambia
   nada.

### Historia 3 - Verlo en el panel (Prioridad: P2)

1. **Dado** el chat de /admin → WhatsApp, **entonces** los mensajes del cierre salen con sus botones, sólo para ver, y lo que
   tocó o escribió el profesional.

### Casos límite

- **La última cita termina después del horario:** el cierre sale al terminar esa cita.
- **Un día sin horario pero con citas:** sale al terminar la última.
- **El cron se atrasa:** sale hasta 3 horas después del cierre; más tarde, ya no.
- **Más de 10 citas sin marcar:** van las primeras 10 y el mensaje de entrada dice que las demás están en el panel.
- **Se marcó, se movió o se canceló antes de salir:** su mensaje no sale.
- **Tocó «No asistió» por error:** «Asistió» lo corrige. Una completada queda fija (spec 020) y se corrige en el panel.
- **Un botón de hace más de 7 días:** no cambia nada y manda al panel.
- **Alguien reenvía el mensaje:** sólo cuenta lo que llega del número de esa agenda.
- **La agenda no tiene usuario:** llega al teléfono del negocio, y la actividad dice «WhatsApp del negocio».
- **Pidió BAJA:** no le llega.

## Requisitos *(obligatorio)*

- **RF-001**: Sale una vez al día por agenda, a la hora de cierre del profesional o al terminar su última cita, lo que sea más
  tarde, en la hora del negocio. En la pasada siguiente del cron: hasta 10 minutos después.
- **RF-002**: Sólo las citas de ese día, pendientes o confirmadas.
- **RF-003**: Sólo en los negocios con los avisos por WhatsApp encendidos.
- **RF-004**: Los botones van dentro del chat: ni una página ni una encuesta.
- **RF-005**: Lo que se toca cambia la cita como en el panel, con los mismos permisos, y al paciente no se le escribe.
- **RF-006**: Cada cambio va a la actividad con quien lo hizo y «(por WhatsApp)».
- **RF-007**: Sólo vale lo que llega del número al que se envió esa agenda.
- **RF-008**: El chip se queda conectado mientras haya respuestas por llegar, hasta 2 horas después del envío. Después, las
  respuestas se leen en la pasada siguiente.
- **RF-009**: El paciente va a medias, y el registro del cron, sólo con cifras.

### Entidades clave

- **Mensaje** (`whatsapp_team_messages`): suma el tipo `closing`; en `data`, el día, los botones, el id de WhatsApp y la
  respuesta.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Con el chip conectado, la cita cambia en menos de 10 segundos desde que se toca el botón.
- **CE-002**: Ninguna cita cambia por un mensaje de otro número.
- **CE-003**: A quien ya marcó todo no le llega ningún mensaje.

## Supuestos

- Los botones no son oficiales y WhatsApp puede quitarlos: por eso existe la historia 2.
- El dueño acepta que el chip se pueda bloquear (spec 071). El cierre suma como mucho 11 mensajes por agenda al día.
