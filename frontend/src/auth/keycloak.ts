import Keycloak from "keycloak-js";
import type { AuthConfig } from "../api";
import { setAccessToken, setExternalRefresh } from "../api";

let kc: Keycloak | null = null;

/** Вход через Keycloak: редирект на страницу входа, токен — в памяти. */
export async function initKeycloak(cfg: NonNullable<AuthConfig["keycloak"]>): Promise<boolean> {
  kc = new Keycloak({ url: cfg.url, realm: cfg.realm, clientId: cfg.clientId });
  const ok = await kc.init({ onLoad: "login-required", pkceMethod: "S256", checkLoginIframe: false });
  setAccessToken(kc.token ?? null);
  setExternalRefresh(async () => {
    try {
      await kc!.updateToken(30);
      return kc!.token ?? null;
    } catch {
      kc!.login();
      return null;
    }
  });
  return ok;
}

export function keycloakLogout(): void {
  kc?.logout({ redirectUri: window.location.origin });
}
