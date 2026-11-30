import { useState } from "react";
import {
  Button,
  Card,
  Center,
  Image,
  PasswordInput,
  Stack,
  TextInput,
  Title,
  useComputedColorScheme,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { logoColor, logoWhite } from "../brand/assets";

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [submitting, setSubmitting] = useState(false);
  const computedColorScheme = useComputedColorScheme("light");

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
      <Card withBorder shadow="sm" padding="xl" radius="md" w={380}>
        <Image
          src={computedColorScheme === "dark" ? logoWhite : logoColor}
          alt="BI Education"
          h={40}
          w="auto"
          fit="contain"
          mb="lg"
        />
        <Title order={4} ta="center" mb="lg">
          Вход в систему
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
      </Card>
    </Center>
  );
}
