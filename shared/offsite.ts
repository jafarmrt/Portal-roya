// The encrypted copy of the backups outside the server, as the server page shows it.

export interface OffsiteStatus {
  configured: boolean;
  /** Where the copies go: a folder, or a storage set up in rclone. Never a password. */
  place: string;
  /** Why the settings in .env cannot be used, if so. */
  problem: string | null;
  running: 'copy' | 'test' | null;
  lastCopy: { at: string; dbBytes: number; filesBytes: number } | null;
  lastError: { at: string; message: string } | null;
  lastTest: { at: string; ok: boolean; message: string } | null;
  keepDb: number;
  keepFiles: number;
  testDays: number;
}
