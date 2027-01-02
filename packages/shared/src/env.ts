/**
 * Environment variable compatibility helper.
 * Prefers CODERECALL_* variables, falling back to legacy NORESCAN_* during migration.
 * Never logs credential or passphrase values.
 */
export function getEnv(name: string, legacyName?: string): string | undefined {
  const primary = process.env[name];
  if (primary !== undefined && primary !== '') return primary;
  if (legacyName) {
    const legacy = process.env[legacyName];
    if (legacy !== undefined && legacy !== '') return legacy;
  }
  return undefined;
}

export const ENV_MAPPINGS = [
  ['CODERECALL_HOME', 'NORESCAN_HOME'],
  ['CODERECALL_TOKEN', 'NORESCAN_TOKEN'],
  ['CODERECALL_PROJECT', 'NORESCAN_PROJECT'],
  ['CODERECALL_BACKUP_PASSPHRASE', 'NORESCAN_BACKUP_PASSPHRASE'],
  ['CODERECALL_BACKUP_KEYRING', 'NORESCAN_BACKUP_KEYRING'],
  ['CODERECALL_SUPABASE_URL', 'NORESCAN_SUPABASE_URL'],
  ['CODERECALL_SUPABASE_PUBLISHABLE_KEY', 'NORESCAN_SUPABASE_PUBLISHABLE_KEY'],
] as const;
