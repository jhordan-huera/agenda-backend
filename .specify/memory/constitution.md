# Constitución de Agenda360

Agenda360 es un SaaS de agenda y reservas online para profesionales (psicólogos, odontólogos,
nutricionistas, estilistas…). Son dos repositorios públicos que trabajan juntos:
**agenda-backend** (API Express 5 + PostgreSQL en Supabase) y **agenda-front** (React + Vite +
Tailwind v4 + shadcn/Radix). Esta constitución es la misma en los dos.

## Principios

### I. Todo en español

- La interfaz, los emails, los avisos, la documentación y los commits se escriben en español.
- Las especificaciones de SDD (`spec.md`, `plan.md`, `tasks.md`, checklists) también: el dueño del
  producto las lee y las aprueba, y no entiende bien el inglés. Sólo quedan en inglés los nombres
  técnicos citados tal cual (archivos, comandos, mensajes de error).

### II. Privacidad de los pacientes (NO NEGOCIABLE)

Agenda360 guarda datos de salud (historia clínica, citas, contacto de pacientes).

- Los repositorios y los registros de GitHub Actions son públicos: nunca se imprimen emails,
  teléfonos, cédulas ni nombres completos de pacientes en logs, títulos de avisos ni commits.
- Los avisos por ntfy y en el celular llevan al paciente sólo a medias (`masking.ts`: "Juan P.",
  "ju***@gmail.com", "***5555", sólo los últimos 4 dígitos del teléfono desde el 2026-10-14). Los
  del celular sólo llevan el nombre a medias: nunca su contacto, su cédula ni nada de la historia
  clínica.
- En la campana del panel (spec 014) el paciente va con su nombre completo, porque está dentro del
  panel, donde el equipo ya lo ve. Nunca su contacto, su cédula ni nada de la historia clínica
  (2026-10-15).
- La analítica (Vercel Analytics / Speed Insights) recibe rutas sin identificadores ni tokens y sin
  parámetros.
- Los avisos de errores a Sentry (spec 044, 2026-11-11) llevan sólo el error técnico (tipo, mensaje limpio y
  pila), la ruta tal como está en el código o la página limpia (sin identificadores, tokens, parámetros ni el
  nombre del negocio), la versión, el tipo de usuario y, en el panel, el negocio por su identificador
  interno. Nunca nombres, contactos, cédulas, notas, historia clínica, el contenido de formularios,
  peticiones o respuestas, cookies, cabeceras ni la IP: la API arma el aviso campo por campo y la web lo
  limpia antes de enviarlo. Sentry no guarda las IP.
- Las páginas públicas (reservas, pago y «Tu cita») no exponen datos internos del negocio ni de otros pacientes.
- El mapa del local en la página de reservas es el propio (OpenFreeMap) si el negocio marcó su punto. Si sólo
  escribió la dirección, es un mapa de Google con esa dirección (2026-11-11). Los dos se cargan cuando el paciente
  baja hasta ellos, y Google sale entre los proveedores de /privacidad.
- La historia clínica sólo la ven el propietario y los miembros que él autoriza; ni el soporte de la
  plataforma (spec 025, 2026-10-19).
- La nota de una cancelación (spec 058, 2026-12-09) la puede escribir el paciente y contar algo de su salud: queda
  en la cita y en la descarga de datos del negocio. La actividad dice que la hubo, sin copiarla, como con las notas
  de la cita. Ni el motivo ni la nota van en los emails (tampoco en las copias al profesional), el WhatsApp ya
  escrito, las invitaciones de calendario, los avisos al celular, ntfy ni la analítica del super admin.
- El super admin no tiene un calendario con las citas de los negocios: el de /admin sólo lleva cifras
  por día, hora, negocio, agenda y estado, nunca el paciente, el servicio, las notas ni la cita suelta
  (spec 035, 2026-10-22). Las citas de un negocio se ven en modo soporte, para darle asistencia.
- Nunca se copian datos de producción a local ni a pruebas, ni siquiera anonimizados.
- La base de producción sólo se consulta en lectura desde el equipo; las migraciones las aplica el
  dueño del producto.
- Ninguna clave, contraseña ni token se escribe en el código, en la documentación ni en mensajes.

### III. Las decisiones de producto se respetan

Las decisiones ya tomadas no se cambian como "arreglo" ni como mejora de seguridad sin preguntar.
Si una tiene un riesgo, se menciona como riesgo aceptado. Vigentes:

- Las contraseñas del equipo y de los super admins (spec 054, decisión del dueño del 2026-11-20, que
  reemplaza a la del 2026-10-04): la que pone el super admin (altas y «Cambiar contraseña») es temporal
  y va por email, y también por WhatsApp desde su navegador si quiere; al entrar con ella se crea la
  propia. «¿Olvidaste tu contraseña?» envía una contraseña temporal por email (1 hora, una sola vez,
  la misma respuesta exista o no la cuenta, y la de siempre sigue sirviendo hasta usarla). Cualquier
  cuenta cambia la suya en Configuración → Perfil con la actual. No hay enlaces para definirla;
  mínimo 8 caracteres. La del paciente (spec 052) sigue con el enlace de su consultorio.
- Sólo el super admin agrega miembros de equipo, cambia planes y categorías de negocio.
- En modo soporte el super admin tiene permisos de propietario, salvo la historia clínica: no ve ni
  cambia antecedentes, evoluciones, archivos ni su actividad, ni da o quita el acceso clínico al
  equipo; sí gestiona los formatos y la activa o desactiva (spec 025, 2026-10-19). No se avisa al
  negocio de la entrada ni se registran sus consultas, sólo lo que crea o cambia. Riesgos aceptados:
  el super admin pone las contraseñas temporales y podría usar una antes que la persona (ésta ya no
  podría entrar con ella y lo notaría), y el acceso técnico a la base y a las copias, reservado al mantenimiento,
  llega a los datos (la política lo dice).
- La verificación en dos pasos es obligatoria para el super admin.
- Las citas pueden llegar al profesional como invitaciones de calendario por email (spec 027,
  2026-10-19), si activa el interruptor de su agenda (apagado al principio): el paciente a medias,
  sólo las de los próximos 14 días, y se actualizan o cancelan con el mismo evento. La suscripción
  para iPhone/iPad y la conexión directa con Google siguen paradas.
- Los datos del negocio (pacientes, citas, historias clínicas y archivos) los descargan el
  propietario (todo) y cada profesional (lo suyo; las historias sólo con acceso clínico); nunca el
  super admin, tampoco en modo soporte (spec 028, 2026-10-20).
- Los negocios no ven planes ni precios (ni en el panel ni en la portada). Las excepciones: el
  descuento del programa de referidos en la tarjeta del propietario (2026-10-18), y su propia
  mensualidad (el monto, el día de pago y el estado de sus pagos), que ve sólo el propietario (spec 029,
  2026-10-20).
- Las mensualidades se cobran por transferencia (spec 029, 2026-10-20): el día de pago, al entrar, el
  propietario ve la pantalla con el valor y las cuentas y sube el comprobante, que queda «En revisión»
  hasta que el super admin lo marca pagado o lo rechaza con un motivo. Desde el día de pago, la pantalla
  no se cierra hasta subir el comprobante: no hay «Más tarde» ni días de gracia. Sólo se bloquea el panel
  del propietario: su equipo y su página de reservas siguen funcionando. La factura del SRI y el cobro
  con tarjeta quedan fuera por ahora.
