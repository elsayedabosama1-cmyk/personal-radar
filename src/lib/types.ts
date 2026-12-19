export interface Topic {
  id: number;
  title: string;
  summary: string | null;
  category: string | null;
  category_label?: string;
  geo_scope: string | null;
  trend_score: number;
  trend_state: string;
  trend_state_label?: string;
  item_count: number;
  source_count: number;
  first_seen_at: string;
  last_activity_at: string;
  sentiment_label: string | null;
  confidence: number;
  status: string;
}

export interface TopicItem {
  id: number;
  title: string;
  url: string;
  excerpt: string | null;
  author: string | null;
  platform: string;
  published_at: string | null;
  collected_at: string;
  source_name: string;
  source_key: string;
  similarity: number;
  added_by: string;
}

export interface Snapshot {
  captured_at: string;
  signal_count: number;
  prev_signal_count: number;
  source_count: number;
  velocity: number;
  acceleration: number;
  score: number;
  state: string;
  state_label?: string;
  components_json: string | null;
}

export interface Claim {
  id: number;
  claim_text: string;
  status: string;
  confidence: number;
  reason: string | null;
  reviewer_note: string | null;
  last_reviewed_at: string | null;
  topic_title?: string | null;
}

export interface TopicDetail {
  topic: Topic & { keywords: string[] };
  items: TopicItem[];
  snapshots: Snapshot[];
  claims: Claim[];
  publishers: { publisher: string; platform: string; items: number; first_seen: string; last_seen: string }[];
  coverage_note: string;
}

export interface Source {
  id: number;
  key: string;
  name: string;
  platform: string;
  kind: string;
  url: string;
  category: string | null;
  scope: string;
  access: string;
  status: string;
  interval_minutes: number;
  enabled: number;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  consecutive_failures: number;
  notes: string | null;
}

export interface Alert {
  id: number;
  topic_id: number | null;
  type: string;
  severity: string;
  title: string;
  body: string | null;
  status: string;
  channel: string;
  sent_at: string | null;
  created_at: string;
}

export interface Overview {
  counts: {
    items: number;
    items_24h: number;
    topics: number;
    mahalla_topics: number;
    sources: number;
    sources_enabled: number;
    alerts_open: number;
    claims_open: number;
    last_item_at: string | null;
  };
  top_topics: Topic[];
  rising: Topic[];
  alerts: Alert[];
  sources: Source[];
  generated_at: string;
}

export interface Location {
  id: number;
  name: string;
  aliases_json: string | null;
  kind: string;
  scope: string;
  governorate: string | null;
  needs_review: number;
  active: number;
  notes: string | null;
}

export interface ReportSummary {
  id: number;
  kind: string;
  title: string;
  period_start: string;
  period_end: string;
  channel: string;
  sent_at: string | null;
  created_at: string;
}

export interface IngestSummary {
  startedAt: string;
  finishedAt: string;
  sourcesRun: number;
  sourcesFailed: number;
  itemsFound: number;
  itemsNew: number;
  topicsCreated: number;
  topicsUpdated: number;
  alertsCreated: number;
  perSource: { key: string; status: string; found: number; added: number; error?: string }[];
}
