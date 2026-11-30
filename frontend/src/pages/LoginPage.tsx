import { useState } from "react";
import {
  Button,
  Card,
  Center,
  Group,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Logo } from "../brand/Logo";

// Демо-учётки по ролям (manage.py seed). Пароль — DEMO_PASSWORD из .env.
const DEMO = [
  ["director", "Директор по развитию"],
  ["dev.north", "Дир. по развитию Север"],
  ["head.north", "Руководитель развития"],
  ["manager", "Менеджер"],
  ["lawyer", "Юрист"],
  ["north", "Директор Север"],
  ["ceo", "CEO"],
  ["admin", "Админ"],
];
// Подсказки с демо-учётками — только на локальной машине, не по публичной ссылке.
const SHOW_DEMO = ["localhost", "127.0.0.1"].includes(window.location.hostname);

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm({
    initialValues: { email: "", password: "" },
    validate: {
      email: (v) => (/^\S+@\S+$/.test(v) ? null : "Введите корректный email"),
      password: (v) => (v.length > 0 ? null : "Введите пароль"),
    },
  });

  // Already logged in → bounce to the intended page (or dashboard).
  if (user) {
    const from = (location.state as { from?: Location } | null)?.from?.pathname ?? "/";
    return <Navigate to={from} replace />;
  }

  const handleSubmit = form.onSubmit(async (values) => {
    setSubmitting(true);
    try {
      await login(values.email, values.password);
      const from =
        (location.state as { from?: Location } | null)?.from?.pathname ?? "/";
      navigate(from, { replace: true });
    } catch (err) {
      notifications.show({
        color: "red",
        title: "Не удалось войти",
        message: err instanceof Error ? err.message : "Неверный email или пароль",
      });
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Center h="100vh" px="md">
      <Card withBorder shadow="sm" padding="xl" radius="md" w={420}>
        <Center mb="lg">
          <Logo h={34} />
        </Center>
        <Title order={4} ta="center" mb="lg">
          Управление проектами развития
        </Title>
        <form onSubmit={handleSubmit}>
          <Stack>
            <TextInput
              label="Email"
              placeholder="you@example.com"
              autoFocus
              {...form.getInputProps("email")}
            />
            <PasswordInput
              label="Пароль"
              placeholder="Ваш пароль"
              {...form.getInputProps("password")}
            />
            <Button type="submit" loading={submitting} fullWidth mt="sm">
              Войти
            </Button>
          </Stack>
        </form>
        {SHOW_DEMO && (<>
        <Text size="xs" c="dimmed" mt="lg" mb={6}>
          Демо-доступ (пароль из .env):
        </Text>
        <Group gap={6}>
          {DEMO.map(([login, label]) => (
            <Button
              key={login}
              size="compact-xs"
              variant="light"
              onClick={() => form.setFieldValue("email", `${login}@bi-property.local`)}
            >
              {label}
            </Button>
          ))}
        </Group>
        </>)}
      </Card>
    </Center>
  );
}
