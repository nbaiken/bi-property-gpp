import { Card, Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { regulations } from "../regulations";

export default function RegulationsPage() {
  const navigate = useNavigate();
  return (
    <Stack>
      <Title order={2}>Регламенты</Title>
      <Text size="sm" c="dimmed">Внутренние правила BI Property: кто, что и в каком порядке согласует.</Text>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
        {regulations.map((r) => (
          <Card key={r.slug} className="clickable" onClick={() => navigate(`/regulations/${r.slug}`)}>
            <Text fw={700} size="lg">{r.title}</Text>
            <Text size="sm" c="dimmed" mt={4}>{r.summary}</Text>
            <Group gap="md" mt="sm">
              <Text size="sm"><Text span c="dimmed">Владелец: </Text>{r.owner}</Text>
              <Text size="sm"><Text span c="dimmed">Редакция: </Text>{r.revised}</Text>
            </Group>
          </Card>
        ))}
      </SimpleGrid>
    </Stack>
  );
}
