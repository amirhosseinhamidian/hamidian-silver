const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isDevelopmentPublicImage(
  source: unknown,
  base = process.env.NEXT_PUBLIC_HAMIDIAN_DEVELOPMENT_MEDIA_BASE_URL,
  development = process.env.NODE_ENV === 'development',
): boolean {
  if (
    !development ||
    !base ||
    typeof source !== 'string' ||
    /[\\\u0000-\u0020]/.test(source) ||
    /\/(?:\.|%2e){1,2}(?=\/|$)/i.test(source)
  ) {
    return false;
  }
  try {
    const origin = new URL(base);
    const image = new URL(source);
    const directory = origin.pathname.replace(/\/+$/, '');
    if (
      origin.protocol !== 'http:' ||
      !loopbackHosts.has(origin.hostname) ||
      directory !== '/media' ||
      origin.username ||
      origin.password ||
      origin.search ||
      origin.hash ||
      image.origin !== origin.origin ||
      image.username ||
      image.password ||
      image.search ||
      image.hash ||
      !image.pathname.startsWith(`${directory}/`)
    )
      return false;

    return image.pathname
      .slice(directory.length + 1)
      .split('/')
      .every((segment) => {
        const decoded = decodeURIComponent(segment);
        return (
          decoded.length > 0 && !decoded.startsWith('.') && !/[\\/%\u0000-\u001f]/.test(decoded)
        );
      });
  } catch {
    return false;
  }
}
