export class ValidationError extends Error {
  public readonly statusCode = 400;
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Validates and cleans a file or folder name against path traversal and control bytes.
 */
export function validateEntryName(rawName: string, kind: 'file' | 'folder' = 'file'): string {
  if (typeof rawName !== 'string') {
    throw new ValidationError('INVALID_NAME', `Invalid ${kind} name`);
  }
  const trimmed = rawName.trim();
  if (trimmed.length === 0 || trimmed.length > 255) {
    throw new ValidationError('INVALID_NAME', `${kind} name must be between 1 and 255 characters`);
  }
  if (trimmed === '.' || trimmed === '..') {
    throw new ValidationError('PATH_TRAVERSAL', `${kind} name cannot be "." or ".."`);
  }
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
    throw new ValidationError('PATH_TRAVERSAL', `${kind} name cannot contain slashes or null bytes`);
  }
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed.charCodeAt(i) < 32) {
      throw new ValidationError('INVALID_NAME', `${kind} name contains invalid control characters`);
    }
  }
  return trimmed;
}

/**
 * Validates a relative ZIP entry path before adding to an archive (NFR-02).
 */
export function assertSafeZipRelativePath(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalized.split('/');
  if (segments.length === 0 || normalized.length === 0) {
    throw new ValidationError('INVALID_ZIP_PATH', 'ZIP path cannot be empty');
  }
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.includes(':') || seg.includes('\0')) {
      throw new ValidationError('INVALID_ZIP_PATH', `Unsafe ZIP entry path rejected: ${relPath}`);
    }
  }
  return segments.join('/');
}

/**
 * Produces a safe Content-Disposition header value for binary downloads.
 */
export function buildContentDisposition(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
