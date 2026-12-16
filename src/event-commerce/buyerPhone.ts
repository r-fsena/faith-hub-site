/** Normalize the account's required mobile number; never creates a church member. */
export function normalizeBuyerPhone(value: string): string {
  const input = value.trim();
  if (!input) throw new Error('Informe seu celular para criar a conta.');
  const invalid = () => new Error('Informe um celular válido: no Brasil, use DDD e os 9 dígitos do celular; para outro país, comece com + e o código do país.');
  if (input.length > 40 || !/^[+\d\s().-]+$/.test(input)) throw invalid();
  let normalized = input.replace(/[\s().-]/g, '');
  if (!normalized.startsWith('+')) {
    if (/^[1-9]\d9\d{8}$/.test(normalized)) normalized = `+55${normalized}`;
    else if (/^55[1-9]\d9\d{8}$/.test(normalized)) normalized = `+${normalized}`;
    else throw invalid();
  }
  if (!/^\+[1-9]\d{6,14}$/.test(normalized)) throw invalid();
  if (normalized.startsWith('+55') && !/^\+55[1-9]\d9\d{8}$/.test(normalized)) throw invalid();
  return normalized;
}
