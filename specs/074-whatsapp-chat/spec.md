# Especificación: los mensajes del WhatsApp del equipo, como un chat

**Carpeta**: `specs/074-whatsapp-chat` (rama de trabajo: `dev`) · **Creada**: 2026-12-23

**Estado**: Publicada (2026-12-23, PR backend #111 y front #105). Los colores de WhatsApp, también (front #106); a los desconocidos ya no se les contesta (backend #116)

**Repos**:
- **agenda-backend:** guarda el texto de lo enviado y las respuestas de los profesionales, y dos rutas para leerlos.
  Migración 069.
- **agenda-front:** la página «WhatsApp» del super admin.
- **La beta:** no lo lleva.

**Depende de**: el WhatsApp del equipo (spec 071), publicado. No cambia qué avisos salen, a quién ni cuándo.

## Pedido

El dueño del producto, el 2026-12-23, con el chip ya vinculado:

> y hay como poner una pantalla como para ver que es lo que se les envia a los profecionales por whatsap ??

Se le propuso una lista en «Actividad». La pidió como un chat:

> peor quiero que tenga una vista como si fuera de whatsapp web o algo como de celular ver como especie de chat

Se le mostró un dibujo con la lista de profesionales a la izquierda y la conversación a la derecha, sólo para ver y
guardando las respuestas de los profesionales. Respondió «eso asi».

**Cómo es hoy:** la tarjeta de Configuración sólo cuenta los enviados. El texto se arma al enviar y no se guarda, y lo que
responde un profesional se lee y se descarta.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Ver lo que se le envió a cada profesional (Prioridad: P1)

**Prueba independiente:** después de una pasada con avisos, /admin → WhatsApp muestra al profesional en la lista y, al
tocarlo, los mensajes con el mismo texto que le llegó.

1. **Dado** un profesional con mensajes, **entonces** la lista muestra su nombre, su negocio, su último mensaje y la
   hora, el más reciente primero. Los de negocios encendidos sin mensajes salen al final.
2. **Cuando** lo toca, **entonces** ve la conversación separada por días («Hoy», «Ayer», la fecha), del más viejo al
   más nuevo, y se abre en el último.
3. **Dado** un mensaje enviado, **entonces** muestra su texto tal como llegó, con sus negritas, y su hora.
4. **Dado** uno en cola, **entonces** muestra el texto que saldría y «En cola».
5. **Dado** uno que no salió, **entonces** dice por qué («ese número no tiene WhatsApp», «pidió BAJA»…).
6. **Dado** uno anterior a esta pantalla, **entonces** dice qué aviso era y que su texto no se guardó.

### Historia 2 - Ver lo que responden (Prioridad: P1)

1. **Dado** un profesional de un negocio encendido, **cuando** escribe al chip, **entonces** su mensaje sale a la
   izquierda, con la hora en que lo escribió, y la respuesta automática a la derecha.
2. **Dado** alguien que no es un profesional de un negocio encendido, **entonces** su mensaje no se guarda ni
   se le contesta, salvo la confirmación de BAJA o ALTA (cambio del 2026-12-23: el dueño del producto escribía a posibles
   clientes desde ese número y, al contestar, les llegaba «Este número sólo envía los avisos…»).
3. **Dada** una foto, un audio u otro archivo, **entonces** sólo se anota que llegó: el archivo no se guarda.
4. **Dado** un profesional que pidió BAJA, **entonces** su chat lo dice.

### Historia 3 - En el celular (Prioridad: P2)

1. **Entonces** primero se ve la lista; al tocar un profesional, su chat a pantalla completa, y la flecha (o «atrás» del
   navegador) vuelve a la lista.

### Casos límite

- El chip sin vincular o ningún negocio encendido: la página lo dice y lleva a Configuración o a Negocios.
- Varias agendas que reciben en el teléfono del negocio: cada agenda tiene su chat; una respuesta va al de la agenda a
  la que se le envió lo último.
- El mismo mensaje recibido dos veces (WhatsApp lo reenvía): se guarda una sola vez.
- Un negocio que se apagó: sus chats siguen mientras tengan mensajes (hasta fin de mes).

## Requisitos *(obligatorio)*

- **RF-001**: Página «WhatsApp» en el menú del super admin; sólo él la ve (403 a los demás).
- **RF-002**: De cada mensaje se guarda el texto enviado.
- **RF-003**: Se guardan las respuestas sólo de los números de las agendas activas de negocios encendidos.
- **RF-004**: Es sólo para ver: no se escribe desde ahí, y la página lo dice.
- **RF-005**: El número del profesional va tapado (`+593•••••••30`); los pacientes, a medias, como en el mensaje.
- **RF-006** (cambiado el 2026-12-23): Al empezar cada mes, en la hora de Ecuador, se borran los chats del anterior; antes, a los
  30 días. El dueño: «los chats de whatsap al inicio del mes quiero que se borren». Lo de las últimas 24 horas se queda hasta
  cumplirlas: sin eso, el cierre del último día saldría dos veces y sus botones no harían nada.
- **RF-007**: El registro del cron sigue sin textos ni números.
- **RF-008**: Verla es una consulta: no va a la actividad.
- **RF-009**: El recuadro del chat, con los colores de WhatsApp en claro y en oscuro; el resto de la página, con los del
  panel. Empezó con los del panel; el dueño lo cambió al verlo publicado: «le puedes poner con los colores de whatsap».

### Entidades clave

- **Mensaje** (`whatsapp_team_messages`): suma `body` (el texto) y el tipo y estado `received` (lo que llegó).
- **Chat**: una agenda con sus mensajes del mes.

## Criterios de éxito *(obligatorio)*

- **CE-001**: El texto que se ve es idéntico al que salió por WhatsApp.
- **CE-002**: Con dos toques desde el menú se llega a lo que recibió cualquier profesional.
- **CE-003**: Ningún mensaje de un número desconocido queda guardado.

## Fuera de alcance

- Escribirle a un profesional desde el panel (el chip se conecta cada 10 minutos).
- Saber si lo leyó: «✓» es que WhatsApp lo recibió.
- Que el negocio vea su chat.

## Supuestos

- Un profesional puede escribir datos de un paciente en su respuesta: por eso sólo la ve el super admin y se borra al
  empezar el mes siguiente.
