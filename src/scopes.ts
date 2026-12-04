export const SCOPES_BY_ROLE: Record<string, readonly string[]> = {
  user: ['profile:read'],
  student: ['profile:read'],
  teacher: ['profile:read', 'courses:manage'],
  admin: ['profile:read', 'admin:users', 'admin:roles', 'admin:clients', 'audit:read'],
};

export function scopesForRole(role: string): string[] {
  return [...(SCOPES_BY_ROLE[role] ?? [])];
}
