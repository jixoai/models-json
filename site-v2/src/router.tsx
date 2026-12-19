import { createBrowserRouter, type RouteObject } from "react-router";
import { routes } from "@/routes";

export { routes };

export function createAppRouter(routeObjects: RouteObject[] = routes) {
  return createBrowserRouter(routeObjects);
}
