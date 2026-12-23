/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // The app does not use next/image, and its optimizer has had serious holes.
  images: { unoptimized: true },
};

export default nextConfig;
