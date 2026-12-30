/**
 * Normaliza un documento (DNI/cédula): deja solo dígitos.
 * Ej: "30.111.222" -> "30111222"
 */
export function normalizarDni(raw: string): string {
  return raw.replace(/\D/g, '');
}

/**
 * Normaliza un teléfono para WhatsApp (formato compacto estilo E.164).
 * Conserva un `+` inicial si estaba presente y elimina espacios/guiones/paréntesis.
 * Ej: "+54 9 11 (5555)-6666" -> "+5491155556666"
 */
export function normalizarTelefono(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

/**
 * Verifica que una fecha `YYYY-MM-DD` sea real y no sea futura (UTC).
 */
export function esFechaCalendarioValidaNoFutura(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [y, m, d] = fecha.split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    return false;
  }
  const today = new Date().toISOString().slice(0, 10);
  return fecha <= today;
}
