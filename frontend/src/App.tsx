import { useEffect, useState } from "react";
import {
  AppShell,
  Badge,
  Burger,
  Group,
  Indicator,
  ActionIcon,
  Menu,
  NavLink,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { api } from "./api";
import { useAuth } from "./auth/AuthContext";
import { Logo } from "./brand/Logo";
import { ROLE, WORKS_ON_PROJECTS } from "./lib";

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
  const role = user?.role ?? "";
  const name = user?.fio || user?.email;

  const link = (path: string, label: string) => (
    <NavLink key={path} label={label} active={at(path)} onClick={() => go(path)} />
  );

  return (
    <AppShell header={{ height: 60 }} navbar={{ width: 240, breakpoint: "sm", collapsed: { mobile: !opened } }} padding="md">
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
                    {user?.is_staff ? "Администратор" : ROLE[role as keyof typeof ROLE] ?? ""}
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

      <AppShell.Navbar p="md">
        {link("/", "Дашборд")}
        {(WORKS_ON_PROJECTS.has(role) || user?.is_superuser) && link("/workspace", "Рабочее место")}
        {link("/my-tasks", "Мои задачи")}
        {link("/tiers", "Доска тиров")}
        {link("/projects", "Реестр проектов")}
        {(user?.is_staff || role === "dev_director") && (
          <>
            <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt="lg" mb={4} px="sm">
              Администрирование
            </Text>
            {user?.is_staff && (
              <>
                {link("/admin/templates", "Шаблоны")}
                {link("/admin/types", "Типы проектов и паспорт")}
                {link("/admin/dictionaries", "Справочники")}
                {link("/admin/calendar", "Производственный календарь")}
                {link("/admin/users", "Пользователи и роли")}
              </>
            )}
            {link("/admin/audit", "Журнал действий")}
          </>
        )}
        <Badge variant="light" color="gray" mt="auto" fullWidth>
          BI Property · ГПП
        </Badge>
      </AppShell.Navbar>

      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
