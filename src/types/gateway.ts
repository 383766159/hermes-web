/* ============================================================================
   Hermes Gateway v0.23.4 REST & WebSocket Type Definitions
   ============================================================================ */

export interface Connection {
  baseUrl: string;
  /** Cookie jar used ONLY during cross-origin local dev / Android native proxy; empty in same-origin prod */
  jar: string;
  /** Optional session token for local loopback `hermes serve` */
  token?: string;
  username?: string;
  /** True when Android Keystore encrypted auto-relogin is active */
  persistent?: boolean;
}

export interface GatewayStatus {
  ok?: boolean;
  version?: string;
  displayVersion?: string;
  release_date?: string;
  config_version?: number;
  latest_config_version?: number;
  gateway_running?: boolean;
  gateway_state?: string | null;
  gateway_mode?: string;
  active_agents?: number;
  active_sessions?: number;
  auth_required?: boolean;
  auth_providers?: string[];
  auth_flows?: string[];
  overall?: 'ok' | 'degraded' | 'error' | string;
  hermes_home?: string;
  config_path?: string;
  env_path?: string;
  profiles?: string[];
  components?: Record<string, { status?: string; state?: string; configured?: number; connected?: number; [k: string]: unknown }>;
  disk?: { pressure?: string; total_mb?: number; free_mb?: number; used_percent?: number };
}

export interface SystemStats {
  os?: string;
  os_release?: string;
  platform?: string;
  arch?: string;
  hostname?: string;
  python_version?: string;
  hermes_version?: string;
  cpu_count?: number;
  cpu_percent?: number;
  load_avg?: number[];
  uptime_seconds?: number;
  memory?: { total: number; available: number; used: number; percent: number };
  disk?: { total: number; used: number; free: number; percent: number };
  process?: { pid: number; rss: number; create_time: number; num_threads: number };
}

export interface ModelInfo {
  model?: string;
  provider?: string;
  auto_context_length?: number;
  config_context_length?: number;
  effective_context_length?: number;
  reasoning_effort?: string;
  service_tier?: string;
  capabilities?: Record<string, unknown>;
}

export interface ModelProviderOption {
  slug: string;
  name: string;
  is_current?: boolean;
  is_user_defined?: boolean;
  models: string[];
  total_models?: number;
  source?: string;
  api_url?: string;
  authenticated?: boolean;
  capabilities?: Record<string, { fast?: boolean; reasoning?: boolean; vision?: boolean; [k: string]: unknown }>;
}

export interface ModelOptionsResponse {
  providers: ModelProviderOption[];
  model?: string;
  provider?: string;
}

export interface SessionSummary {
  id: string;
  title?: string | null;
  preview?: string | null;
  source?: string | null;
  model?: string | null;
  provider?: string | null;
  started_at?: number | string | null;
  updated_at?: number | string | null;
  ended_at?: number | string | null;
  message_count?: number;
  tool_call_count?: number;
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  reasoning_tokens?: number;
  cwd?: string | null;
  archived?: boolean;
  pinned?: boolean;
  hidden?: number | boolean;
  profile_name?: string | null;
  profile?: string | null;
  runtime_revision?: number;
  execution_generation?: number;
}

export interface SessionMessage {
  id?: number | string;
  row_id?: number;
  message_uid?: string;
  role: 'user' | 'assistant' | 'tool' | 'system' | string;
  content: string | Array<{ type?: string; text?: string; image_url?: { url?: string }; [k: string]: unknown }>;
  reasoning?: string | null;
  thinking?: string | null;
  timestamp?: number | string;
  tool_name?: string;
  tool_call_id?: string;
  tool_calls?: Array<{ id?: string; name?: string; function?: { name?: string; arguments?: string }; args?: unknown }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_tokens?: number;
    reasoning_tokens?: number;
    context_tokens?: number;
    context_limit?: number;
  };
  display_kind?: string | null;
  status?: string;
  model?: string;
}

export interface SessionSnapshot {
  session_id?: string;
  id?: string;
  stored_session_id?: string;
  title?: string | null;
  profile?: string;
  cwd?: string;
  model?: string;
  provider?: string;
  reasoning_effort?: string;
  revision?: number;
  runtime_revision?: number;
  execution_generation?: number;
  running?: boolean;
  message_count?: number;
  messages?: SessionMessage[];
  info?: Record<string, unknown>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    context_tokens?: number;
    context_limit?: number;
    total_tokens?: number;
  };
}

export interface BotUiMeta {
  title?: string;
  shape?: string;
  color?: string;
  imageKind?: 'shape' | 'photo' | string;
  custom?: boolean;
  created?: number;
  [k: string]: unknown;
}

