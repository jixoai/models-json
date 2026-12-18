import { lazy } from "react";
import { createBrowserRouter, type RouteObject } from "react-router";
import { AppLayout } from "@/components/layout/app-layout";

const HomePage = lazy(() => import("@/pages/home").then((module) => ({ default: module.HomePage })));
const BrowsePage = lazy(() => import("@/pages/browse").then((module) => ({ default: module.BrowsePage })));
const ModelPage = lazy(() => import("@/pages/model").then((module) => ({ default: module.ModelPage })));
const CalculatorPage = lazy(() => import("@/pages/calculator").then((module) => ({ default: module.CalculatorPage })));
const IconsPage = lazy(() => import("@/pages/icons").then((module) => ({ default: module.IconsPage })));
const NotFoundPage = lazy(() => import("@/pages/not-found").then((module) => ({ default: module.NotFoundPage })));
const SearchAliasPage = lazy(() =>
  import("@/pages/search-alias").then((module) => ({ default: module.SearchAliasPage })),
);

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "models", element: <BrowsePage /> },
      { path: "models/*", element: <ModelPage /> },
      { path: "calculator", element: <CalculatorPage /> },
      { path: "icons", element: <IconsPage /> },
      { path: "search", element: <SearchAliasPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
