/**
 * Los números del WhatsApp del equipo (spec 071): siempre sólo dígitos con el código del país, como los pide WhatsApp.
 * Los que se escriben como en Ecuador («099 406 0930») pasan a «593994060930».
 */

const ECUADOR = "593";

/** El número en dígitos internacionales, o null si no parece un teléfono. */
export function normalizePhone(raw: string | null | undefined): string | null {
  const text = raw?.trim() ?? "";
  let digits = text.replace(/\D/g, "");
  if (!digits) return null;
  if (!text.startsWith("+")) {
    if (digits.startsWith("00")) digits = digits.slice(2);
    // 0 y el número de Ecuador (099…, 02…): se quita el 0 y va el código del país.
    else if (digits.startsWith("0")) digits = ECUADOR + digits.slice(1);
    // Un celular de Ecuador sin el 0 (99 406 0930).
    else if (digits.length === 9 && digits.startsWith("9")) digits = ECUADOR + digits;
  }
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** «+593 99 406 0930» (un celular de Ecuador, como se escribe allá); los de otro país, «+» y los dígitos. */
export function shownPhone(digits: string): string {
  const ecuador = /^593(9\d)(\d{3})(\d{4})$/.exec(digits);
  if (ecuador) return `+593 ${ecuador[1]} ${ecuador[2]} ${ecuador[3]}`;
  return digits ? `+${digits}` : "";
}

/** Para los registros y la actividad: «+593•••••••30» (el país y los dos últimos). Nunca el número entero. */
export function maskPhone(digits: string | null | undefined): string {
  if (!digits) return "sin número";
  return digits.length > 6 ? `+${digits.slice(0, 3)}${"•".repeat(digits.length - 5)}${digits.slice(-2)}` : "•••";
}
