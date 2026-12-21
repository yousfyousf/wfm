/** A request may reach a cloud OCR provider only with an explicit per-photo opt-in. */
export function hasCloudOcrConsent(body: unknown): boolean {
  return Boolean(
    body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      (body as Record<string, unknown>).cloudConsent === true,
  );
}
