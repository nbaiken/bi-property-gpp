import { Badge, Card, Group, List, Text, Title } from "@mantine/core";

/** Разделы экономики проекта: пока заглушки, источник данных выбирается отдельно. */
export const ECONOMY = [
  {
    key: "sales", title: "Продажи", short: "План и факт продаж, проданные помещения, поступления",
    items: ["План и факт продаж в деньгах и м²", "Проданные, забронированные и свободные помещения", "Поступления и дебиторка по договорам", "Динамика продаж по месяцам"],
  },
  {
    key: "budget", title: "Бюджет", short: "Бюджет, оплачено, остаток по статьям",
    items: ["Бюджет проекта по статьям: земля, проектирование, СМР, прочее", "Оплачено и остаток к оплате", "Отклонения от утверждённого бюджета"],
  },
  {
    key: "finmodel", title: "Финмодель", short: "Выручка, маржа, IRR, версия ФЭМ",
    items: ["Выручка, себестоимость, маржа", "IRR, NPV, срок окупаемости", "Версии ФЭМ и что изменилось между ними"],
  },
] as const;

export function Stub({ section }: { section: string }) {
  const e = ECONOMY.find((x) => x.key === section);
  if (!e) return null;
  return (
    <Card>
      <Group gap="sm" mb="xs">
        <Title order={4}>{e.title}</Title>
        <Badge variant="light" color="peach">Раздел в разработке</Badge>
      </Group>
      <Text c="dimmed" size="sm" mb="md">Здесь появятся данные по проекту:</Text>
      <List size="sm" spacing={6}>{e.items.map((i) => <List.Item key={i}>{i}</List.Item>)}</List>
      <Text size="xs" c="dimmed" mt="lg">Источник данных: будет определён.</Text>
    </Card>
  );
}
