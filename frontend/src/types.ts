// Типы ответов API (см. backend/projects/serializers.py и summary.py).

export interface Person {
  id: number;
  name: string;
  email: string;
  role: string | null;
  function: string | null;
  function_id: number | null;
  can_own: boolean;
}

export interface Named {
  id: number;
  name: string;
}

export interface City extends Named {
  directorate: number;
  directorate_name: string;
}

export interface Milestone {
  id: number;
  code: string;
  name: string;
  order: number;
}

export interface PassportField {
  id: number;
  block: string;
  label: string;
  kind: "text" | "number" | "money" | "area" | "date";
  required: boolean;
  order: number;
  project_types: number[]; // у каких типов поле включено
}

export interface ProjectType extends Named {
  description: string;
  key_milestone: number | null;
  passport_fields: number[]; // id полей из общего списка
  template_count: number;
  ready_templates: number; // действующие шаблоны ver. 2 — по ним можно создать проект
  project_count: number;
}

export interface Link {
  id: number;
  pred: number;
  succ: number;
  type: "FS" | "SS" | "FF" | "SF";
  lag: number;
}

export interface TemplateTask {
  id: number;
  phase: number;
  code: string;
  name: string;
  duration: number;
  function: number | null;
  milestone: number | null;
  order: number;
  preds: Link[];
}

export interface TemplatePhase {
  id: number;
  template: number;
  name: string;
  group: string;
  color: string;
  order: number;
  tasks: TemplateTask[];
}

export interface Template {
  id: number;
  project_type: number;
  project_type_name: string;
  name: string;
  version: number; // 1 — прежний расчёт, 2 — как в MS Project
  is_draft: boolean;
  is_active: boolean;
  updated_at: string;
  task_count: number;
  phases?: TemplatePhase[];
}

export type TaskState = "planned" | "should_start" | "in_progress" | "done";

export interface Task {
  id: number;
  project: number;
  project_name: string;
  phase: number;
  phase_name: string;
  phase_group: string;
  code: string;
  name: string;
  order: number;
  duration: number;
  function: number | null;
  function_name: string | null;
  milestone: number | null;
  milestone_code: string | null;
  milestone_name: string | null;
  assignee: number | null;
  assignee_name: string | null;
  assignee_note: string;
  base_start: string | null;
  base_finish: string | null;
  forecast_start: string | null;
  forecast_finish: string | null;
  actual_start: string | null;
  actual_finish: string | null;
  in_progress: boolean;
  state: TaskState;
  overdue_days: number;
  is_custom: boolean;
  is_deleted: boolean;
  done: boolean;
  delay_days: number;
  preds: Link[];
  comments_count: number;
  files_count: number;
  escalation_level: number | null;
  completed_by: number | null;
  completed_at: string | null;
  checklist_total: number;
  checklist_done: number;
  last_comment: string | null;
  last_comment_at: string | null;
  last_comment_author: string | null;
  base_duration: number | null;
  actual_duration: number | null;
}

export interface PersonalTask {
  id: number;
  title: string;
  note: string;
  due: string | null;
  project: number | null;
  project_name: string | null;
  state: "todo" | "doing" | "done";
  done_at: string | null;
  created_at: string;
}

export interface Escalation {
  id: number;
  task: number;
  task_name: string;
  task_code: string;
  project: number;
  project_name: string;
  directorate: string;
  directorate_id: number;
  assignee_name: string | null;
  level: number;
  question: string;
  auto: boolean;
  status: "open" | "resolved";
  decision: string;
  raised_by_name: string | null;
  resolved_by_name: string | null;
  created_at: string;
  level_changed_at: string;
  resolved_at: string | null;
  forecast_finish: string | null;
  overdue_days: number;
  milestone_code: string | null;
  can_act: boolean;
  deciders: string[];
  stage: "work" | "hold" | "done";
  hold_until: string | null;
  hold_reason: string;
}

export type Health = "ok" | "late" | "over" | "paused" | "draft";

export interface ProjectRow {
  id: number;
  name: string;
  is_priority: boolean;
  schedule_version: number;
  rank: number;
  type: string;
  type_id: number;
  city: string;
  directorate: string;
  directorate_id: number;
  stage: "prospect" | "construction";
  status: "draft" | "active" | "paused" | "done" | "archived";
  health: Health;
  health_label: string;
  owner: string;
  owner_id: number;
  manager_ids: number[];
  start_date: string;
  gpp_deadline: string | null;
  key_milestone: string | null;
  key_base: string | null;
  key_forecast: string | null;
  gpp_over_days: number | null;
  /** сдвиг ключевой вехи, календарных дней (минус — опережение) */
  delay: number;
  tasks_total: number;
  tasks_done: number;
  overdue: number;
  late: number;
  area_m2: string | null;
  volume_bn: string | null;
}

export interface Segment {
  group: string;
  color: string;
  base: [string | null, string | null];
  forecast: [string | null, string | null];
  delay: number;
}

export interface RoadmapMilestone {
  code: string;
  name: string;
  base: string | null;
  forecast: string | null;
  done: boolean;
  delay: number;
}

export interface Roadmap {
  segments: Segment[];
  milestones: RoadmapMilestone[];
}

export interface Phase {
  id: number;
  name: string;
  group: string;
  color: string;
  order: number;
}

export interface ProjectPhoto {
  id: number;
  caption: string;
  taken_at: string | null;
  order: number;
  uploaded_by: number | null;
  uploaded_by_name: string | null;
  created_at: string;
}

export interface ProjectDetail extends ProjectRow {
  city_id: number;
  type_key_milestone: number | null;
  managers: Person[];
  passport: Record<string, string>;
  action_plan: string;
  latitude: string | null;
  longitude: string | null;
  address: string;
  photos: ProjectPhoto[];
  imported: boolean;
  approved_at: string | null;
  template: number | null;
  stage_manual: boolean;
  passport_fields: PassportField[];
  phases: Phase[];
  tasks: Task[];
  roadmap: Roadmap;
  critical: number[]; // ver. 2: критический путь
  can: { manage: boolean; work: boolean; edit: boolean; lifecycle: boolean; backdate: boolean; edit_baseline: boolean; approve: boolean; archive: boolean };
  my_task_ids: number[];
}

export interface Impact {
  shifted: number;
  milestones: { task: number; name: string; from: string; to: string; days: number }[];
}

export interface WorkloadRow {
  user_id: number;
  name: string;
  function: string;
  open: number;
  overdue: number;
  soon: number;
  projects: number;
}

export interface Notice {
  id: number;
  project: number | null;
  task: number | null;
  text: string;
  is_read: boolean;
  created_at: string;
}

export interface Change {
  id: number;
  project: number | null;
  project_name: string | null;
  task: number | null;
  task_name: string | null;
  user_name: string | null;
  action: string;
  details: string;
  reason: string;
  created_at: string;
}
