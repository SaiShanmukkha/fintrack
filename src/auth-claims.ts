export const authSessionMaxAgeSeconds = 8 * 60 * 60;

export function isAuthSessionExpired(authenticatedAt: unknown, nowSeconds = Date.now() / 1000) {
  return (
    typeof authenticatedAt !== 'number' ||
    !Number.isFinite(authenticatedAt) ||
    nowSeconds >= authenticatedAt + authSessionMaxAgeSeconds
  );
}