- A un negocio suspendido no se le cobra (2026-11-10): al suspenderlo, sus cobros sin pagar (por pagar,
  atrasados o rechazados) pasan a «Anulados» con el motivo «Negocio suspendido», sin email y con su
  entrada en la actividad; los que están en revisión se quedan. Si se reactiva, empieza limpio: los meses
  que pasó suspendido no se cobran.
- Los precios de los planes están en /admin → Planes, no en el código, y los cambia el super admin (los
  de partida: Pro $14,99; Business $29,99 con 3 agendas y $8 por cada agenda más, las contratadas o, sin
  tope, las activas; Free sin cobros). La mensualidad de cada negocio sale sola de su plan y sus agendas,
  salvo un precio especial opcional en su ficha (0 = cortesía), y su día de pago, del día en que empezó su
  plan. Un cambio vale desde el siguiente cobro. Los negocios nunca ven esos precios: el propietario sólo
  ve su total y su descuento (spec 029, 2026-10-20).
- Los pacientes se identifican por su documento dentro de cada negocio: la cédula, el pasaporte o el
  documento de cualquier país, de 5 a 20 letras y números, en el mismo campo de siempre y sin comprobar
  el dígito verificador de la cédula ecuatoriana (spec 038, 2026-10-29; riesgo aceptado: una cédula mal
  escrita puede crear un paciente repetido). La reserva online no reconoce al paciente por la cédula ni
  muestra sus datos: siempre pide nombre, email y teléfono.
- Si la cédula de una reserva online es de un paciente y no coincide su email, la reserva se acepta
  igual que con una cédula nueva (nadie de fuera nota la diferencia) y queda «Por verificar»: un
  paciente aparte, sin cédula, que no da acceso a la ficha. El negocio la une a la ficha o la cancela;
  el rol Profesional no la une. Vale para cada persona de una sesión (2026-10-14). Desde el
  2026-11-15 el teléfono no basta: con la cédula y el teléfono de alguien se sabía si era paciente
  (spec 050, decisión del dueño).
- Las sesiones con «Recordarme» duran como mucho 30 días desde que se inician, y 7 las del super
  admin (2026-10-14).
- La fecha del consentimiento la pone el sistema. La de cada evolución la elige quien la registra (hoy
  por defecto) y se puede corregir después, siempre entre los 30 días anteriores a su registro y ese
  mismo día, nunca futura; cada cambio queda en la actividad. El contenido y la fecha de registro no se
  modifican (2026-10-28).
- Cada email al paciente sobre su cita, también los recordatorios, sale con copia al profesional
  (los recordatorios, desde el 2026-10-13), salvo los recordatorios del comprobante de pago (spec 039) y los
  emails de la lista de espera (spec 047), la encuesta después de la cita (spec 048) y el recordatorio de control
  (spec 051), que no son avisos de una cita.
  La copia puede esperar en la cola si un día no hay cupo de Gmail, pero nunca se descarta (2026-10-15).
- «Pedir el comprobante de pago» (spec 039, 2026-11-09) es un interruptor por negocio, apagado al
  principio, que sólo cambia el super admin desde la ficha del negocio en /admin; el negocio no lo cambia
  y no se activa para todos. Con él, el paciente principal de una cita Pendiente o Confirmada, con precio,
  de una agenda con cuentas, sin comprobante ni pago, recibe un recordatorio por email al día, desde las
  9:00 de la hora del negocio, con el enlace para subirlo: como mucho 3 por cita y un solo email al día con
  todas sus citas. El comprobante se pide sólo antes de la cita (2026-11-10): en los días que elige el super
  admin para el negocio (los 3 anteriores a la cita, los 3 siguientes a la reserva o los 2 anteriores y la
  mañana del mismo día) y, con cualquiera de ellas, el mismo día de la cita si todavía no empieza y no le
  llegaron 3 (2026-11-10); nunca desde que empieza la cita: una cita que ya empezó, pasó o se completó no
  recibe nada. Los recordatorios quedan en el historial de emails, no en la actividad. En el panel, la cita
  que aún no empieza lleva la marca «Sin comprobante» y el profesional se lo puede recordar por WhatsApp, a
  mano y sin contar en el tope. Al subirse el comprobante, el profesional de la agenda recibe el email y el
  aviso aunque no tenga activados los avisos de sus citas. Sin el interruptor, el enlace de pago sigue como
  siempre.
- «Pagaré en la consulta» (spec 082, 2026-12-30): en un negocio que pide el comprobante, el paciente lo elige en su enlace de pago antes de la
  cita y no recibe más recordatorios de ella; el negocio lo ve como «Paga en la consulta». No confirma que va ni cambia el estado, se puede
  deshacer y se quita solo al subir el comprobante. Abrir el enlace nunca lo marca: hace falta el botón. El super admin lo apaga en los
  negocios que exigen el pago antes.
- El paso «Pago» de la reserva (spec 056, 2026-12-03): cuando la cita se cobra y la agenda tiene cuentas, el último
  paso, después de «Confirmar», muestra las cuentas y deja subir el comprobante o enviarlo por WhatsApp. La cita ya
  está reservada y el paso es opcional siempre («Lo subo después»), también con «Pedir el comprobante de pago». Las
  cuentas se siguen viendo sólo después de reservar: la página pública sólo dice si una agenda recibe
  transferencias y si un servicio se cobra, sin números de cuenta ni el precio oculto.
- «Por cobrar» (spec 046, 2026-11-12): lo que debe cada paciente son sus sesiones Completadas, con precio y sin
  la marca de pagada, atendidas desde el día en que se publicó la función (`PENDING_PAYMENTS_SINCE`: lo anterior
  no cuenta, para no mostrar como deuda lo que ya se cobró sin marcar). Cuenta para el paciente principal, el que
  paga. Lo ven y lo marcan quienes manejan las citas: el propietario, los administradores y Recepción, todo el
  negocio; el rol Profesional, sólo lo de su agenda. Sale en la ficha del paciente (con «Marcar todas como
  pagadas», una entrada en la actividad por cita), en la lista de pacientes («Con pagos pendientes») y en Inicio.
  No se envía nada solo: el profesional lo recuerda por WhatsApp, a mano, con un mensaje amable que nunca dice
  «deuda». En Reportes, lo que antes se llamaba «Cobrado» se llama «Ingresos de citas atendidas» (las
  completadas, pagadas o no) y al lado sale «Por cobrar». No hay pagos parciales ni saldos a favor. Desde la spec
  065, completar una cita la deja pagada: «Por cobrar» sólo lleva las completadas a las que alguien les quitó el pago.
- Completada es pagada (spec 065, 2026-12-14): en todos los negocios y sin interruptor, una cita que pasa a
  Completada (la ficha, el tablero, «Por cerrar», «Cerrar todas», al crearla o al editarla) queda pagada, con el
  origen «al completarla» y su entrada en la actividad. Quien no cobró usa «Quitar el pago». Si la cita sale de
  Completada («Corregir estado»), se le quita el pago que no se puso a mano; el puesto a mano se conserva. La
  migración 066 marcó las completadas de antes, con una entrada por negocio, y se puede deshacer por su origen. Para
  el paciente sólo el pago puesto a mano está confirmado: con el otro sigue viendo las cuentas, el enlace de pago y
  la subida del comprobante (opción A del dueño), y un premio de fidelización todavía ajusta el precio. En la ficha,
  «Confirmar el pago» lo deja a mano cuando llega el comprobante.
