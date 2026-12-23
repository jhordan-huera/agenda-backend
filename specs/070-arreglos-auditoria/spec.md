# Especificación: arreglos rápidos de la auditoría técnica

**Carpeta**: `specs/070-arreglos-auditoria` (rama de trabajo: `dev`) · **Creada**: 2026-12-22

**Estado**: Publicada (2026-12-22, PR backend #109). Pedida por el dueño del producto el 2026-12-22 («sí, prepara la
spec y el plan de los arreglos rápidos y corrige»)

**Repos**:
- **agenda-backend:** todo el cambio. Sin migración.
- **agenda-front:** no cambia.
- **La beta:** no aplica.

**Depende de**: nada pendiente. Sale de la auditoría técnica del backend del 2026-12-22: cinco agentes, uno por área
(arquitectura, base de datos, seguridad, pruebas y calidad). Esta spec es el punto 1 de su plan, «Arreglos rápidos,
sin migración».

## Pedido

El dueño del producto, el 2026-12-22, tras leer el informe de la auditoría:

> sí, prepara la spec y el plan de los arreglos rápidos y corrige al final vuelve a hacer las pruebas de los agentes
> para ver si aparece algo nuevo

**Ninguno de los hallazgos es un fallo que hoy afecte a los negocios.** Son riesgos que aparecen cuando falla un
servicio externo, cuando alguien abusa de la API o cuando el código crece. Se corrigen ahora porque cada uno es pequeño.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El cron no se corta por una limpieza (Prioridad: P1) · ARQ-1

**Por qué esta prioridad:** es el único hallazgo de criticidad alta que se arregla sin migración. Hoy, si el
almacenamiento de archivos (Supabase Storage) falla al borrar los comprobantes viejos, la pasada del cron se corta a
la mitad. Ya salieron los emails, pero no salen los avisos al celular ni se actualiza la analítica. Tampoco se guarda
la pasada, y de ahí sale el indicador de salud del super admin. El cron lo reintenta 3 veces, avisa «el cron falló» y
vuelve a cortarse en la pasada siguiente mientras dure la falla.

**Prueba independiente:** con el almacenamiento fallando, una pasada completa termina, guarda su registro y dice qué
limpieza falló.

1. **Dado** que el almacenamiento falla al borrar archivos, **entonces** la pasada sigue con todo lo demás (avisos al
   celular, campanas, analítica, foto de la base) y guarda su registro.
2. **Dado** una limpieza que falla, **entonces** el registro del servidor dice cuál, con el código del error y nada de
   datos de pacientes. El informe de la pasada la lista en «limpiezas que fallaron».
3. **Dado** que los registros de los comprobantes no se borran si falla su archivo, **entonces** se reintentan en la
   pasada siguiente, como hasta hoy.
4. **Dado** que fallan los recordatorios o la cola de emails, **entonces** la pasada sigue fallando como hoy: son lo
   esencial del cron.

### Historia 2 - Errores que no tumban la API (Prioridad: P2) · ARQ-7

**Prueba independiente:** una promesa rechazada sin manejar en la API queda registrada y la API sigue atendiendo.

1. **Dado** un rechazo de promesa que nadie maneja, **entonces** se registra (sin datos de pacientes), se avisa a
   Sentry si está configurado y el proceso sigue vivo. Hoy Node 24 termina el proceso; en Lambda eso corta la petición en
   curso y obliga a un arranque en frío.
2. **Dado** un error después de que la respuesta empezó a salir, **entonces** el manejador de errores no intenta
   responder otra vez: deja que Express cierre la conexión.

### Historia 3 - Topes de la API que no se saltan (Prioridad: P2) · SEG-3, SEG-5, SEG-6

**Prueba independiente:** con una cookie de sesión inventada no se lee un cuerpo de más de 100 kB, la clave del bot de
Telegram no se puede probar sin límite y la ruta de salud no consulta la base en cada llamada.

1. **Dado** una petición a las rutas del panel con una cookie de sesión **inventada** y un cuerpo de 200 kB,
   **entonces** se rechaza por tamaño («Los datos enviados son demasiado grandes») sin leerlo entero. Hoy basta con que
   la cookie exista para que se lean hasta 2 MB. Es lo que quería cerrar la spec 053.
2. **Dado** una sesión **válida**, **entonces** las rutas del panel siguen aceptando hasta 2 MB, e importar pacientes
   hasta 4 MB, como hoy.
3. **Dado** más de 20 intentos con una clave equivocada en 15 minutos desde una misma IP contra la entrada del bot de
   Telegram, **entonces** responde 429. Los mensajes con la clave correcta no cuentan, así que el tráfico real de
   Telegram nunca se frena.
4. **Dado** una clave equivocada, **entonces** la comparación no revela su longitud.
5. **Dado** una clave del bot de menos de 32 caracteres, **entonces** al arrancar sale un aviso que pide cambiarla,
   como ya dice el README. El bot sigue funcionando.
6. **Dado** muchas llamadas seguidas a `/api/health`, **entonces** la base se consulta como mucho una vez cada 5
   segundos por instancia. Si la base falla, cada llamada la vuelve a comprobar, como hoy. La respuesta tiene los
   mismos campos de siempre.

### Historia 4 - Orden y pruebas fiables (Prioridad: P3) · ARQ-10, CAL-3, TEST-9

