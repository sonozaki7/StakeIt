const dev = process.env.NODE_ENV === 'development';

// The pages with the camera may talk to our own site and to nobody else. So even
// a mistake in our code, or in the library that finds the joints, cannot send
// pictures away. These pages are opened with a full page load, because a browser
// only reads this rule then.
const CAMERA_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  `connect-src 'self'${dev ? ' ws:' : ''}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // The app does not use next/image, and its optimizer has had serious holes.
  images: { unoptimized: true },
  headers: async () =>
    ['/count', '/p/:id/count'].map((source) => ({
      source,
      headers: [
        { key: 'Content-Security-Policy', value: CAMERA_POLICY },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
      ],
    })),
};

export default nextConfig;