- La lista de espera (spec 047, 2026-11-12) la enciende sólo el propietario, en Configuración → Agenda
  (`bookingSettings.waitlist`, apagada al principio). Con ella, quien no encuentra una hora se anota desde la página
  de reservas (con el CAPTCHA, sin la cédula; como mucho 5 esperas abiertas por persona) o lo anota el equipo desde
  la Agenda, con los días, la parte del día (mañana, tarde o noche) y la fecha hasta la que espera. Cuando una cita
  Pendiente o Confirmada se cancela, cambia de fecha, de hora o de agenda, o se borra, la hora queda anotada (un
  disparador de la base: ningún camino se escapa) y el cron avisa por email, a la vez, a todos los que la esperan y
  la pueden reservar online: la toma el primero que reserva. Como mucho 3 emails al día por persona y 3 horas por
  email. Los emails de la lista no llevan copia al profesional (no son de una cita) y el aviso de una hora libre
  que no salió en 3 horas se descarta: es la única excepción a que lo que no cabe en el cupo espera en la cola. La
  campana avisa cuando alguien se anota y cuando se libera una hora con gente esperando, sin guardar nombres. Quien
  reserva en el negocio sale de sus esperas; las cerradas se borran a los 30 días y entran en la descarga de datos.
  El rol Profesional ve y maneja sólo la lista de su agenda.
- La encuesta después de la cita (spec 048, 2026-11-12) la enciende sólo el propietario, en Configuración →
  Notificaciones (`notificationSettings.surveys`, apagada al principio). Con ella, al día siguiente de una cita
  Atendida, desde las 10:00 de la hora del negocio y hasta 3 días después, el paciente principal con email recibe
  «¿Cómo te fue?» con 5 estrellas, si no pidió dejar de recibirlas («No quiero recibir estas encuestas», por negocio)
  y no recibió otra del negocio en los últimos 90 días. Responde una vez, sin iniciar sesión, en /encuesta/:token (14
  días). El email no lleva copia al profesional (no es un aviso de la cita) y el que esperó 2 días en la cola se
  descarta. Las opiniones son privadas: nunca salen en la portada, la página de reservas ni en ningún lugar público;
  las ve quien ve Reportes (el propietario, los administradores y el rol Profesional, sólo su agenda), en Reportes y
  en la ficha del paciente, con su nombre. Con 1 o 2 estrellas, la campana avisa al propietario y a quien tiene esa
  agenda, sin el comentario; la actividad tampoco lo guarda. El informe mensual suma el promedio y cuántas
  respondieron, y la descarga de datos trae encuestas.xlsx. Se borran con el paciente.
- El recordatorio de control (spec 051, 2026-11-15): cada servicio puede tener «Volver en» (1 o 2 semanas, 1, 2, 3 o
  6 meses, o 1 año; «No» por defecto). El control sale de la última cita Atendida del paciente principal en ese
  servicio y no se guarda: se calcula. La Agenda tiene la hoja «Controles» (los vencidos de los últimos 90 días y los
  de los próximos 30, desde la revisión del EGM del 2026-11-16) con el WhatsApp ya escrito, «Agendar» y «Quitar», y la ficha del paciente dice su próximo control; quien tiene
  una cita por delante (de cualquier servicio) no tiene. El email «Te toca tu control» lo enciende el propietario en
  Configuración → Notificaciones (`notificationSettings.controlReminders`, apagado al principio): sale desde las 10:00
  de la hora del negocio del día que vence y hasta 30 días después, una sola vez, un email por paciente aunque le
  toquen varios, y nunca por lo que ya había vencido al encenderlo o al poner «Volver en» en el servicio. Lleva
  «Reservar mi control» (la página de reservas con el servicio elegido) y «No quiero recibir estos recordatorios»
  (por negocio, se confirma en /recordatorio/:token). Sin copia al profesional. Se borran con el paciente.
- La tarjeta de fidelización (spec 052, 2026-11-16): sólo en los negocios que el super admin habilite con su
  interruptor (2026-11-18, migración 060); el negocio no lo cambia. Al quitarla se apaga todo (sin «Fidelización»,
  «Escanear» ni sellos; sus pacientes dejan de verla) y se guarda lo ganado, que se canjea desde la ficha. Cada negocio
  habilitado tiene un programa (apagado al principio; lo configuran el propietario y los administradores en
  «Fidelización»), con su nombre, el ícono del sello, qué pasa al
  ganar el último beneficio («Seguir sumando» o «Empezar una tarjeta nueva», que sube de nivel: Clásica, Plata y Oro)
  y tantos beneficios como quiera (citas necesarias, tipo, valor, condiciones y «vence a los N días»). Cada cita que
  pasa a Atendida desde que se encendió, por cualquier camino, suma un sello a cada paciente activo de la cita, una
  sola vez; al llegar a un beneficio activo se desbloquea su recompensa con un código, una vez por tarjeta, guardando
  el beneficio como era ese día. Si el propietario corrige la cita, el sello se anula y las recompensas sin canjear que
  ya no alcanza, también. Nadie suma ni quita sellos a mano. Un beneficio ya ganado no se borra: se archiva. Canjean el
  propietario, los administradores y Recepción, una sola vez; en una cita sin pagar, el descuento baja su precio (con
  la actividad). El email «Ganaste un premio» (sin el servicio en el asunto) lleva copia aparte al profesional.
- La cuenta del paciente (spec 052, 2026-11-16): opcional y sólo para la tarjeta (reservar sigue sin cuenta). Entra
  con su teléfono (+593…) y una contraseña o un PIN de 4 números (sin los fáciles y con bloqueo creciente: desde el
  5.º fallo, 15 minutos que se duplican hasta 24 horas), en /mi-tarjeta, con su propia cookie y sus rutas
  (/api/patient): una sesión de paciente nunca entra al panel. Su QR (un enlace /q/:token, que puede cambiar) lo
  escanea el equipo en el panel; si llega como enlace, alguien confirma antes que el paciente está ahí. La primera vez
  en un negocio se elige quién es (la ficha activa con su mismo teléfono, la de una cita de hoy que puede ver o una
  ficha nueva con el teléfono de la cuenta) y la cuenta queda unida a esa ficha, con el aviso «Tu cuenta quedó unida» al
  email de la ficha. Ese escaneo en persona es la verificación: con sólo registrarse con un teléfono, nadie ve nada de
  un negocio (se mantiene la regla de la spec 050). Al escanear, su cita de hoy queda Atendida sola si es la única
  pendiente o confirmada, de un solo paciente y desde una hora antes de su inicio; las demás, con un toque. El
  consultorio comparte un QR a /mi-tarjeta con su nombre y su logo para que sus pacientes creen la cuenta. La
  contraseña olvidada la resuelve el consultorio con un enlace de un solo uso por WhatsApp (24 horas, con la
  actividad y un aviso al paciente). El paciente ve sólo sus tarjetas, nunca datos de otros ni nada clínico, y puede
  eliminar su cuenta (el negocio conserva la ficha y los sellos).
- Las redes del negocio (spec 052): Facebook, Instagram y TikTok, opcionales, guardadas como enlace de esa red; salen
  en la página de reservas y en la tarjeta del paciente sólo las que tiene.
- Una cita puede tener hasta 3 pacientes (sesiones de pareja), sólo en los negocios que el super
  admin habilite con su interruptor; el negocio no lo cambia. Cada paciente recibe sus avisos, la
  copia al profesional sale una vez y la hora se ocupa una sola vez (2026-10-13).
