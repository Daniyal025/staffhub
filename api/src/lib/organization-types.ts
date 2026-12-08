export const ORG_STATUSES = [
  'pending_verification',
  'active',
  'suspended',
  'pending_deletion',
] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];

/** The organisation templates, in the order the database check lists them. */
export const ORG_TEMPLATES = ['company', 'healthcare', 'education', 'other'] as const;
export type OrgTemplate = (typeof ORG_TEMPLATES)[number];