1. **Dado** la API en Lambda sin `DATABASE_POOL_MAX`, **entonces** abre como mucho 2 conexiones por instancia, lo que el
   README ya pide para Lambda. Un valor puesto a mano sigue mandando.
2. **Dado** el umbral de alerta por intentos fallidos de acceso (10 en una hora), **entonces** está en un solo sitio:
   el panel «Salud» y la alerta del cron no pueden quedar distintos.
3. **Dado** la prueba de reservas simultáneas (`concurrency.test.ts`), **entonces** cada reserva llega desde su propia
   IP y la prueba exige que las perdedoras respondan 409 «horario ocupado», no un 429 por el límite de peticiones. Hoy
   puede aprobar sin probar la carrera.

### Casos límite

- Falla la consulta del registro de la pasada anterior o la de los totales: la pasada falla como hoy. Sin la base no
  hay cron.
- Varias limpiezas fallan en la misma pasada: el informe las lista todas.
- Telegram sin configurar: su entrada responde 404 como hoy, y los intentos no cuentan.
- La cookie de sesión es válida pero la sesión venció: cuenta como sin sesión, 100 kB.
- `/api/health` con la base caída: 503, como hoy.

## Requisitos *(obligatorio)*

- **RF-001**: Las limpiezas del cron se ejecutan de modo que, si una falla, se registra y la pasada sigue. Son: borrar
  sesiones vencidas (equipo y pacientes), las subidas sin terminar (adjuntos y comprobantes), la depuración de la
  actividad, el contenido viejo de los emails, los comprobantes viejos (de citas y de mensualidades), las imágenes sin
  usar y los contadores de límites vencidos.
- **RF-002**: El informe de la pasada incluye `cleanupFailures` con el nombre de cada limpieza que falló (sólo si hubo
  alguna), y la línea del cron que lo resume las nombra.
- **RF-003**: Los rechazos de promesas sin manejar se registran con `errorForLog`, se avisan a Sentry con la ruta «sin
  petición» y no terminan el proceso.
- **RF-004**: El manejador de errores no responde si las cabeceras ya salieron; pasa el error a Express.
- **RF-005**: El cuerpo de más de 100 kB, y hasta 2 MB, sólo se lee en las rutas del equipo después de comprobar la
  sesión. Sin sesión válida, el tope es 100 kB.
- **RF-006**: La entrada del bot de Telegram compara la clave sin revelar su longitud y limita a 20 los intentos
  fallidos por IP cada 15 minutos.
- **RF-007**: Si `TELEGRAM_WEBHOOK_SECRET` tiene menos de 32 caracteres, la API avisa al arrancar.
- **RF-008**: `/api/health` comparte la comprobación de la base entre las llamadas y guarda un resultado correcto
  durante 5 segundos.
- **RF-009**: `DATABASE_POOL_MAX` vale por defecto 2 en Lambda, 3 en Vercel y 10 en local.
- **RF-010**: `LOGIN_ALERT_ATTEMPTS` se declara una sola vez y la usan el panel «Salud» y la alerta del cron.
- **RF-011**: `concurrency.test.ts` reserva desde IPs distintas por el proxy firmado y exige un 200, el resto 409 y
  ninguna cita solapada.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Con el almacenamiento fallando, una pasada del cron termina y guarda su registro.
- **CE-002**: Una cookie de sesión inventada con 200 kB recibe el rechazo por tamaño, y una sesión real no.
- **CE-003**: El intento 21 con una clave equivocada recibe 429, y uno con la clave correcta sigue entrando.
- **CE-004**: 20 llamadas seguidas a `/api/health` hacen como mucho una consulta a la base.
- **CE-005**: La suite completa del backend pasa entera, con las pruebas nuevas.
- **CE-006**: Una segunda pasada de los cinco agentes de la auditoría confirma estos arreglos y no encuentra nada
  crítico ni alto nuevo, o lo informa.

## Fuera de alcance

- **BD-3, el `VACUUM FULL` de los emails:** se queda como está. Es la forma de devolver el espacio que el dueño eligió
  el 2026-11-10, al borrar cada lunes el contenido de los emails. El comentario del código explica que el `VACUUM`
  normal no lo devolvía. Hoy la tabla es pequeña y el bloqueo dura milisegundos. Se revisará con la migración de
  índices (punto 2 del plan de la auditoría).
- **La ruta de salud sigue diciendo si hay CAPTCHA y avisos al celular**, y por qué falla la base. Es lo que miran las
  specs 009 y 013, y el dueño tras cada publicación. Sólo deja de consultar la base en cada llamada.
- **WhatsApp:** su entrada no se toca, por la decisión del 2026-12-17 («deja eso ahí, no lo toques»).
- **Telegram con una clave corta:** sólo se avisa y no se apaga. Un apagado sin avisar cortaría el bot en producción si
  la clave fuera corta.
- Los puntos 2 a 5 del plan de la auditoría: índices, pruebas que faltan, seguridad con decisiones del dueño y deuda
  técnica.

## Supuestos

- Los cinco agentes de la segunda pasada trabajan como en la primera: solo leen, cada uno en su worktree, y no cambian
  archivos.
- El cron de GitHub usa la misma base y el mismo almacenamiento que hoy. No cambia su configuración.
