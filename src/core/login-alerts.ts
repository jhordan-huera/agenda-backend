/**
 * Intentos fallidos de inicio de sesión de una cuenta, en la última hora, que cuentan como alerta. Uno solo para la
 * alerta del cron (jobs/scheduled-tasks.ts) y el panel «Salud» del super admin (admin-service.ts): así no quedan
 * distintos (spec 070).
 */
export const LOGIN_ALERT_ATTEMPTS = 10;
