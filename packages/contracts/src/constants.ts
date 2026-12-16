// Constants fixed in code, not settings (FR-SET-02).

/** Length of one extension in minutes (BR-E-01). */
export const EXTENSION_MINUTES = 15;

/** Maximum number of extensions per interview (BR-E-02). */
export const MAX_EXTENSIONS = 2;

/** The only valid values of `extension.seq`; mirrored by a database CHECK constraint. */
export const EXTENSION_SEQUENCE = [1, 2] as const;