- Con ese interruptor, un servicio puede ser para 2 o 3 personas. La página de reservas pide los
  datos de cada una y reconoce a cada persona por su cédula como a quien reserva (si no coincide
  su email, no se usa su ficha y queda «Por verificar»); las que no existen se registran como nuevas. Quien
  reserva es el paciente principal y sólo él recibe los datos de pago. En el panel, si faltan
  pacientes, se avisa sin bloquear (2026-10-13).
- El panel del super admin va en tarjetas, con botón para pasar a lista en Negocios y Usuarios, y
  la ficha de cada negocio en pestañas. Cada super admin elige los colores de su panel en su cuenta:
  no se aplican a los negocios ni a otros super admins (2026-10-14). En Usuarios, tocar una cuenta
  abre su ficha en una ventana centrada con el fondo difuminado, no en un panel lateral (2026-12-22).
- El teléfono es obligatorio en cada cuenta (registro, perfil y altas del super admin) y en cada
  negocio. Quien entra sin el suyo, o el propietario con el negocio sin teléfono, ve sólo «Agrega tu
  teléfono» hasta guardarlo; el modo soporte no lo pide (2026-12-22).
- Lo que envía el WhatsApp del equipo se ve en /admin → WhatsApp como un chat: los profesionales a la
  izquierda y su conversación a la derecha, sólo para ver. El recuadro del chat lleva los colores de
  WhatsApp, en claro y en oscuro; el resto de la página, los del panel. Se guardan las respuestas de los profesionales de negocios habilitados, nunca las de desconocidos,
  a quienes tampoco se les contesta: sólo se confirma BAJA o ALTA (2026-12-23). Al empezar cada mes se borran los
  chats del anterior (2026-12-23).
- Los negocios a quienes se ofrece Agenda360 están en /admin → Prospectos, y sus datos sólo en un Excel del
  almacenamiento privado o, si el dueño la conecta, en su hoja de Google, con una pestaña por especialidad para
  que varias personas cambien el estado (2026-12-23). Ni tablas ni nombres en los
  repositorios: en la base sólo va la conexión, cifrada. Los mensajes los envía el dueño desde su WhatsApp,
  nunca el chip. Nada de lo que se hace ahí va a la actividad, por decisión del dueño (2026-12-23). El próximo
  paso y su fecha se ponen solos al escribirle, anotar o cambiar el estado, sin pisar lo que puso alguien. La
  prioridad va al inicio de las notas, no en una columna aparte de la hoja. Los estados y lo que sigue en cada uno,
  lo que se anota, las prioridades y los mensajes se configuran en el panel y viven en la base: el código no trae
  ninguna lista (2026-12-23).
- La lista del día de los prospectos propone a quién escribirle: primero los nuevos, con sus lugares reservados, y después los
  seguimientos, con un tope de negocios al día. La prioridad de un prospecto sólo cuenta mientras falta contactarlo. Avisa por
  la mañana sólo con cifras. El sistema nunca escribe solo: cada mensaje lo envía una persona. No propone a quien
  pidió BAJA. El cron sólo pide el aviso; lo arma la API, que tiene la clave de la hoja (2026-12-29).
- Todo cambio de estado de una cita se le avisa al paciente por email (con copia al profesional) y
  el panel ofrece el WhatsApp ya escrito. La ficha de la cita tiene la casilla «Avisar al paciente»
  (marcada) para no avisar al corregir un error. «Atendida» y «No asistió» van con el interruptor
  «Seguimiento» (encendido) y sólo para citas de los últimos 7 días. El dueño del producto recibe por
  ntfy cada cambio de estado (2026-10-14).
- El paciente confirma o cancela su cita desde «Tu cita», el enlace privado que traen los emails
  de una cita activa, sin iniciar sesión. El del paciente principal es el mismo del pago, y cada
  otra persona de una sesión tiene el suyo. «Confirmo que voy» es una marca aparte: no cambia el
  estado (confirmar la cita sigue siendo decisión del negocio), no avisa por ntfy (al celular del
  propietario sí, desde el 2026-10-15) y se borra si cambian la fecha, la hora o el profesional, o
  si la cita se cancela; la actividad dice cuándo se borró. Subir el comprobante de pago también
  es confirmar que va (2026-11-10): la cita del paciente principal queda con «Confirmó que va» si
  está pendiente o confirmada, aún no empieza y no lo había confirmado, sin otro aviso que el del
  comprobante; el comprobante de una cita que ya pasó no confirma nada. Cancelar desde ahí sólo lo
  puede el paciente principal, si el negocio tiene «Permitir cancelaciones» y falta más que su
  antelación; si no, la página da el WhatsApp o el teléfono del negocio. La cancelación avisa
  como todo cambio de estado, y la copia al profesional no lleva los botones del paciente
  (2026-10-14).
- El enlace de pago (`/pago/:token`) y «Tu cita» son personales y dejan de abrirse 30 días después
  de la cita; pasado eso, ni el panel ni los emails lo ofrecen. Las dos páginas piden no compartir
  el enlace y los buscadores no las guardan. El comprobante que sube el paciente se comprueba por
  su contenido, no sólo por el tipo que declara el navegador: si no es de verdad una foto o un PDF,
  se rechaza y se borra (auditoría de seguridad, 2026-11-10).
- Una cita del panel se puede repetir cada semana, cada 2 semanas o cada mes (el mismo día del mes;
  si no existe, el último), de 2 a 24 citas. Antes de crearlas se ve la lista de fechas: las que
  chocan con otra cita o pasan el cupo del plan no se crean a esa hora; las de un bloqueo, un día sin
  atención o fuera del horario quedan marcadas y se pueden agendar igual. A cada una se le cambia la
  hora o se quita. El paciente recibe un solo email con todas las fechas (con copia al profesional) y
  ntfy avisa una vez por serie. Cada cita sigue siendo una cita normal y se cambia sola; desde su
  ficha se cancelan ella y las siguientes con un solo email, con la casilla «Avisar al paciente». La
  reserva online no crea series (2026-10-14).
- Importar pacientes desde un Excel (.xlsx) o un CSV es del propietario, los administradores y el
  super admin en modo soporte; Recepción y el rol Profesional no lo ven. Cada fila pasa las mismas
  reglas que el formulario del negocio, salvo que se elija «Importar también los que tienen datos por
  completar»: entonces basta el nombre, lo que viene se valida igual y el paciente queda «Por
  completar» hasta que se completa en su ficha (2026-10-15). Un paciente cuya cédula ya existe no se
  cambia, los
  importados no reciben emails y quedan con origen «importado». El archivo se lee en el navegador y
  no se guarda, y lo que lee el Excel se carga sólo en esa pantalla. La actividad registra una
  entrada por importación y ntfy avisa una vez, con la cifra y sin nombres (2026-10-14).
