import { useMemo } from 'react';
import { apiDelBody, apiPost, apiPut, withProfile } from '@/lib/api';
import { getProfileDisplayName } from '@/lib/profiles';
import { queryClient } from '@/lib/queryClient';
import { useProfiles } from '@/hooks/useGatewayQueries';
import { useUiStore, type SettingsScope } from '@/stores/uiStore';

export interface FanoutResult {
  ok: string[];
  failed: Array<{ profile: string; error: string }>;
  total: number;
}

export function useSettingsTarget() {
  const activeProfile = useUiStore((s) => s.activeProfile);
  const settingsScope = useUiStore((s) => s.settingsScope);
  const { data: profiles = [] } = useProfiles();

  const targetProfiles = useMemo(() => {
    if (settingsScope === 'all' && profiles.length > 0) {
      return profiles.map((p) => p.name);
    }
    return [activeProfile || 'default'];
  }, [settingsScope, profiles, activeProfile]);

  const activeProfileObj = profiles.find((p) => p.name === activeProfile);
  const activeDisplayName =
    activeProfile === 'default' ? 'default' : getProfileDisplayName(activeProfileObj, activeProfile);

  const isGlobal = settingsScope === 'all';
  const targetLabel = isGlobal ? `全部 ${targetProfiles.length} 个智能体` : activeDisplayName;
  const applyLabel = isGlobal ? `应用到全部智能体 (${targetProfiles.length})` : '应用';
  const saveLabel = isGlobal ? `保存到全部智能体 (${targetProfiles.length})` : '保存';

  return {
    activeProfile,
    activeDisplayName,
    settingsScope: settingsScope as SettingsScope,
    isGlobal,
    profiles,
    targetProfiles,
    targetLabel,
    applyLabel,
    saveLabel,
  };
}

export function formatFanoutSummary(actionLabel: string, res: FanoutResult): { ok: boolean; message: string } {
  if (res.total <= 1) {
    if (res.failed.length === 0) return { ok: true, message: actionLabel };
    return { ok: false, message: `${actionLabel}失败：${res.failed[0].error}` };
  }
  if (res.failed.length === 0) {
    return { ok: true, message: `${actionLabel}（已同步至全部 ${res.total} 个智能体）` };
  }
  const errSummary = res.failed.map((f) => `${f.profile}: ${f.error}`).join('；');
  return {
    ok: res.ok.length > 0,
    message: `已同步 ${res.ok.length}/${res.total} 个智能体，失败：${errSummary}`,
  };
}

async function fanout<T>(
  targets: string[],
  runner: (profile: string) => Promise<T>,
): Promise<FanoutResult> {
  const uniqueTargets = Array.from(new Set(targets.length > 0 ? targets : ['default']));
  const settled = await Promise.allSettled(uniqueTargets.map((p) => runner(p)));
  const ok: string[] = [];
  const failed: Array<{ profile: string; error: string }> = [];
  settled.forEach((r, idx) => {
    const prof = uniqueTargets[idx];
    if (r.status === 'fulfilled') ok.push(prof);
    else failed.push({ profile: prof, error: (r.reason as Error)?.message || String(r.reason) });
  });
  return { ok, failed, total: uniqueTargets.length };
}

/**
 * Write a partial config.yaml deep-merge update to one or all target profiles.
 * Always wraps the patch in `{ config }` to match Hermes v0.23.4 `ConfigUpdate` schema.
 */
export async function saveConfigPatch(
  targets: string[],
  configPatch: Record<string, unknown>,
): Promise<FanoutResult> {
  const res = await fanout(targets, (profile) =>
    apiPut(withProfile('/api/config', profile), { config: configPatch }),
  );
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['config-structured'] }),
    queryClient.invalidateQueries({ queryKey: ['model-info'] }),
    queryClient.invalidateQueries({ queryKey: ['model-options'] }),
  ]);
  return res;
}

export interface ModelSetBody {
  scope: 'main' | 'auxiliary';
  provider: string;
  model: string;
  task?: string;
  base_url?: string;
  api_key?: string;
  reasoning_effort?: string;
  confirm_expensive_model?: boolean;
}

