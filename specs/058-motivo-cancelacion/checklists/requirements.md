# Lista de calidad de la especificación: El motivo de la cancelación de una cita

**Para qué**: comprobar que la spec está completa y clara antes del plan
**Creada**: 2026-12-08
**Spec**: [spec.md](../spec.md)

## Calidad del contenido

- [x] Sin detalles de implementación (lenguajes, frameworks, APIs)
- [x] Centrada en el valor para el negocio
- [x] Escrita para el dueño del producto, no para programadores
- [x] Todas las secciones obligatorias completas

## Requisitos completos

- [x] No quedan preguntas abiertas
- [x] Los requisitos se pueden probar y no son ambiguos
- [x] Los criterios de éxito se pueden medir
- [x] Los criterios de éxito no dependen de la tecnología
- [x] Todos los escenarios de aceptación están definidos
- [x] Los casos límite están identificados
- [x] El alcance está acotado
- [x] Las dependencias y los supuestos están identificados

## Lista para el plan

- [x] Cada requisito tiene criterios de aceptación claros
- [x] Los escenarios cubren los flujos principales
- [x] La función cumple los resultados medibles de los criterios de éxito
- [x] No se cuelan detalles de implementación en la spec

## Notas

- Sin preguntas abiertas. El dueño aprobó el 2026-12-08 («si, haz la spec con tus recomendaciones») las tres
  recomendaciones:
  - el motivo es obligatorio para el equipo;
  - es interno: no lo ve el paciente;
  - es opcional para el paciente en «Tu cita».
- Lo que se decidió sin preguntar, por ser lo razonable, va en la spec:
  - las dos listas de motivos (la del equipo y la del paciente);
  - «Otro» sin nota vale;
  - la nota de hasta 300 caracteres;
  - en la corrección, el texto que ya se pide se guarda como la nota;
  - el motivo se quita de la cita cuando deja de estar cancelada.
- Lo que dice el código sobre las formas de cancelar (revisado el 2026-12-08):
  - **la ficha de la cita:** cambio de estado, `PATCH …/appointments/:id/status`;
  - **«Cancelar ésta y las siguientes»:** `cancelFollowing`, spec 011;
  - **«Corregir estado»:** `correctStatus`, spec 020. Desde Atendida pasa a Confirmada, No asistió o Cancelada,
    con un motivo de 10 a 300 caracteres;
  - **el paciente desde «Tu cita»:** `cancelFromPatientLink`, spec 010.

  El tablero no deja llevar una cita a «No asistió / Canceladas», y «Cerrar todas» sólo acepta «completed». Una
  cita cancelada puede volver a Confirmada, Atendida o No asistió, pero no a Pendiente (`canChangeStatus`). En el
  panel no hay forma de borrar una cita.
- Se nombran la migración 063, la API, la letra y las comprobaciones porque son reglas y decisiones que ya existen.
  La migración va como paso aparte al publicar.
- Para el plan:
  - revisar si la edición completa de la cita (`PUT …/appointments/:id`) puede dejarla cancelada. Si puede, también
    debe exigir el motivo (RF-004);
  - el motivo se registra en la actividad con su prueba, como pide la regla «auditar todo».
