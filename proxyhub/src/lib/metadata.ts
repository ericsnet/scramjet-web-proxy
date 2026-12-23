export interface RouteMetadata {
  title: string;
  siteName: string;
  description?: string;
  image: string;
  large?: boolean;
}

export function getMetaDataForRoute(url: URL): RouteMetadata {
  return {
    title: "ProxyHub",
    siteName: "ProxyHub",
    image: `${url.origin}/games/proxyhub/assets/logo-512.png`,
  };
}