/**
 * Assign a main or auxiliary model across one or all target profiles.
 * Returns `confirmRequired` if Hermes flags an expensive model on the first profile.
 */
export async function saveModelAssignment(
  targets: string[],
  body: ModelSetBody,
): Promise<FanoutResult & { confirmRequired?: boolean; confirmMessage?: string }> {
  const uniqueTargets = Array.from(new Set(targets.length > 0 ? targets : ['default']));
  // Probe first target to detect expensive-model confirmation before fanning out
  const first = uniqueTargets[0];
  const firstRes = await apiPost<{
    ok?: boolean;
    confirm_required?: boolean;
    confirm_message?: string;
  }>(withProfile('/api/model/set', first), body);

  if (firstRes?.confirm_required) {
    return {
      ok: [],
      failed: [],
      total: uniqueTargets.length,
      confirmRequired: true,
      confirmMessage: firstRes.confirm_message,
    };
  }

  const rest = uniqueTargets.slice(1);
  const restRes =
    rest.length > 0
      ? await fanout(rest, (profile) =>
          apiPost(withProfile('/api/model/set', profile), {
            ...body,
            confirm_expensive_model: true,
          }),
        )
      : { ok: [], failed: [], total: 0 };

  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['model-info'] }),
    queryClient.invalidateQueries({ queryKey: ['model-options'] }),
    queryClient.invalidateQueries({ queryKey: ['model-aux'] }),
    queryClient.invalidateQueries({ queryKey: ['config-structured'] }),
  ]);

  return {
    ok: [first, ...restRes.ok],
    failed: restRes.failed,
    total: uniqueTargets.length,
  };
}

export async function saveEnvVarOnTargets(
  targets: string[],
  key: string,
  value: string,
): Promise<FanoutResult> {
  const res = await fanout(targets, (profile) =>
    apiPut(withProfile('/api/env', profile), { key, value }),
  );
  await queryClient.invalidateQueries({ queryKey: ['env-vars'] });
  return res;
}

export async function deleteEnvVarOnTargets(
  targets: string[],
  key: string,
): Promise<FanoutResult> {
  const res = await fanout(targets, (profile) =>
    apiDelBody(withProfile('/api/env', profile), { key }),
  );
  await queryClient.invalidateQueries({ queryKey: ['env-vars'] });
  return res;
}

export async function toggleSkillOnTargets(
  targets: string[],
  name: string,
  enabled: boolean,
): Promise<FanoutResult> {
  const res = await fanout(targets, (profile) =>
    apiPut(withProfile('/api/skills/toggle', profile), { name, enabled }),
  );
  await queryClient.invalidateQueries({ queryKey: ['skills'] });
  return res;
}

export async function lockSkillOnTargets(
  targets: string[],
  name: string,
  locked: boolean,
): Promise<FanoutResult> {
  const res = await fanout(targets, (profile) =>
    apiPut(withProfile('/api/skills/lock', profile), { name, locked }),
  );
  await queryClient.invalidateQueries({ queryKey: ['skills'] });
  return res;
}

/** Build a nested object from a dot-separated config key like `compression.protect_last_n`. */
export function buildNestedPatch(dotKey: string, value: unknown): Record<string, unknown> {
  const parts = dotKey.split('.');
  const root: Record<string, unknown> = {};
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const next: Record<string, unknown> = {};
    cur[parts[i]] = next;
    cur = next;
  }
  cur[parts[parts.length - 1]] = value;
  return root;
}

/** Read a dot-separated path safely from a config object. */
export function readConfigPath(obj: Record<string, unknown> | undefined, dotKey: string): unknown {
  if (!obj) return undefined;
  if (dotKey in obj) return obj[dotKey];
  const parts = dotKey.split('.');
  let cur: unknown = obj;
  for (const p of parts) {
    if (!cur || typeof cur !== 'object' || !(p in (cur as Record<string, unknown>))) return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}
