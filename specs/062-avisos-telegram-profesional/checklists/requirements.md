# Lista de calidad de la especificación: Avisos al profesional por Telegram

**Para qué**: comprobar que la spec está completa antes de pasar al plan
**Creada**: 2026-12-09
**Spec**: [spec.md](../spec.md)

## Contenido

- [x] Sin detalles de implementación (lenguajes, frameworks, APIs)
- [x] Centrada en el valor para el usuario y el negocio
- [x] Escrita para alguien que no programa
- [x] Todas las secciones obligatorias completas

## Requisitos

- [x] Sin marcas [NEEDS CLARIFICATION]
- [x] Requisitos comprobables y sin ambigüedad
- [x] Criterios de éxito medibles
- [x] Criterios de éxito sin tecnología
- [x] Escenarios de aceptación definidos
- [x] Casos límite identificados
- [x] Alcance delimitado (fase 2 y siguientes, fuera)
- [x] Dependencias y supuestos identificados

## Lista para el plan

- [x] Cada requisito tiene su escenario de aceptación
- [x] Las historias cubren los flujos principales: activar, avisos, calendario, agenda del día y comandos
- [x] La función cumple los resultados de los criterios de éxito
- [x] No se cuela implementación en la spec

## Notas

- Como en las specs 060 y 061, RF-018 y RF-021 nombran dónde viven los secretos y quién envía (la API y el cron),
  porque son reglas de la constitución (secretos fuera del repo, costo $0). No son decisiones de diseño.
- La spec deja escritos dos cambios a decisiones guardadas que tomó el dueño en esta conversación:
  - la suscripción para iPhone, parada desde la spec 027;
  - los avisos al celular para cada profesional, por Telegram.
- También aplica dos reglas de la constitución que en la prueba no se cumplían:
  - el paciente va a medias;
  - el motivo de la cancelación no sale.
