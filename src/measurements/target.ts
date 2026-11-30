/** Destination labels use the recorded target, never a responder/source address. */
export interface TargetDescription {
  type?: string;
  targetHost?: string | null;
  targetPort?: number | null;
  targetRole?: string | null;
  details?: { targetPort?: number };
  raw?: { request?: Record<string, unknown> };
}
export function targetDescription(value: TargetDescription) {
  const host = value.targetHost ?? value.raw?.request?.host;
  const port =
    value.targetPort ?? value.details?.targetPort ?? value.raw?.request?.port;
  const destination =
    typeof host === 'string' && host ? host : 'Target not recorded';
  const role =
    value.targetRole === 'fixed_control'
      ? 'Fixed-IP control'
      : value.targetRole === 'primary'
      ? 'Primary'
      : 'Unclassified';
  return `${destination}${
    value.type === 'tcp_connect' && typeof port === 'number' ? ':' + port : ''
  } · ${role}`;
}
export function targetGroupKey(value: TargetDescription) {
  return JSON.stringify([
    value.type,
    value.targetRole,
    value.targetHost ?? value.raw?.request?.host,
    value.targetPort ?? value.details?.targetPort ?? value.raw?.request?.port,
  ]);
}
