const nextConfig = { output: 'standalone', webpack(config,{isServer}){if(!isServer){config.resolve.fallback={...config.resolve.fallback,fs:false,path:false,os:false,crypto:false};}return config;},serverExternalPackages:['@neondatabase/serverless']};
export default nextConfig;
