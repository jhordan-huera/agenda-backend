# Especificación: avisos por WhatsApp a los profesionales (sin Meta y sin servidor)

**Carpeta**: `specs/071-whatsapp-profesionales` (rama de trabajo: `dev`) · **Creada**: 2026-12-22

**Estado**: Publicada (2026-12-23, PR backend #110 y front #104)

**Repos**:
- **agenda-backend:** el envío, la cola, la vinculación y una migración.
- **agenda-front:** la tarjeta «WhatsApp» del super admin y el interruptor por negocio.
- **La beta:** no aplica.

**Depende de**:
- **El prototipo del 2026-12-22** (`~/Documentos/Proyectos/prototipo-whatsapp`). Ahí se comprobó con el chip aparte:
  vincular con un código de 8 letras, conectar en 1,4 s, enviar en ~1 s, recibir lo que llegó mientras estaba
  desconectado, sesión de 186 KB y la cita como «Evento» nativo.
- **Los avisos de Telegram (spec 062)**, que sirven de modelo: los mismos tipos de aviso y los mismos textos.
- **Lo de la spec 060** (los recordatorios a pacientes por WhatsApp), que queda igual y apagado: esta función tiene su
  propia cola.

## Pedido

El dueño del producto, el 2026-12-22, tras ver el prototipo:

> si ya vemos que funcione por que no hacemos las pruebas primero con los recordatorios hacia los profesionales
> ayudame con eso enviando ya a produccion

Sus decisiones del mismo día:

| Decisión | Respuesta |
|---|---|
| Qué avisos | La agenda del día, las reservas y los cambios, y un recordatorio antes de cada cita |
| A qué número | «todos los negocios tienen su número o el profesional tiene un número; a ese número se le envía todo» |
| Qué negocios | Solo los que habilite el super admin, con el interruptor apagado por defecto |
| Cómo se vincula el chip | Desde el panel del super admin, con un botón «Vincular WhatsApp» |
| Qué no usar | Ni la API de Meta ni pagos («no quiero pagar ni tampoco algo con la api de meta»). Sin servidor aparte, con Vercel y Lambda |

**Cómo funciona, sin servidor:** el chip queda vinculado como un «dispositivo» más, igual que WhatsApp Web. Cada
pasada del cron, que ya corre cada 10 minutos, carga la sesión guardada y cifrada en la base. Luego se conecta, lee
lo que llegó (p. ej. «BAJA»), envía los avisos en cola y se desconecta. No hay nada encendido entre pasadas.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Vincular el chip desde el panel (Prioridad: P1)

**Prueba independiente:** desde /admin, en «WhatsApp» → «Vincular», aparece un código. Al escribirlo en el celular
del chip, la tarjeta pasa a «Vinculado: +593 99 406 •••• 30».

1. **Dado** el chip sin vincular, **cuando** el super admin pulsa «Vincular» y escribe el número del chip,
   **entonces** en la pasada siguiente del cron (10 minutos como mucho, o al momento si lanza a mano «Recordatorios y
   correos» en GitHub) aparece el código de 8 letras, con los pasos del celular: Dispositivos vinculados → Vincular
   un dispositivo → «Vincular con el número de teléfono». Mientras tanto la tarjeta dice «Esperando el código…».
2. **Dado** el código escrito en el celular, **entonces** en unos 30 s la tarjeta dice «Vinculado» con el número
   enmascarado, y lo anota la actividad.
3. **Dado** que el código no se escribe a tiempo (unos 3 minutos), **entonces** la tarjeta dice «El código venció» y
   se puede pedir otro.
4. **Dado** el chip vinculado, **entonces** existe «Desvincular», que pide confirmar. Desvincular borra la sesión
   guardada y cierra el dispositivo en WhatsApp.
5. **Dado** que WhatsApp desvincula el chip por su cuenta, **entonces** la pasada lo detecta y la tarjeta dice «Se
   desvinculó». El super admin recibe un aviso por ntfy y los avisos quedan en espera, sin perderse.

### Historia 2 - El profesional recibe todo por WhatsApp (Prioridad: P1)

**Prueba independiente:** en un negocio habilitado, una reserva nueva hace que al número del profesional le llegue el
aviso en la pasada siguiente, a los 10 minutos como mucho.

1. **Dado** un negocio habilitado, **entonces** cada agenda recibe en **su número**:
   - el celular del usuario dueño de la agenda;
   - si no tiene usuario o el usuario no puso celular, **el teléfono del negocio**.
2. **Dado** un negocio habilitado, **entonces** llegan:
   - **La agenda del día:** un mensaje por la mañana, en la misma ventana que el email (6:00 a 11:00 del negocio),
     con las citas de hoy. Si ese día no tiene citas, no se envía.
   - **Las reservas y los cambios:** los mismos avisos que Telegram (reserva nueva, cita nueva desde el panel, serie
     nueva, cita movida, cancelada, comprobante recibido, el paciente confirmó…), con el mismo texto.
   - **Un recordatorio 1 hora antes de cada cita** («En 1 hora: Ana P. · Consulta · 15:00»). Si la cita se creó con
     menos de 1 hora de margen, no se envía.
3. **Dado** que salen en la pasada del cron, **entonces** llegan con 10 minutos de retraso como mucho.
4. **Dado** un aviso de una cita que ya no vale cuando sale su pasada (la cita se canceló o se movió), **entonces**
   no sale, igual que en Telegram.
5. **Dado** que el negocio deja de estar habilitado, **entonces** lo que esté en cola no sale.

### Historia 3 - Dejar de recibirlos (Prioridad: P2)

1. **Dado** un número que responde **BAJA** al chip, **entonces** a partir de la pasada siguiente no recibe ningún
   aviso, y se le confirma una sola vez: «Listo, ya no recibirás avisos de Agenda360 por WhatsApp. Para volver,
   responde ALTA».
2. **Dado** que ese número responde **ALTA**, **entonces** vuelve a recibirlos y se le confirma.
3. **Dado** cualquier otro mensaje al chip, **entonces** se responde una vez al día por número: «Este número solo
   envía avisos de Agenda360. Para no recibirlos, responde BAJA».

### Historia 4 - Habilitar el negocio (Prioridad: P1)

1. **Dado** la ficha de un negocio en el super admin, **entonces** tiene el interruptor «Avisos por WhatsApp al
   equipo», apagado por defecto.
2. **Dado** el interruptor, **entonces** encenderlo o apagarlo va a la actividad.

### Casos límite

- **Un número mal escrito o sin WhatsApp:** ese aviso queda «no salió (sin WhatsApp)» y los demás siguen.
- **Dos agendas con el mismo número** (el teléfono del negocio): cada aviso dice de qué agenda es, y la agenda del día
  sale una por agenda.
- **Tope de mensajes:** máximo 200 por pasada y 1.000 al día para toda la plataforma, con 2 a 4 s entre mensajes para
  parecer una persona. Lo que no cabe sale en la pasada siguiente.
- **Una pasada que tarda demasiado:** el cron reserva como máximo 3 minutos a WhatsApp.
- **Vincular mientras corre una pasada:** una sola cosa usa la sesión a la vez (cerrojo en la base); la otra espera o
  sale.

## Requisitos *(obligatorio)*

- **RF-001**: La sesión de WhatsApp se guarda **cifrada** en la base, con una clave que solo tienen el cron y la
  vinculación (`WHATSAPP_SESSION_KEY`), nunca en claro ni en los registros.
- **RF-002**: «Vincular» en el super admin pide la vinculación y la hace la pasada siguiente del cron en GitHub
  Actions, porque Lambda corta las peticiones largas y así no hace falta otro token. El panel consulta el estado cada
  5 s mientras espera y muestra el código o el resultado.
- **RF-003**: Cada pasada del cron hace, en este orden: tomar el cerrojo, cargar la sesión, conectar, leer lo
  recibido, enviar la cola con su tope, guardar la sesión, desconectar y soltar el cerrojo.
- **RF-004**: Los avisos a profesionales usan una cola propia (`whatsapp_team_messages`), con la agenda de destino;
  la de los pacientes (spec 060) no cambia.
- **RF-005**: Los avisos de reservas y cambios se ponen en cola en los mismos puntos que los de Telegram, con un solo
  aviso común para el equipo que reparte a Telegram y a WhatsApp.
- **RF-006**: «BAJA» y «ALTA» guardan la preferencia por número.
- **RF-007**: Todo lo que cambia datos (vincular, desvincular, interruptor y bajas) va a la actividad.
- **RF-008**: Los registros nunca muestran números completos, códigos ni contenido de la sesión.

## Criterios de éxito *(obligatorio)*

- **CE-001**: El super admin vincula el chip desde el panel, sin terminal, en una pasada del cron.
- **CE-002**: En su propio negocio habilitado, una reserva nueva llega al WhatsApp del profesional en 10 minutos como
  mucho.
- **CE-003**: La agenda del día y el recordatorio de 1 hora llegan solos, sin repetirse.
- **CE-004**: «BAJA» corta los avisos en la pasada siguiente.
- **CE-005**: Con el chip desvinculado, nada se pierde y el super admin se entera por ntfy.

## Fuera de alcance

- **Los avisos a pacientes por WhatsApp.** La spec 060 sigue apagada; se verá cuando esto ande bien.
- **El «Evento» nativo de WhatsApp.** Funciona en el prototipo, pero para empezar va solo texto.
- **La API de Meta, Evolution y cualquier servidor encendido.**

## Riesgos que el dueño acepta

- **El chip puede ser bloqueado por WhatsApp.** No es la vía oficial, por eso es un número aparte. Si pasa, se vincula
  otro chip.
- **No se ha probado** que la sesión aguante días, ni conectarse desde las redes de GitHub. Se verá con su propio
  negocio antes de abrirlo a otros.

## Ampliación (2026-12-23): avisar si WhatsApp bloquea el número

Pedido del dueño, con el chip ya funcionando: «avisame si el numero de whatsapp se bloquea». Hasta aquí un bloqueo contaba
como «sin conexión» y no se avisaba, y un mensaje rechazado por WhatsApp quedaba como enviado.

- **RF-009**: Si WhatsApp no deja entrar a la cuenta (códigos 402, 403 y 406), ntfy urgente, actividad y el panel lo dicen.
  La sesión se conserva y se vuelve a probar cada hora.
- **RF-010**: Si rechaza un mensaje, no queda como enviado. Si es por una restricción del número (463), no se reintenta y se
  avisa.
- **RF-011**: Más de 2 horas sin poder conectar también se avisa: puede ser un bloqueo sin explicación.
- **RF-012**: Cada problema se avisa una vez, y cuando se arregla. Ningún aviso lleva números ni nombres.
