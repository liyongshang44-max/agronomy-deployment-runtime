// Narrows an existing native original admission, never issues one.
const ACTIONS = new Set(['INTAKE_ORIGINAL', 'READBACK_ORIGINAL']);
const MAX_WINDOW_MS = 2 * 60 * 60 * 1000;
const exactTime = value => typeof value === 'string' &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
    ? Date.parse(value) : NaN;
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(value);
const same = (a, b) => a?.organizationId === b.organizationId &&
  a?.tenantId === b.tenantId && a?.principalId === b.principalId;

export function createIsolatedCustomerOriginalAdmissionV1({
  mode, organizationId, tenantId, principalId, acceptanceId,
  readCurrentApproval, resolveNativeAdmission
} = {}) {
  if (mode === undefined) return () => null;
  const scope = Object.freeze({organizationId, tenantId, principalId});
  if (mode !== 'TEST_ONLY' || ![organizationId,tenantId,principalId,acceptanceId].every(id) ||
    typeof readCurrentApproval !== 'function' || typeof resolveNativeAdmission !== 'function') {
    throw new TypeError('CUSTOMER_ORIGINAL_ISOLATION_CONFIGURATION_REQUIRED');
  }
  const valid = (approval, operation, now) => {
    const start = exactTime(approval?.validFrom);
    const end = exactTime(approval?.validUntil);
    return approval?.mode === 'TEST_ONLY' && approval.status === 'ACTIVE' &&
      approval.acceptanceId === acceptanceId && id(approval.version) &&
      same(approval,scope) && approval.syntheticOnly === true &&
      Array.isArray(approval.operations) && approval.operations.every(op => ACTIONS.has(op)) &&
      approval.operations.includes(operation) && start <= now && now < end &&
      end - start <= MAX_WINDOW_MS;
  };
  return details => {
    const {actor, slotId, operation, at} = details ?? {};
    const now = exactTime(at);
    if (actor?.type !== 'USER' || !same(actor,scope) || !id(slotId) ||
      !ACTIONS.has(operation) || !Number.isFinite(now)) return null;
    const selector = Object.freeze({...scope,acceptanceId,slotId,operation,at});
    const before = readCurrentApproval(selector);
    if (!valid(before,operation,now) || before.slotId !== slotId) return null;
    const snapshot = JSON.stringify([before.version,before.validFrom,before.validUntil,before.operations]);
    const grant = resolveNativeAdmission(details);
    const after = readCurrentApproval(selector);
    if (!valid(after,operation,now) || after.slotId !== slotId ||
      snapshot !== JSON.stringify([after.version,after.validFrom,after.validUntil,after.operations]) ||
      grant?.status !== 'ACTIVE' || !same(grant,scope) || grant.operation !== operation ||
      grant.slotId !== slotId || !(exactTime(grant.validFrom) <= now && now < exactTime(grant.validUntil)) ||
      exactTime(grant.validUntil) > exactTime(after.validUntil)) return null;
    return grant;
  };
}