- Los avisos en el celular (Web Push estándar, sin tiendas de aplicaciones) son sólo para el
  propietario de cada negocio y para los super admin; Recepción, los administradores y el rol
  Profesional no los reciben, y el super admin en modo soporte no recibe los del negocio. Al entrar
  al panel se ofrecen una vez por aparato («Ahora no» lo deja 7 días) y vienen con todos los tipos
  encendidos; en Configuración se apaga cada tipo o se desactivan en ese aparato, y cerrar sesión
  los pausa en él. El propietario recibe al momento las reservas online (también «Por verificar»),
  los comprobantes de pago, las confirmaciones («Confirmo que voy», desde el 2026-10-15) y las
  cancelaciones del paciente desde su email, y las citas nuevas en su agenda que agendó otra
  persona (una sola por serie); desde el cron, cada cita que terminó hace 30
  minutos y sigue Pendiente o Confirmada y, a las 8 de la noche en la hora del negocio, el resumen
  de las de hoy sin cerrar. El super admin recibe al momento los negocios nuevos y las solicitudes
  de plan, y desde el cron los cambios de seguridad en cuentas de super admin y los intentos
  fallidos, además de ntfy. Si los avisos fallan, la reserva y los emails siguen igual (2026-10-14).
  El rol Profesional también puede activarlos, sólo para el resumen de las 8 de la noche de su agenda
  (2026-10-15) y, en los negocios con «Pedir el comprobante de pago», para el aviso del comprobante de
  pago de sus citas (spec 039, 2026-11-09). Además, al empezar el día (a cada profesional a la hora de inicio de su horario y al
  propietario cuando abre el negocio, si ese día atiende) llega cuántas citas de días anteriores siguen
  sin cerrar, y el super admin recibe por la campana, su celular y ntfy a qué negocios salió cada tanda
  de esos recordatorios, sólo con cifras (2026-10-17).
- Las citas de días anteriores sin cerrar bloquean el panel de quien puede cerrarlas (el rol
  Profesional, las de su agenda; el resto del equipo, las del negocio) hasta cerrarlas o pulsar «Más
  tarde», una vez cada 4 horas; nada se cierra solo, y cerrar desde esa lista no le escribe al paciente
  salvo que se marque (2026-10-15). Las de un mes anterior bloquean sin «Más tarde» hasta cerrarlas,
  para que los datos de cada mes sean reales; el modo soporte no se bloquea (2026-10-17).
- Todo lo que cambia datos, menos los prospectos, queda en la actividad, con quién, qué y cuándo: lo que hace el equipo en
  el panel, lo que hace el paciente desde su enlace, las importaciones, las series y los avisos en
  el celular (activarlos en un aparato, cambiar sus tipos, desactivarlos y el aviso de prueba). Lo
  que pasa solo (la puesta al día del aparato al abrir el panel, la pausa al cerrar sesión, los
  envíos del cron) y las consultas no se registran (2026-10-15).
- El panel del negocio y el de /admin tienen una campana con los avisos de los últimos 30 días, sin
  tener que activar nada; cada persona ve lo suyo y lleva su propio leído:
  - el propietario, todo el negocio, y «Cita nueva» y el resumen de su agenda;
  - Recepción y los administradores, las reservas, los comprobantes, las confirmaciones y las
    cancelaciones del paciente de todas las agendas;
  - quien tiene una agenda, lo de su agenda (también «Cita nueva», si la agendó otra persona, y las
    citas por cerrar);
  - el super admin, sus cuatro avisos en /admin, y en modo soporte no ve la del negocio.

  Leer no se registra en la actividad (2026-10-15).
- El menú de /admin lleva un número en las páginas donde algo espera una respuesta del super admin: «Cobros»
  (comprobantes por revisar y mensualidades atrasadas, no las que siguen en plazo), «Planes» (solicitudes sin
  responder, que también se resuelven ahí) y «Resumen» (descuentos por referidos sin aplicar). Baja al
  resolverlo, no al verlo; sin nada pendiente no hay número (spec 067, 2026-12-20).
- «Cobros» del super admin (specs 068, 069 y 081): una tarjeta grande con lo cobrado en el mes elegido y en los cinco anteriores; al lado, el
  dinero cobrado, por revisar, atrasado y por pagar, quién paga a tiempo y lo que se espera; debajo, una fila por cobro, que se filtra por su
  estado, y un panel con el comprobante y la decisión. Con el mes actual sale todo lo pendiente, también lo de meses anteriores; con uno
  pasado, sólo lo suyo. «Cobrado» va por la fecha en que se confirmó. «Confirmar pago» no pide otra ventana. Las fotos se ven en el panel; los
  PDF, en otra pestaña. Sin nada por revisar, atrasado ni por pagar dice «Todo al día». En el mes actual salen los «Próximos cobros»: cada
  negocio que se cobra, su próximo día de pago y el monto esperado, con la misma cuenta que el cobro y el email de aviso.
- «Primeros pasos» (spec 082, 2026-12-30): un negocio nuevo ve en Inicio, hasta que los completa o los oculta, cuatro pasos que se marcan solos:
  el logo, un servicio con precio, compartir el enlace y la primera cita. Los ven el propietario y los administradores. Si pasan los días que
  elige el super admin (3, al empezar) sin ninguna cita, él recibe un solo aviso y el negocio sale en «Por resolver»; le escribe él por WhatsApp,
  con el mensaje ya escrito: Agenda360 nunca le escribe solo.
- Inicio empieza por «Hoy» (spec 082): la siguiente cita y lo que pide atención, lo más urgente primero. Reportes va en pestañas (Resumen,
  Demanda, Pacientes y Equipo); lo que se imprime sale completo.
- El Resumen del super admin es un «Centro de control» (spec 080, 2026-12-29): arriba, «Por resolver» (lo mismo que los números
  del menú y, además, lo que esté en rojo en el sistema; sin nada, «Todo al día»); después, las cifras del mes con su mini gráfica, la
  tarjeta grande con el degradado del panel para el día a día, lo cobrado en seis meses (como «Cobrado» en Cobros) y el próximo cobro, las
  citas por negocio, los planes, las oportunidades con los prospectos de hoy, y la salud del sistema en una sola tarjeta. Los
  prospectos se leen aparte, como mucho cada 10 minutos: el Resumen nunca espera por la hoja de Google.
- Los módulos del super admin siguen el estilo del Resumen (spec 081, 2026-12-29): arriba, las cifras con su cambio y su mini gráfica; después,
  las gráficas, y al final la lista. Una cifra sin historia lleva qué parte es, no una curva inventada. «Negocios» suma las mensualidades de los
  activos y abre en lista. En «Prospectos», las gráficas salen de la hoja o del Excel, sin guardar nada, y el dueño elige en «Configurar» qué
  estados cuentan como respuesta. En «Usuarios» se anota cuántas cuentas de los negocios entran cada día, nunca cuáles. En la analítica, la tarjeta grande lleva las citas o los ingresos de cada día, que prepara el cron con la foto.
  «Actividad» y «WhatsApp» muestran sólo cuántos por día, nunca de quién. La lista de «Actividad» es una línea de tiempo: el ícono dice qué fue y
  el color, si pide atención (ámbar), falló (rojo) o entró un pago o volvió un servicio (verde). «Configuración» va por partes, cada una con su dirección, y «General»
  empieza con el «Estado de la plataforma»: lo que falta, en ámbar y con el enlace a donde se arregla. «Base de datos» dice primero cuánto
  ocupa, cuándo se llenaría y qué hacer; lo técnico, en «Ver el detalle técnico».
- Los filtros de las listas del super admin van en una línea, junto al buscador, con selectores: no filas de botones con su número. Los nombres
  de los negocios se leen enteros, en dos líneas si hace falta (2026-12-29).
- La analítica de /admin (spec 016) sólo la ve el super admin, sólo con cifras por negocio (nunca
  datos de pacientes), y se prepara una vez al día con el cron, fuera de Vercel (2026-10-15). Sólo
  salen los negocios activos: un suspendido no está ni en las cifras ni en los totales, y si se suspende
  después de prepararla, sale al momento (2026-11-10). Las tarjetas de «Crecimiento del mes» del Resumen
  abren su detalle por negocio (spec 042, 2026-11-11), con la misma regla: sólo cifras, nunca pacientes ni
  citas sueltas; quiénes son se ve en el modo soporte. Ahí cuentan también los suspendidos, con su marca,
  porque la tarjeta los cuenta.
