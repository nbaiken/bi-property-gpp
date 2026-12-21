// Реестр регламентов. Новый регламент: компонент в этой папке + запись в `regulations`.
import type { ComponentType } from "react";
import ApprovalProcess from "./ApprovalProcess";

export type Regulation = {
  slug: string; // адрес: /regulations/<slug>
  title: string;
  summary: string;
  owner: string;
  revised: string; // дата редакции, ДД.ММ.ГГГГ
  Body: ComponentType;
};

export const regulations: Regulation[] = [
  {
    slug: "approval-process",
    title: "Процесс согласования проекта BI Property",
    summary: "Кто утверждает, отвечает, исполняет и консультирует на каждом из 21 этапа: от пре-концепта до старта СМР.",
    owner: "Развитие",
    revised: "14.12.2026",
    Body: ApprovalProcess,
  },
];
