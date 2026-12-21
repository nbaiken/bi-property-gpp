import { Group, Stack, Text, Title } from "@mantine/core";
import { Navigate, useParams } from "react-router-dom";
import { regulations } from "../regulations";

export default function RegulationPage() {
  const { slug } = useParams();
  const reg = regulations.find((r) => r.slug === slug);
  if (!reg) return <Navigate to="/regulations" replace />;
  const { Body } = reg;
  return (
    <Stack gap="sm">
      <Title order={2}>{reg.title}</Title>
      <Group gap="md">
        <Text size="sm"><Text span c="dimmed">Владелец: </Text>{reg.owner}</Text>
        <Text size="sm"><Text span c="dimmed">Редакция: </Text>{reg.revised}</Text>
      </Group>
      <Body />
    </Stack>
  );
}