- La analítica también se ve por mes (spec 057, 2026-12-07): el selector «Mes» al lado de 30 y 90 días, y la
  pestaña «Mes a mes» con los últimos 12 meses de la plataforma. Cada mes tiene su foto, que prepara el cron
  como las de 30 y 90 días: cada mañana el mes en curso (desde el día 2, hasta ayer, frente a los mismos días
  del anterior) y el anterior, y los meses pasados que falten, solos. Las fotos de los meses no se borran, y al
  volver a preparar un mes no bajan las cifras que salen de registros que se borran con el tiempo (la campana,
  la actividad): se avisa cuando faltan. Un negocio suspendido sale también de los meses pasados al leerlos. La
  salud y las ventas son de hoy: con un mes, se muestran las de 30 días con su aviso.
- El Resumen de la analítica (specs 084 y 085, 2027-01-01) lleva los pacientes y los ingresos: los pacientes registrados, los atendidos, los que han
  vuelto y lo ganado por cita, de todos los negocios o de uno, desde el inicio o en el periodo de la página. Sólo cuentas por negocio, nunca
  quién es cada paciente. «Ganado» es el precio de las citas atendidas del negocio, no lo que paga a Agenda360. La prepara el cron con la foto.
- El informe mensual (spec 040, 2026-11-10): el día 1, desde las 8:00 de su hora, el propietario de cada
  negocio activo con citas el mes anterior recibe por email el resumen de ese mes: citas, reservas online,
  recordatorios, confirmaciones, cancelaciones con tiempo, pacientes nuevos, comprobantes, ingresos
  estimados y la comparación con el mes de antes. Sólo cifras reales del negocio, contadas como la
  analítica: nunca datos de pacientes, planes, precios de Agenda360 ni cifras estimadas. Sale una vez por
  mes (hasta el día 7 si el cron no pudo pasar el 1) y lo envía el cron de GitHub. Otro día del mes, el
  del mes anterior se puede enviar a mano desde Actions («Run workflow» con su casilla), también una sola
  vez (2026-11-10). Viene encendido y sólo el propietario lo apaga, en Configuración → Notificaciones.
- La pantalla «Base de datos» de /admin (spec 024) sólo la ve el super admin principal, con la
  verificación en dos pasos y un límite de peticiones; sólo muestra nombres de tablas, tamaños y
  cifras (las consultas sin valores), nunca datos de filas. Su historial lo guarda el cron una vez
  al día (2026-10-18).
- Una cita Completada queda fija: no cambia de estado ni de datos (salvo el pago, los comprobantes y
  las notas), y sólo el propietario la corrige, con un motivo que queda en la actividad. Ninguna cita
  vuelve a Pendiente; No asistió y Cancelada se pueden cambiar (2026-10-16).
- Las citas del panel (y sus series) nacen Confirmadas; sólo las reservas online nacen Pendientes,
  porque el negocio todavía las tiene que confirmar (2026-10-17).
- El motivo de la cancelación (spec 058, 2026-12-09): el equipo no cancela una cita sin elegir un motivo de su
  lista («El paciente avisó que no puede», «El profesional no puede atender», «Se cambió a otra fecha» u «Otro»),
  sea desde la ficha, «ésta y las siguientes», el formulario, «Por cerrar» o la corrección de una completada; la API
  rechaza la cancelación sin motivo y pide actualizar la página. Desde «Tu cita» el paciente puede decir el suyo o
  no («No puedo ir a esa hora», «Prefiero otra fecha», «Ya no la necesito» u «Otro»), y cancela igual. Las dos
  listas son fijas: ningún negocio las cambia. A cualquiera se le suma una nota de hasta 300 caracteres. Son
  internos: la ficha muestra el motivo, la nota, quién canceló y cuándo, y la actividad registra el motivo. Si la
  cita deja de estar cancelada se quitan de ella, y las canceladas antes de la spec no muestran nada en su lugar.
- En la portada no hay testimonios, cifras ni precios inventados. Un testimonio sólo sale con el permiso
  de quien lo da, y las integraciones que se muestran son sólo las reales, con iconos propios y sin logos
  de marcas (spec 032, 2026-10-22).
- La portada es el «Panel de marca» (spec 043, 2026-11-11): el bloque tomate con la agenda de la semana de
  ejemplo y, debajo, «Hecho para», las funciones, «Tus datos», las preguntas y el cierre. Ella y las páginas
  por especialidad usan una sola familia de letra (Schibsted Grotesk), sin mayúsculas espaciadas, letra
  monoespaciada ni palabras sueltas en cursiva, con un solo movimiento al cargar y las ilustraciones quietas.
  Lo comprueba `npm run check:landing`.
- Las páginas por especialidad (/psicologos, /fisioterapeutas y /odontologos, spec 041, 2026-11-10) siguen
  las mismas reglas que la portada: sólo funciones que existen, sin testimonios, cifras ni precios
  inventados, sin nombres de clientes, sin planes ni precios, sin la LOPDP y sin funciones paradas. Cada
  una tiene su título y su descripción para Google y para la vista previa al compartirla, y lo comprueba
  `npm run check:specialties`.
