import { Navigate, useLocation } from "react-router";

export function SearchAliasPage() {
  const location = useLocation();
  return <Navigate to={{ pathname: "/models/", search: location.search }} replace />;
}
