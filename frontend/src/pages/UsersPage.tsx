import { useEffect, useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Group,
  PasswordInput,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import {
  createUser,
  deleteUser,
  listUsers,
  updateUser,
  type User,
  type UserInput,
} from "../api";
import { useAuth } from "../auth/AuthContext";
import { HScroll } from "../components/common";
import type { Named } from "../types";
import { api } from "../api";

interface RoleOpt { code: string; name: string }

function notifyError(err: unknown, title: string) {
  notifications.show({
    color: "red",
    title,
    message: err instanceof Error ? err.message : "Произошла ошибка",
  });
}

function UserForm({
  user,
  onDone,
  fns,
  dirs,
  roles,
}: {
  user?: User;
  onDone: (saved: User) => void;
  fns: Named[];
  dirs: Named[];
  roles: RoleOpt[];
}) {
  const editing = Boolean(user);
  const [submitting, setSubmitting] = useState(false);
  const form = useForm<UserInput>({
    initialValues: {
      email: user?.email ?? "",
      first_name: user?.first_name ?? "",
      last_name: user?.last_name ?? "",
      middle_name: user?.middle_name ?? "",
      is_staff: user?.is_staff ?? false,
      is_active: user?.is_active ?? true,
      password: "",
      role: (user?.role ?? "executor") as UserInput["role"],
      function: (user?.function as number | null) ?? null, // в админ-API функция — id
      directorate: user?.directorate ?? null,
    },
    validate: {
      email: (v) => (/^\S+@\S+$/.test(v ?? "") ? null : "Некорректный email"),
      password: (v) =>
        editing || (v && v.length >= 8) ? null : "Минимум 8 символов",
    },
  });

  const handleSubmit = form.onSubmit(async (values) => {
    setSubmitting(true);
    try {
      // Don't send an empty password on edit.
      const payload: Partial<UserInput> = { ...values };
      if (editing && !payload.password) delete payload.password;
      const saved = user
        ? await updateUser(user.id, payload)
        : await createUser(payload as UserInput);
      notifications.show({ color: "teal", message: "Сохранено" });
      onDone(saved);
    } catch (err) {
      notifyError(err, "Не удалось сохранить");
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <form onSubmit={handleSubmit}>
      <Stack>
        <TextInput label="Email" {...form.getInputProps("email")} />
        <Group grow>
          <TextInput label="Фамилия" {...form.getInputProps("last_name")} />
          <TextInput label="Имя" {...form.getInputProps("first_name")} />
          <TextInput label="Отчество" {...form.getInputProps("middle_name")} />
        </Group>
        <PasswordInput
          label={editing ? "Новый пароль (необязательно)" : "Пароль"}
          {...form.getInputProps("password")}
        />
        <Select label="Роль" data={roles.map((r) => ({ value: r.code, label: r.name }))} {...form.getInputProps("role")} />
        <Select
          label="Функция (для назначения задач)"
          clearable
          data={fns.map((f) => ({ value: String(f.id), label: f.name }))}
          value={form.values.function ? String(form.values.function) : null}
          onChange={(v) => form.setFieldValue("function", v ? Number(v) : null)}
        />
        <Select
          label="Управление (для директора управления)"
          clearable
          data={dirs.map((d) => ({ value: String(d.id), label: d.name }))}
          value={form.values.directorate ? String(form.values.directorate) : null}
          onChange={(v) => form.setFieldValue("directorate", v ? Number(v) : null)}
        />
        <Switch
          label="Администратор (настройки системы)"
          {...form.getInputProps("is_staff", { type: "checkbox" })}
        />
        <Switch
          label="Активен"
          {...form.getInputProps("is_active", { type: "checkbox" })}
        />
        <Button type="submit" loading={submitting} mt="sm">
          {editing ? "Сохранить" : "Создать"}
        </Button>
      </Stack>
    </form>
  );
}

export default function UsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [fns, setFns] = useState<Named[]>([]);
  const [dirs, setDirs] = useState<Named[]>([]);
  const [roles, setRoles] = useState<RoleOpt[]>([]);
  useEffect(() => {
    api.get<RoleOpt[]>("/roles/").then(setRoles).catch(() => {});
    api.get<Named[]>("/functions/").then(setFns).catch(() => {});
    api.get<Named[]>("/directorates/").then(setDirs).catch(() => {});
  }, []);

  const reload = () => {
    setLoading(true);
    listUsers()
      .then(setUsers)
      .catch((err) => notifyError(err, "Не удалось загрузить пользователей"))
      .finally(() => setLoading(false));
  };

  useEffect(reload, []);

  const openForm = (user?: User) => {
    modals.open({
      title: user ? "Редактировать пользователя" : "Новый пользователь",
      children: (
        <UserForm
          fns={fns}
          dirs={dirs}
          roles={roles}
          user={user}
          onDone={() => {
            modals.closeAll();
            reload();
          }}
        />
      ),
    });
  };

  const confirmDelete = (user: User) => {
    modals.openConfirmModal({
      title: "Удалить пользователя?",
      children: <Text size="sm">{user.email} будет удалён безвозвратно.</Text>,
      labels: { confirm: "Удалить", cancel: "Отмена" },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await deleteUser(user.id);
          notifications.show({ color: "teal", message: "Пользователь удалён" });
          reload();
        } catch (err) {
          notifyError(err, "Не удалось удалить");
        }
      },
    });
  };

  const toggleActive = async (user: User) => {
    try {
      await updateUser(user.id, { is_active: !user.is_active });
      reload();
    } catch (err) {
      notifyError(err, "Не удалось изменить статус");
    }
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Пользователи</Title>
        <Button onClick={() => openForm()}>Добавить</Button>
      </Group>

      <HScroll minWidth={900}>

      <Table striped highlightOnHover withTableBorder>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>ФИО</Table.Th>
            <Table.Th>Email</Table.Th>
            <Table.Th>Роль</Table.Th>
            <Table.Th>Функция</Table.Th>
            <Table.Th>Статус</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {users.map((u) => (
            <Table.Tr key={u.id}>
              <Table.Td fw={600}>{u.fio ?? "—"}</Table.Td>
              <Table.Td>{u.email}</Table.Td>
              <Table.Td>
                <Badge variant="light" color="indigo">
                  {roles.find((r) => r.code === u.role)?.name ?? u.role ?? "—"}
                </Badge>
                {u.is_staff && (
                  <Badge variant="light" color="royal" ml={4}>
                    Админ
                  </Badge>
                )}
              </Table.Td>
              <Table.Td>{fns.find((f) => f.id === u.function)?.name ?? "—"}</Table.Td>
              <Table.Td>
                <Badge variant="light" color={u.is_active ? "teal" : "red"}>
                  {u.is_active ? "Активен" : "Отключён"}
                </Badge>
              </Table.Td>
              <Table.Td>
                <Group gap="xs" justify="flex-end">
                  <ActionIcon
                    variant="subtle"
                    aria-label="Редактировать"
                    onClick={() => openForm(u)}
                  >
                    ✏️
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    aria-label={u.is_active ? "Отключить" : "Включить"}
                    onClick={() => toggleActive(u)}
                  >
                    {u.is_active ? "🚫" : "✅"}
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    aria-label="Удалить"
                    disabled={u.id === me?.id}
                    onClick={() => confirmDelete(u)}
                  >
                    🗑️
                  </ActionIcon>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
          {!loading && users.length === 0 && (
            <Table.Tr>
              <Table.Td colSpan={6}>
                <Text c="dimmed" ta="center">
                  Нет пользователей
                </Text>
              </Table.Td>
            </Table.Tr>
          )}
        </Table.Tbody>
      </Table>
      </HScroll>
    </Stack>
  );
}
