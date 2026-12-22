import { useEffect, useState } from "react";
import { Icon } from "./components/icons";
import {
  AppShell,
  Burger,
  Divider,
  Tooltip,
  Group,
  Indicator,
  ActionIcon,
  Button,
  Menu,
  NavLink,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { Logo } from "./brand/Logo";
import { api, hasPerm } from "./api";

function Bell() {
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const load = () => api.get<{ unread: number }>("/notifications/").then((r) => setUnread(r.unread)).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [location.pathname]);
  return (
    <Indicator label={unread} size={16} disabled={!unread} color="red" offset={4}>
      <ActionIcon variant="subtle" size="lg" aria-label="Уведомления" onClick={() => navigate("/notifications")}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
      </ActionIcon>
    </Indicator>
  );
}

export default function App() {
  const [opened, { toggle, close }] = useDisclosure();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const go = (path: string) => {
    navigate(path);
    close();
  };
  const at = (p: string) => (p === "/" ? location.pathname === "/" : location.pathname.startsWith(p));
  const name = user?.fio || user?.email;
  // в карточке проекта меню свёрнуто до иконок — больше места под ГПР; кнопка меняет вручную
  const projectView = /^\/projects\/\d+/.test(location.pathname);
  const [manual, setManual] = useState<boolean | null>(null);
  useEffect(() => setManual(null), [projectView]);
  const collapsed = manual ?? projectView;

  const link = (path: string, label: string, icon: string) => (
    <Tooltip key={path} label={label} position="right" disabled={!collapsed} withArrow>
      <NavLink label={collapsed ? undefined : label} leftSection={<Icon name={icon} />} active={at(path)} onClick={() => go(path)}
        aria-label={label} styles={collapsed ? { section: { marginInlineEnd: 0 }, root: { justifyContent: "center" } } : undefined} />
    </Tooltip>
  );

  return (
    <AppShell header={{ height: 60 }} navbar={{ width: collapsed ? 64 : 240, breakpoint: "sm", collapsed: { mobile: !opened } }} padding="md"
      transitionDuration={150}>
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
            <UnstyledButton onClick={() => go("/")}>
              <Logo h={26} />
            </UnstyledButton>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Bell />
            <Menu position="bottom-end" withArrow>
              <Menu.Target>
                <UnstyledButton>
                  <Text size="sm" fw={600} lh={1.2} visibleFrom="sm">{name}</Text>
                  <Text size="sm" fw={600} hiddenFrom="sm">{user?.first_name || "Меню"}</Text>
                  <Text size="xs" c="dimmed" visibleFrom="sm">
                    {user?.is_staff ? "Администратор" : user?.role_name ?? ""}
                  </Text>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item onClick={async () => { await logout(); navigate("/login", { replace: true }); }}>
                  Выйти
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p={collapsed ? 8 : "md"}>
        {link("/", "Дашборд", "dashboard")}
        {link("/sales-north", "Продажи · Север", "sales")}
        {hasPerm(user, "project_create") && link("/workspace", "Рабочее место", "workspace")}
        {link("/my-tasks", "Мои задачи", "tasks")}
        {link("/tiers", "Доска тиров", "tiers")}
        {link("/projects", "Реестр проектов", "projects")}
        {link("/regulations", "Регламенты", "regulations")}
        {(user?.is_staff || user?.role === "dev_director") && link("/admin/priority", "Приоритет проектов", "projects")}
        {(hasPerm(user, "catalog_edit") || hasPerm(user, "users_admin") || hasPerm(user, "audit")) && (
          <>
            {collapsed ? <Divider my="sm" /> : (
              <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt="lg" mb={4} px="sm">
                Администрирование
              </Text>
            )}
            {hasPerm(user, "catalog_edit") && (
              <>
                {link("/admin/templates", "Шаблоны", "templates")}
                {link("/admin/types", "Типы проектов", "types")}
                {link("/admin/dictionaries", "Справочники", "dictionaries")}
                {link("/admin/calendar", "Производственный календарь", "calendar")}
              </>
            )}
            {hasPerm(user, "users_admin") && (
              <>
                {link("/admin/users", "Пользователи", "users")}
                {link("/admin/roles", "Роли и права", "types")}
                {link("/admin/tiers", "Тиры: доступ", "tiers")}
              </>
            )}
            {hasPerm(user, "audit") && link("/admin/audit", "Журнал действий", "audit")}
          </>
        )}
        <Tooltip label={collapsed ? "Развернуть меню" : "Свернуть меню"} position="right" withArrow>
          <ActionIcon variant="light" color="gray" mt="auto" visibleFrom="sm" size="lg"
            style={{ alignSelf: collapsed ? "center" : "flex-end" }}
            aria-label={collapsed ? "Развернуть меню" : "Свернуть меню"} onClick={() => setManual(!collapsed)}>
            {collapsed ? "›" : "‹"}
          </ActionIcon>
        </Tooltip>
      </AppShell.Navbar>

      <AppShell.Main>
        {location.pathname !== "/" && (
          // назад по истории — дашборд вернётся с теми же фильтрами (они в адресе); без истории — на дашборд
          <Button variant="subtle" size="xs" mb="xs" px={6} leftSection="←"
            onClick={() => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate("/"))}>Назад</Button>
        )}
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