- La marca de Agenda360 es tomate (#c2410c) con un durazno suave de resaltado: el logo y el icono, la
  portada y el login, el panel por defecto y los emails. Una sola gama: el botón principal de la portada
  es el principal de la marca, sin otro color aparte. Los negocios y los super admin con colores propios
  no cambian; el azul de antes queda como la paleta «Azul clásico» (spec 033, 2026-10-22).
- Las páginas de los pacientes (reservas, pago y cita) llevan siempre «Agenda online con Agenda360 ·
  ¿Eres profesional? Crea tu agenda»; ningún negocio lo oculta. Con el registro público cerrado, la
  portada lleva al WhatsApp del dueño (o a su email de soporte), con el negocio de origen en el
  mensaje (2026-10-18).
- Programa de referidos: cada negocio tiene su enlace. Por cada negocio recomendado que sigue activo
  a los 30 días, quien lo recomendó paga $1,50 menos en su siguiente mensualidad, una sola vez. El
  super admin anota «Recomendado por». Con mensualidad (spec 029), el descuento se resta solo del
  siguiente cobro y queda aplicado al pagarse; sin mensualidad, el super admin lo marca a mano. Todo
  queda en la actividad (2026-10-18, 2026-10-20).
- Recordatorios de cita por WhatsApp (spec 060, decisión del dueño del 2026-12-09): salen de un número
  aparte de Agenda360, con Evolution API, sólo en los negocios que habilita el super admin y sólo a los
  pacientes que lo aceptan (la casilla de la reserva online o la marca del equipo en la ficha, cuando el
  paciente lo pide). Siguen las reglas de tiempo del email, que sale igual; el texto no dice el servicio,
  el precio, las notas ni nada clínico. «BAJA» quita el consentimiento en todos los negocios; el número no
  lee los mensajes y responde una vez al día con el contacto del negocio. Es la única excepción a no
  enviar WhatsApp automáticos: los demás avisos siguen con el mensaje ya escrito que envía el equipo.
- Avisos de la agenda por WhatsApp al equipo (spec 071, pedido del dueño del 2026-12-22): desde un chip
  aparte de Agenda360, vinculado como dispositivo desde el panel del super admin, sólo en los negocios que
  él habilita. Al profesional le llegan los mismos avisos que por Telegram, la agenda de la mañana y un
  recordatorio 1 hora antes de cada cita, en el celular del usuario de su agenda o, si no tiene, en el
  teléfono del negocio. El paciente va a medias, como en Telegram. «BAJA» los corta y «ALTA» los vuelve a
  activar. Es la segunda excepción a no enviar WhatsApp automáticos, y sólo al equipo, nunca a pacientes.
- El cierre del día por WhatsApp (spec 077, pedido del dueño del 2026-12-23): en esos mismos negocios, al
  terminar la jornada de cada profesional le llegan sus citas de hoy sin marcar, con botones dentro del chat
  («Asistió», «Asistió, no pagó», «No asistió»); nunca una página ni una encuesta. «Asistió» completa la cita y la
  da por pagada; «Asistió, no pagó» la completa con el pago pendiente. También vale responder «sí», «no pagó» o
  «no». Sólo cuenta lo que llega del número de esa agenda, y al paciente no se le escribe.

### IV. Se comprueba en local, nunca en producción

- Toda prueba se hace en local: `npm run dev:local` (API + PostgreSQL propio con datos demo) y el
  front con `npm run dev`. Nunca en Vercel ni contra la base de producción.
- Backend: `npm test` (PostgreSQL desechable), `npm run typecheck` y `npm run check:modules` deben pasar. Vercel compila con
  `@vercel/express` y los errores de tipos son fatales: si se tocan tipos de librerías, se
  comprueba con ese builder en local.
- Front: `npm run build` y `npm run lint` deben pasar.
- Cambios de interfaz: se revisan en un navegador real, también a 390 px de ancho (iPhone, motor de
  Safari), sin desplazamiento horizontal.
- Además, GitHub Actions (spec 045, flujo «Pruebas») corre en cada PR a `dev` o `main` y en cada subida
  a `dev`: en el backend, `typecheck`, `check:modules` y `npm test`; en el front, `build`, `lint` y todas las `check:*`.
  Sin secretos ni la base de producción; también en los PR de Dependabot, que el dueño del producto
  sigue fusionando él. `main` exige que «Comprobar» pase (regla de GitHub). Las pruebas no dependen del
  día ni de la hora del equipo (2026-11-12).

### V. Una sola fuente para el código compartido

Tipos, validaciones, constantes y plantillas de email se editan sólo en agenda-front
(`src/types`, `src/lib/{email,validations,constants}`) y se copian al backend con
`npm run sync:shared`. Nunca se edita la copia de `agenda-backend/src/shared`.

### VI. Sencillo y barato de operar

- Vercel Hobby tiene un tope de CPU: lo que pueda esperar (recordatorios, reintentos, limpieza,
  avisos por ntfy) lo hace el cron de GitHub Actions, no la API.
- Se cuida el arranque en frío (p. ej. importar `date-fns/format`, no el paquete entero).
- Los avisos de errores (spec 044): la API los envía a Sentry sin librería (no alarga el arranque) y sólo
  cuando hay un error; la web descarga Sentry sólo con el primer error. El cron y la copia siguen avisando
  por ntfy y healthchecks.io.
- No se añaden servicios externos ni de pago sin aprobación; si se añade uno, se permite en la CSP
  de `vercel.json` del front.
- Los recordatorios por WhatsApp (spec 060) usan Evolution API en una máquina Always Free de Oracle Cloud,
  con su PostgreSQL, Redis y Caddy en Docker (`infra/whatsapp/` del backend). Los envía el cron de
  GitHub Actions, espaciados y con un tope diario. Son los únicos servicios aprobados para WhatsApp: ni la
  API oficial de Meta ni otro proveedor de pago.
- Los avisos por WhatsApp al equipo (spec 071) usan Baileys (versión fija) desde el cron de GitHub Actions,
  sin servidor encendido: cada pasada se conecta, envía y se desconecta; sólo se queda conectado, dentro del mismo
  trabajo, mientras espera las respuestas del cierre del día (spec 077). La sesión va cifrada en la base
  con `WHATSAPP_SESSION_KEY`, que sólo tiene el cron. El dueño acepta que el chip se pueda bloquear: por eso
  es un número aparte (2026-12-22).
- Se prefiere lo que ya existe en el proyecto antes que una dependencia nueva.
- La API publicada tiene un tiempo máximo hacia la base (spec 082): 8 s para conectar y 15 s por consulta, contados por el propio proceso, nunca
  con un `SET` de sesión. Si se pasa, responde un 503 y cierra esa conexión. El cron no lo lleva.

### VII. Diseño coherente, accesible y para el celular

- Letra Geist Mono en todo (desde el 2026-11-16); sólo el nombre del logotipo en Geist. Estilo SaaS: lienzo
  `--canvas`, tarjetas, degradado del tomate al tono del durazno de la marca.
- Dos modos, claro y oscuro: cada persona elige el suyo en su cuenta (Claro, Oscuro o Automático,
  por defecto Automático) y las páginas de los pacientes siguen a su aparato. Los dos salen de los
  mismos colores del negocio o del super admin, con contraste AA. Los emails, lo impreso, el QR y
  los archivos siguen claros (2026-10-16).
- Los colores salen de los tokens del tema (`--ink`, `--primary`, `--accent`…): cada negocio, y
  cada super admin para su panel, personaliza los suyos, así que no se fijan colores que ignoren la
  marca ni el modo.
- Primero el celular: las cuadrículas llevan `grid-cols-1` de base y nada se sale de la pantalla. En el celular las
  listas y las tablas van en tarjetas: una tabla lleva `table-cards` y cada celda su `data-label` (2026-12-29).
- En el panel de un negocio (spec 083, 2026-12-30), Clientes, Servicios y Profesionales salen en tarjetas y cada persona puede pasarlos a lista,
  también en el celular; su navegador lo recuerda. En el celular hay una barra abajo con Inicio, Agenda, «+» (cita nueva), Clientes y «Más»;
  los filtros y las acciones menos usadas van en un botón. Inicio cabe en una vista: no repite las mismas citas en varias tarjetas.
- Accesible: cada campo con su etiqueta, foco visible, contraste suficiente, `prefers-reduced-motion`
  respetado y textos que tengan sentido con lector de pantalla.
- La página de reservas es la «Cabecera de marca» (spec 055, 2026-12-02): una franja ancha del color del
  negocio (`--hero`, con su texto a 4,5:1 también en el oscuro) con la tarjeta de la reserva y «Tu reserva»
  montadas encima; los pasos como círculos numerados unidos por una línea que se llena al avanzar; cada servicio
  con su próxima hora libre, calculada en el navegador con las mismas reglas que los horarios; «Tu reserva» como
  un talón. Las animaciones son sólo de CSS, cortas, responden a lo que hace el paciente y se apagan con
  `prefers-reduced-motion`.
- El menú del panel de un negocio lleva su logo en lugar del calendario de Agenda360 (spec 056, 2026-12-03), entero
  sobre una placa blanca en un hueco fijo, con «Agenda360» al lado; sin logo, el calendario. /admin sigue con el
  calendario.
- Las gráficas (spec 057, 2026-12-07) van en una sola gama: el color del panel y sus tonos (la misma tinta, otra
  claridad, con 2:1 o más sobre la tarjeta) y grises para el periodo anterior y «Otros». Los únicos colores aparte
  son los que ya significan algo, como los de la salud. Un pastel tiene como mucho 5 partes y «Otros». Cada gráfica
  tiene su frase para los lectores de pantalla, su ayuda con las cifras exactas y «Ver como tabla»; alto fijo y, al
  cambiar de periodo, la anterior queda hasta que llega la nueva. Desde el 2026-12-30, a pedido del dueño, todas las gráficas se animan al
  abrir la página, también las del negocio (`src/lib/chart-motion.ts`).
- La analítica del super admin tiene tres secciones (spec 085, 2027-01-01, a pedido del dueño): «Resumen», «Negocios» y «Salud y uso». El Resumen
  es el «Pulso»: siempre en el oscuro de la paleta del panel, una sola gráfica grande que dibuja la cifra que se toca, acumulada día por día, y
  lo demás debajo, sin cajas. «Negocios» y «Salud y uso» siguen como «Tablero compacto» (specs 066 y 081), con las cifras clave en «Negocios» y
  tarjetas de la misma altura en cada fila, sin donas. Al abrir una pestaña las gráficas se mueven
  (las barras crecen desde su base y el panel entra con un fundido) y las cifras clave cuentan hasta su valor. Desde la spec 082 (2026-12-30),
  a pedido del dueño, las tarjetas de todo el panel del super admin entran igual al abrir cada página. Todo en menos de un segundo, nada al
  filtrar, buscar u ordenar y nada con `prefers-reduced-motion`. «Ver como tabla» va sólo donde las cifras no se ven escritas ni en una tabla de la misma
  pestaña.

### VIII. Módulos con límites

- El código va por áreas del negocio, para que tocar una no tumbe las demás (spec 059, 2026-12-09). En el backend,
  la base común (`src/core`) y un módulo por área (`src/modules/<módulo>`); en el front, un módulo por área en
  `src/features/<módulo>`. El mapa de cada repo está en `docs/arquitectura.md`.
- La base común no usa ningún módulo.
- Cada módulo ofrece a los demás sólo lo que exporta su `index.ts` (su puerta pública), que empieza con un
  comentario: qué hace, qué ofrece y de qué depende. Exporta con nombre, sin `export *`. Lo demás es interno; las
  pruebas sí pueden usarlo.
- Los módulos no se necesitan entre sí en círculo. Un ciclo se corta moviendo la pieza que lo causa; si no se puede,
  se justifica en `docs/arquitectura.md`.
- Ningún archivo de código pasa de 800 líneas: se parte por tema (las excepciones, en el mapa).
- El código nuevo va en el módulo de su área; si el área no tiene, se crea uno.
- Lo comprueba `npm run check:modules` en cada PR: en modo informe mientras dura la reorganización y obligatorio al
  terminarla.
- Una reorganización no cambia lo que hace la app (rutas, respuestas, base de datos, pantallas ni textos) y no va
  mezclada con funciones nuevas.

## Restricciones técnicas y de seguridad

- Backend: Express 5 + PostgreSQL (Supabase, pooler). Node ejecuta `.ts` directamente.
- Front: React + Vite + TanStack Query + Tailwind v4 + shadcn/Radix; PWA con service worker.
- Despliegue: los dos repos en Vercel; sólo se publica la rama `main`.
- Emails: el envío respeta el cupo diario de la cuenta de Gmail con tres niveles de prioridad
  (equipo, paciente, negocio); lo que no cabe espera en la cola, nunca se descarta (2026-10-15).
- Migraciones: archivos numerados en `agenda-backend/src/db/migrations`. El dueño del producto las
  aplica en Supabase (`npm run db:migrate`) **antes** de publicar el código que las usa; el plan
  siempre lo dice como paso aparte.
- Emails por Gmail con cola en la tabla `notifications`; los secretos (contraseñas) no quedan en el
  registro de emails.
- Avisos en el celular con Web Push y claves VAPID propias (`VAPID_PUBLIC_KEY`,
  `VAPID_PRIVATE_KEY`) en Vercel, Lambda y los secretos de GitHub. Sin ellas la API arranca igual y
  no hay avisos. Sólo se envían a los servicios de avisos de los navegadores (Google, Apple, Mozilla
  y Microsoft).
- Avisos de errores a Sentry (spec 044): `SENTRY_DSN` en el backend (Vercel y Lambda); `VITE_SENTRY_DSN`,
  `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` y `SENTRY_PROJECT` en el front (Vercel). Los mapas de código se suben a
  Sentry al compilar y nunca se publican. Sin esas variables no se envía nada.
- Seguridad vigente: bloqueo de login por intentos (contado antes de comprobar, exacto también con
  intentos simultáneos), CAPTCHA (Turnstile) en reservas y registro, registros de auditoría no
  editables, cabeceras y CSP en `vercel.json`, la IP del proxy firmada con caducidad y el secreto
  de la verificación en dos pasos cifrado. En la nube la API no arranca si falta algo que la protege
  (claves del CAPTCHA, `PROXY_SECRET`, TLS a la base, `TWO_FACTOR_KEY`).
- La beta (`agenda-beta`, datos de prueba, sin git) no sigue este flujo: si un cambio debe pasar
  también a la beta, el plan lo dice.

## Flujo de trabajo (SDD)

Las funciones nuevas y los cambios grandes siguen Spec Kit:

1. `/speckit-specify`: qué se quiere y por qué, con criterios de aceptación, sin código. El dueño
   del producto la aprueba.
2. `/speckit-clarify` si quedan dudas.
3. `/speckit-plan`: archivos, tablas, migración, repos afectados y comprobación contra esta
   constitución. El dueño del producto lo aprueba antes de escribir código.
4. `/speckit-tasks` (y `/speckit-analyze` si el cambio es grande).
5. `/speckit-implement`, y `/speckit-converge` para cerrar lo que falte.
6. `/speckit-reporte`: el reporte final (`reporte.md`) con lo entregado, la comprobación de cada
   requisito con su prueba, los cambios respecto al plan, los commits y cómo publicarlo. Una
   función no está terminada sin su reporte.

Reglas del flujo:

- Cada spec vive en `specs/NNN-nombre/` del repo que toca. Si toca los dos, vive en el repo del
  cambio principal (el backend si hay migración o API nueva) y el plan nombra los archivos del otro
  repo.
- Arreglos pequeños y directos (un error, un texto, un estilo puntual) no necesitan spec.
- Se trabaja en la rama `dev` (sin rama por función). Publicar es un PR `dev` → `main`, sólo
  cuando el dueño del producto lo pide.
- La descripción de cada PR a `main` nombra las funciones que incluye con el enlace a su
  `reporte.md` y avisa si hay migración. Al fusionarse, el reporte pasa a "Publicada" con la fecha
  y el número de PR.
- No se usan ramas por función ni issues de GitHub: el avance se sigue en `tasks.md` y el cierre
  en `reporte.md`.
- Los commits y PR no llevan firma de herramientas de IA (sin `Co-Authored-By`).
- Los comandos que se le pasan al dueño del producto van sin comentarios `#`.
- Los servidores de prueba se detienen por puerto o PID, nunca por patrón; los puertos 4000, 5173
  y 3000 son los del dueño del producto y no se tocan.

## Gobierno

- Esta constitución manda sobre los hábitos y las plantillas. Cada `plan.md` incluye la
  comprobación contra ella y justifica cualquier excepción.
- Sólo el dueño del producto la cambia. Un cambio se aplica en los dos repos a la vez y sube la
  versión: MAYOR si se quita o redefine un principio, MENOR si se añade o amplía, PARCHE si sólo se
  aclara la redacción.
- Las decisiones de producto nuevas (principio III) se añaden aquí cuando se toman.

**Versión**: 1.87.0 | **Ratificada**: 2026-10-13 | **Última modificación**: 2027-01-01
