import { getPairingTokenFromUrl } from "@t3tools/shared/remote";

/** The address and code in a pairing link, whether it points at a computer or at app.t3.codes. */
export function parsePairingLink(
  input: string,
): { readonly host: string; readonly pairingCode: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(
      /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//u.test(trimmed) || trimmed.startsWith("//")
        ? trimmed
        : `https://${trimmed}`,
      window.location.origin,
    );
    const pairingCode = getPairingTokenFromUrl(url)?.trim();
    if (!pairingCode) return null;
    return { host: url.searchParams.get("host")?.trim() || url.origin, pairingCode };
  } catch {
    return null;
  }
}