export interface ProfileItem {
  name: string;
  id?: string;
  display_name?: string;
  displayName?: string;
  bot_title?: string;
  alias?: string;
  label?: string;
  title?: string;
  handle?: string;
  description?: string;
  description_auto?: boolean;
  ui_meta?: {
    'hermes-bots'?: BotUiMeta;
    [k: string]: unknown;
  };
  ui_meta_revisions?: Record<string, number>;
  is_active?: boolean;
  is_default?: boolean;
  active?: boolean;
  model?: string;
  provider?: string;
  avatar?: string;
  color?: string;
  status?: string;
  session_count?: number;
  home?: string;
}

export interface GroupRoomSummary {
  id: string;
  room_id?: string;
  title?: string;
  name?: string;
  members?: Array<string | { name?: string; profile?: string; handle?: string; role?: string }>;
  participants?: Array<string | { name?: string; profile?: string; handle?: string }>;
  status?: string;
  turn?: number;
  turn_count?: number;
  updated_at?: number | string;
  created_at?: number | string;
  last_message?: string;
}

export interface GroupRoomMessage {
  id?: string | number;
  seq?: number;
  author?: string;
  sender?: string;
  profile?: string;
  role?: string;
  text?: string;
  content?: string;
  timestamp?: number | string;
  turn?: number;
  kind?: string;
}

export interface ApprovalRequest {
  request_id: string;
  session_id?: string;
  kind?: string;
  tool?: string;
  tool_name?: string;
  command?: string;
  description?: string;
  reason?: string;
  risk?: string;
  args?: Record<string, unknown>;
  respond?: (result: unknown) => void;
  reject?: (message: string) => void;
  receivedAt: number;
}

export interface ToolCallTrace {
  callId: string;
  name: string;
  args?: unknown;
  preview?: string;
  summary?: string;
  status: 'generating' | 'running' | 'complete' | 'error';
  progress?: string;
  percent?: number;
  result?: unknown;
  ok?: boolean;
  risk?: string | null;
  startedAt: number;
  completedAt?: number;
  durationMs?: number;
}

export interface LiveTodoItem {
  id?: string;
  content: string;
  status: string;
}

export interface LiveStatusEntry {
  id: string;
  kind: string;
  text: string;
  ts: number;
}

export interface LiveInterimSegment {
  id: string;
  text: string;
  ts: number;
}

/**
 * Chronological step inside an assistant turn's process disclosure
 * (inspired by PI-Desktop's TurnProcess / AssistantTurnPart interleaved timeline).
 */
export type TurnProcessPart =
  | {
      kind: 'progress';
      id: string;
      text: string;
      ts?: number;
    }
  | {
      kind: 'activity';
      id: string;
      tools: ToolCallTrace[];
      reasoning?: string;
    };

export interface LiveStreamingTurn {
  turnId: string;
  sessionId: string;
  text: string;
  reasoning: string;
  /** Reasoning accumulated for the CURRENT in-flight step (flushed into timeline when step switches) */
  stepReasoning: string;
  interimSegments: LiveInterimSegment[];
  /** Strict chronological sequence of progress paragraphs & semantic tool-activity groups */
  timeline: TurnProcessPart[];
  statusText?: string;
  statusLogs: LiveStatusEntry[];
  todos: LiveTodoItem[];
  status: 'streaming' | 'tool_wait' | 'completed' | 'interrupted' | 'error';
  tools: ToolCallTrace[];
  startedAt: number;
  error?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_tokens?: number;
    reasoning_tokens?: number;
  };
}

export interface DashboardPluginManifest {
  name: string;
  label?: string;
  description?: string;
  icon?: string;
  version?: string;
  enabled?: boolean;
  source?: string;
  has_api?: boolean;
  tab?: { path?: string; position?: string; hidden?: boolean; override?: string };
}

export interface SlashCommandItem {
  name: string;
  description?: string;
  category?: string;
  usage?: string;
}

export interface FsEntry {
  name: string;
  path: string;
  isDirectory?: boolean;
  is_directory?: boolean;
  size?: number;
  mtime?: number;
  mime_type?: string;
}

export interface AnalyticsUsageResponse {
  daily?: Array<{
    day?: string;
    date?: string;
    input_tokens?: number;
    output_tokens?: number;
    cache_read_tokens?: number;
    reasoning_tokens?: number;
    total_tokens?: number;
    sessions?: number;
    api_calls?: number;
  }>;
  by_model?: Array<{
    model?: string;
    provider?: string;
    input_tokens?: number;
    output_tokens?: number;
    cache_read_tokens?: number;
    reasoning_tokens?: number;
    total_tokens?: number;
    sessions?: number;
    api_calls?: number;
  }>;
  by_tool?: Array<{
    name?: string;
    tool?: string;
    tool_name?: string;
    calls?: number;
    count?: number;
    errors?: number;
  }>;
  totals?: {
    total_input?: number;
    total_output?: number;
    total_cache_read?: number;
    total_reasoning?: number;
    total_sessions?: number;
    total_api_calls?: number;
    input_tokens?: number;
    output_tokens?: number;
  };
  period_days?: number;
}
