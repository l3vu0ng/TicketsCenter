export const AUDIT_PAGE_SIZES = [20, 50, 100] as const;
export type AuditPageSize = (typeof AUDIT_PAGE_SIZES)[number];

export const DEFAULT_AUDIT_PAGE_SIZE: AuditPageSize = 20;

export function buildAuditQueryString(params: {
  from?: string | null;
  to?: string | null;
  action?: string | null;
  entityType?: string | null;
  actor?: string | null;
  entityId?: string | null;
  page?: number;
  pageSize?: AuditPageSize | number;
}): string {
  const qs = new URLSearchParams();
  const from = params.from?.trim();
  const to = params.to?.trim();
  const action = params.action?.trim();
  const entityType = params.entityType?.trim();
  const actor = params.actor?.trim();
  const entityId = params.entityId?.trim();

  if (from) qs.set("from", from);
  if (to) qs.set("to", to);
  if (action) qs.set("action", action);
  if (entityType) qs.set("entityType", entityType);
  if (actor) qs.set("actor", actor);
  if (entityId) qs.set("entityId", entityId);
  if (params.page && params.page > 1) qs.set("page", String(params.page));
  if (
    params.pageSize &&
    params.pageSize !== DEFAULT_AUDIT_PAGE_SIZE &&
    AUDIT_PAGE_SIZES.includes(params.pageSize as AuditPageSize)
  ) {
    qs.set("pageSize", String(params.pageSize));
  }

  return qs.toString();
}
