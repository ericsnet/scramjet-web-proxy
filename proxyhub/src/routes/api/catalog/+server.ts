import { createR2JsonHandler } from "#lib/r2JsonHandler.ts";

export const GET = createR2JsonHandler({
  cachePath: "/games/proxyhub/api/catalog",
  objectKey: "catalog.json",
  missingMessage:
    'Catalog file "catalog.json" was not found in the FILES bucket.',
});
