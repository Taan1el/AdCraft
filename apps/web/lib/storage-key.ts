// Assemble the Supabase Storage object key for an uploaded creative.
//
// The FIRST path segment MUST be the owner's user id: the `ads` bucket's
// row-level-security policy authorizes every read and write by matching that
// leading folder against auth.uid() (see supabase/ storage policies). A key
// that did not start with `${userId}/` would be refused by RLS or — worse —
// address another user's namespace, so this layout is a security boundary, not
// a cosmetic one. The millisecond timestamp plus a short random suffix keep
// several uploads from the same user in the same millisecond collision-
// resistant.
//
// `ext` is the already-derived, validated extension from imageExtension(); it
// is passed in rather than computed here so this module stays import-free (no
// Supabase client, no cross-lib runtime import) and the RLS-critical layout can
// be unit-tested in isolation — the same runtime-self-contained shape the other
// unit-tested lib modules keep.
export function buildStorageObjectKey(
  userId: string,
  ext: string,
  now: number = Date.now(),
  randomSuffix: string = Math.random().toString(36).slice(2, 8),
): string {
  return `${userId}/${now}-${randomSuffix}.${ext}`;
}
