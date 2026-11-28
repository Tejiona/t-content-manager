// Secret obligatoire : aucune valeur de repli (le dépôt est public).
export function requireSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET not configured');
  return secret;
}
