declare module "*/build-site-v2.mjs" {
  export function modelShellPath(provider: string, id: string): string;
  export function encodeModelSegment(segment: string): string;
  export function assertSafeModelSegment(segment: string): void;
}
