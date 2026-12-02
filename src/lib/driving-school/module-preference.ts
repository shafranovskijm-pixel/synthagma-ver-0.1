import { drivingRpc, DrivingFailure } from './cloud-adapter';

export interface DrivingModulePreference {
  installed: true;
  connected: boolean;
  can_manage: boolean;
  enabled: boolean;
  preference_explicit: boolean;
  can_configure: boolean;
  organization_id?: string;
}

export const DRIVING_PREFERENCE_EVENT = 'driving-school-preference-updated';

/** Preserve already-connected schools on older servers; never infer a new opt-in. */
export function parseDrivingModulePreference(value: unknown, organizationId: string): DrivingModulePreference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DrivingFailure('Не подтверждён тип организации', 'context');
  const row = value as Record<string, unknown>;
  if (row.installed !== true || typeof row.connected !== 'boolean' || typeof row.can_manage !== 'boolean'
    || (row.organization_id !== undefined && row.organization_id !== organizationId)
    || ['enabled', 'preference_explicit', 'can_configure'].some(key => row[key] !== undefined && typeof row[key] !== 'boolean')) {
    throw new DrivingFailure('Не подтверждён тип организации', 'context');
  }
  return {
    installed: true, connected: row.connected, can_manage: row.can_manage,
    enabled: row.enabled === undefined ? row.connected : row.enabled as boolean,
    preference_explicit: row.preference_explicit === true,
    can_configure: row.can_configure === true,
    ...(typeof row.organization_id === 'string' ? { organization_id: row.organization_id } : {}),
  };
}

export async function readDrivingModulePreference(organizationId: string): Promise<DrivingModulePreference> {
  return parseDrivingModulePreference(await drivingRpc('driving_module_status', { _organization_id: organizationId }), organizationId);
}

export async function saveDrivingModulePreference(organizationId: string, enabled: boolean): Promise<DrivingModulePreference> {
  const next = parseDrivingModulePreference(await drivingRpc('driving_set_module_preference', {
    _organization_id: organizationId, _enabled: enabled,
  }), organizationId);
  if (next.organization_id !== organizationId || !next.preference_explicit || next.enabled !== enabled || !next.can_configure) {
    throw new DrivingFailure('Сервер не подтвердил сохранение типа организации', 'context');
  }
  return next;
}
