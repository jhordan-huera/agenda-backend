# Lista de calidad de la spec: Recordatorios por WhatsApp para todos, y la cita como evento de WhatsApp

**Para qué**: comprobar que la spec está completa antes del plan
**Creada**: 2026-12-09
**Spec**: [spec.md](../spec.md)

## Contenido

- [x] Sin detalles de implementación (lenguajes, frameworks, APIs)
- [x] Centrada en lo que gana el usuario y el negocio
- [x] Escrita para el dueño del producto, no para programadores
- [x] Todas las secciones obligatorias completas

## Requisitos

- [x] No quedan marcas [NEEDS CLARIFICATION]
- [x] Los requisitos se pueden probar y no son ambiguos
- [x] Los criterios de éxito se pueden medir
- [x] Los criterios de éxito no dependen de una tecnología
- [x] Están todos los escenarios de aceptación
- [x] Están los casos límite
- [x] El alcance está acotado (lo que queda fuera, en «Supuestos»)
- [x] Están las dependencias y los supuestos

## Lista para el plan

- [x] Cada requisito tiene su criterio de aceptación
- [x] Las historias cubren los caminos principales
- [x] La función cumple los resultados medibles de los criterios de éxito
- [x] No se filtran detalles de implementación

## Notas

- Las dos preguntas las respondió el dueño el 2026-12-09: el evento sale junto al recordatorio, en la misma pasada
  (RF-010), y las respuestas avisan al negocio: «Asistiré» deja la marca «Confirmada por el paciente» y «No asistiré»
  avisa al consultorio sin cancelar la cita (RF-014 a RF-017).
- La spec nombra el cron, ntfy, Evolution API y la librería que usa por dentro porque son partes ya conocidas del
  sistema o decisiones del dueño (como en la 060), no elecciones de implementación. Cómo se envía el evento lo decide
  el plan.
- La fecha y la hora escritas en el texto y en el evento (RF-004 y RF-005) son un pedido del dueño del 2026-12-09,
  después de ver el evento de prueba.
