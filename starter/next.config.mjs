import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
	images: {
		// Allow Appwrite storage domains for next/image optimization
		remotePatterns: [
			{
				protocol: 'https',
				hostname: '*.cloud.appwrite.io',
				pathname: '/v1/storage/**',
			},
			{
				protocol: 'https',
				hostname: 'cloud.appwrite.io',
				pathname: '/v1/storage/**',
			},
			{
				protocol: 'http',
				hostname: 'localhost',
				pathname: '/v1/storage/**',
			},
		],
	},
	// Keep tracing scoped to this app directory to avoid workspace-root auto-detection warnings.
	outputFileTracingRoot: __dirname,
	// Ensure README.md is bundled for the docs wiki page in production (e.g., Appwrite hosting).
	outputFileTracingIncludes: {
		'/docs': ['./README.md'],
	},
};

export default nextConfig;
