import { Center, Loader } from "@mantine/core";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { hasPerm } from "../api";
import { useAuth } from "./AuthContext";

function FullPageLoader() {
  return (
    <Center h="100vh">
      <Loader />
    </Center>
  );
}

/** Gate: requires an authenticated user, else redirects to /login. */
export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

/** Gate: requires a staff user, else redirects to the dashboard. */
export function RequireAdmin() {
  const { user, loading } = useAuth();

  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (!hasPerm(user, "catalog_edit") && !hasPerm(user, "users_admin")) return <Navigate to="/" replace />;
  return <Outlet />;
}
